import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { newEvent } from '../src/admin/editor';
import { directories } from '../src/shared/admin';
import { nameTagDefaults, nameTagDefaultsSchema } from '../src/shared/nameTag';
import { expandPermissions, permissions, type Permission } from '../src/shared/permissions';
import { as, database, type Claims } from './database';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const owner = id(1);
let db: PGlite;
let next = 100;

/** Creates an account whose role holds exactly these permissions, plus the reads they imply. */
async function person(...chosen: Permission[]) {
  const user = id(++next);
  await db.query('insert into auth.users values($1,$2,now())', [user, user + '@example.test']);
  const [role] = await as<{ id: string }>(db, { sub: owner },
    'insert into public.staff_roles(name,permissions) values($1,$2) returning id', ['Role ' + user, chosen]);
  await as(db, { sub: owner }, 'insert into public.staff(user_id,name,email,role_id) values($1,$2,$3,$4)',
    [user, 'Person', user + '@example.test', role.id]);
  return { sub: user, role: role.id };
}
const run = (who: { sub: string }, sql: string, params: unknown[] = [], claims: Claims = {}) =>
  as<Record<string, any>>(db, { sub: who.sub, ...claims }, sql, params);
const boss = { sub: owner };
const denied = /permission|row-level security|privilege/i;
const future = { start: '2099-01-01T10:00:00Z', end: '2099-01-01T12:00:00Z' };
const save = (who: { sub: string }, item: object) =>
  run(who, 'select public.save_event_versioned($1, gen_random_uuid()) as saved', [item]).then(rows => rows[0].saved as { id: string; updated_at: string });
const live = { ...newEvent(), ...future, title: 'Live', description: 'Join us', address: { city: 'Arlington' }, published: true };
const draft = { ...newEvent(), title: 'Draft' };
const version = async (event: string) =>
  (await db.query<{ v: string }>('select updated_at::text v from public.events where id=$1', [event])).rows[0].v;

beforeAll(async () => {
  db = await database(async (current, file) => {
    // The live project already has its administrator when the later migrations run.
    if (!file.endsWith('_archive_events.sql')) return;
    await current.query('insert into auth.users values($1,$2,now())', [owner, 'owner@example.test']);
    await current.query("insert into auth.mfa_factors(user_id,factor_type,status) values($1,'totp','verified')", [owner]);
    await current.query('insert into public.event_admins values($1)', [owner]);
  });
}, 60000);

describe('permission list', () => {
  it('matches the database, including the reads each permission adds', async () => {
    const [{ all }] = (await db.query<{ all: string[] }>('select admin_private.all_permissions() as all')).rows;
    expect(all).toEqual([...permissions]);
    for (const p of permissions) {
      const { rows } = await db.query<{ e: string[] }>('select admin_private.expand_permissions($1) e', [[p]]);
      expect(rows[0].e, p).toEqual(expandPermissions([p]));
    }
  });

  it('stores implied reads and refuses unknown permissions', async () => {
    const create = (chosen: string[]) => run(boss,
      'insert into public.staff_roles(name,permissions) values(gen_random_uuid()::text,$1) returning permissions', [chosen]);
    expect((await create(['attendees.update']))[0].permissions).toEqual(['events.read', 'attendees.read', 'attendees.update']);
    await expect(create(['staff.create'])).rejects.toThrow('Unknown permission');
  });
});

describe('each permission allows only its own operation', () => {
  const profile = { name: 'Starbucks' };
  const tables = { ...Object.fromEntries(directories.map(k => [k, k])), templates: 'templates' };
  for (const [area, table] of Object.entries(tables)) {
    it(area, async () => {
      const unique = () => ({ ...profile, name: crypto.randomUUID() });
      const attempts: Record<string, (who: { sub: string }, row: string) => Promise<unknown[]>> = {
        create: (who) => run(who, `insert into public.${table}(data) values($1)`, [unique()]).then(() => [1], error => {
          expect(String(error)).toMatch(denied);
          return [];
        }),
        read: (who, row) => run(who, `select id from public.${table} where id=$1`, [row]),
        update: (who, row) => run(who, `update public.${table} set data=$1 where id=$2 returning id`, [unique(), row]),
        delete: (who, row) => run(who, `delete from public.${table} where id=$1 returning id`, [row]),
      };
      for (const action of ['create', 'read', 'update', 'delete']) {
        const permission = `${area}.${action}` as Permission;
        const allowed = await person(permission);
        const everythingElse = await person(...permissions.filter(p => p !== permission && !expandPermissions([p]).includes(permission)));
        for (const [attempt, attemptRun] of Object.entries(attempts)) {
          const [{ id: row }] = await run(boss, `insert into public.${table}(data) values($1) returning id`, [unique()]);
          const expected = attempt === action || attempt === 'read';
          expect((await attemptRun(allowed, row)).length, `${permission} → ${attempt}`).toBe(expected ? 1 : 0);
          if (attempt === action) expect((await attemptRun(everythingElse, row)).length, `without ${permission}`).toBe(0);
        }
      }
    });
  }

  it('name tag defaults, which only the Owner changes', async () => {
    const [{ name_tag }] = await run(await person('attendees.read'), 'select name_tag from public.admin_settings');
    // Saved before the defaults said what a tag shows, so the usual items are filled in.
    expect(name_tag).not.toHaveProperty('items');
    expect(nameTagDefaultsSchema.parse(name_tag)).toEqual(nameTagDefaults);
    const everyone = await person(...permissions);
    const write = (who: { sub: string }) => run(who, 'update public.admin_settings set name_tag=$1 returning id', [nameTagDefaults]);
    expect(await write(everyone)).toHaveLength(0);
    expect(await write(boss)).toHaveLength(1);
    expect(await run(await person('events.read'), 'select id from public.admin_settings')).toHaveLength(0);
    await expect(run(boss, 'insert into public.admin_settings(name_tag) values($1)', [nameTagDefaults])).rejects.toThrow(denied);
    await expect(run(boss, 'delete from public.admin_settings')).rejects.toThrow(denied);
  });

  it('attendees, including roster syncing', async () => {
    const { id: event } = await save(boss, live);
    const add = (who: { sub: string }, attendee = crypto.randomUUID()) =>
      run(who, 'select public.save_event_attendee($1,$2,true,$3,null)', [event, attendee, { firstName: 'John' }]).then(() => attendee);
    const link = (who: { sub: string }) => run(who, 'select public.link_luma_event($1,$2)', [event, { id: 'evt-1' }]);
    const guest = await add(boss);
    const [creator, updater, remover, reader, both, none] = [await person('attendees.create'), await person('attendees.update'),
      await person('attendees.delete'), await person('attendees.read'), await person('attendees.create', 'attendees.update'),
      await person('events.create', 'events.update', 'events.delete', 'events.publish')];
    await add(creator);
    for (const who of [updater, remover, reader, none]) await expect(add(who)).rejects.toThrow(denied);
    const checkIn = (who: { sub: string }) =>
      run(who, "select public.save_event_attendee($1,$2,false,'{}',true)", [event, guest]);
    await checkIn(updater);
    for (const who of [creator, remover, reader, none]) await expect(checkIn(who)).rejects.toThrow('not found');
    const mark = (who: { sub: string }) => run(who, 'select public.mark_attendance($1,$2,false)', [event, [guest]]);
    for (const who of [creator, remover, reader, none]) await expect(mark(who)).rejects.toThrow(denied);
    expect(await mark(updater)).toHaveLength(1);
    await expect(run({ sub: '' }, 'select public.mark_attendance($1,$2,true)', [event, [guest]], { role: 'anon' })).rejects.toThrow(denied);
    for (const who of [creator, updater, reader, none]) await expect(link(who)).rejects.toThrow(denied);
    await link(both);
    await run(both, "select public.sync_event_attendance($1,'evt-1',now(),false,$2)",
      [event, JSON.stringify([{ id: 'gst-1', status: 'approved', checked_in_at: null, profile: { email: 'a@example.test' } }])]);
    expect(await run(none, 'select id from public.event_attendees')).toEqual([]);
    const drop = (who: { sub: string }) => run(who, 'delete from public.event_attendees where id=$1 returning id', [guest]);
    for (const who of [creator, updater, reader, none]) expect(await drop(who)).toEqual([]);
    expect(await drop(remover)).toHaveLength(1);
  });
});

describe('events', () => {
  it('lets creators keep editing their own drafts, but not other people’s', async () => {
    const creator = await person('events.create');
    const mine = await save(creator, draft);
    await save(creator, { ...draft, ...mine, title: 'Renamed' });
    const other = await save(boss, draft);
    await expect(save(creator, { ...draft, ...other })).rejects.toThrow(denied);
    expect(await run(creator, "update public.events set title='x' where id=$1 returning id", [other.id])).toEqual([]);
    expect(await run(creator, 'update public.event_places set label=$1 where event_id=$2 returning event_id', ['x', other.id])).toEqual([]);
    await expect(run(creator, 'select public.sync_listing($1)', [other.id])).rejects.toThrow(denied);
    const editor = await person('events.update');
    await save(editor, { ...draft, ...other, title: 'Edited' });
    await expect(save(editor, draft)).rejects.toThrow(denied);
  });

  it('records the real creator, whatever the request claims', async () => {
    const [creator, editor] = [await person('events.create'), await person('events.update', 'events.create')];
    const { id: event } = await save(editor, draft);
    await run(editor, 'update public.events set created_by=$1 where id=$2', [creator.sub, event]);
    await run(creator, "insert into public.events(id,title,location,description,created_by) values('claimed','x','','',$1)", [owner]);
    const { rows } = await db.query('select id,created_by from public.events where id in ($1,$2) order by id=$1', [event, 'claimed']);
    expect(rows).toEqual([{ id: 'claimed', created_by: creator.sub }, { id: event, created_by: editor.sub }]);
  });

  it('requires Publish for every way to change what the public sees', async () => {
    const editor = await person('events.create', 'events.update', 'events.delete');
    const { id: event, updated_at } = await save(boss, live);
    await expect(save(editor, live)).rejects.toThrow(denied);
    await expect(save(editor, { ...live, publish_at: '2098-01-01T00:00:00Z' })).rejects.toThrow(denied);
    await expect(save(editor, { ...live, id: event, updated_at, published: false })).rejects.toThrow(denied);
    for (const change of ["title='Changed'", 'published=false', "\"end\"='2020-01-01'"])
      await expect(run(editor, `update public.events set ${change} where id=$1`, [event])).rejects.toThrow(denied);
    await expect(run(editor, 'delete from public.events where id=$1', [event])).rejects.toThrow(denied);
    await expect(run(editor, "insert into public.event_galleries values($1,'[]')", [event])).rejects.toThrow(denied);
    expect(await run(editor, 'delete from public.event_people where event_id=$1 returning id', [event])).toEqual([]);
    expect(await run(editor, "update public.event_places set label='x' where event_id=$1 returning event_id", [event])).toEqual([]);
    await expect(run(editor, 'select public.set_featured($1)', [[event, null, null]])).rejects.toThrow(denied);
    await expect(run(editor, 'insert into public.featured values(1,$1)', [event])).rejects.toThrow(denied);

    const own = await save(editor, { ...live, published: false });
    await expect(run(editor, 'update public.events set published=true where id=$1', [own.id])).rejects.toThrow(denied);
    const publisher = await person('events.create', 'events.publish');
    const published = await save(publisher, live);
    await save(publisher, { ...live, ...published, title: 'Still mine' });
    await run(publisher, 'select public.set_featured($1)', [[published.id, null, null]]);
  });

  it('never deletes or updates without a WHERE clause, which Supabase refuses from the API', async () => {
    const { rows } = await db.query<{ name: string; source: string }>(`select proname as name, prosrc as source from pg_proc
      where pronamespace in ('public'::regnamespace, 'admin_private'::regnamespace)`);
    expect(rows.length).toBeGreaterThan(0);
    const unsafe = rows.filter(row => row.source.replace(/--.*/g, '').split(';')
      .some(line => /\b(delete\s+from|update\s+[\w."]+(\s+\w+)?\s+set)\b/i.test(line) && !/\bwhere\b/i.test(line)));
    expect(unsafe.map(row => row.name)).toEqual([]);
  });

  it('needs Publish to archive or restore an event that was live, and Delete to remove it', async () => {
    const past = { ...live, start: '2020-01-01T10:00:00Z', end: '2020-01-01T12:00:00Z' };
    const { id: event } = await save(boss, past);
    const [editor, publisher, remover] = [await person('events.update', 'events.delete'),
      await person('events.update', 'events.publish'), await person('events.delete')];
    const archive = (who: { sub: string }, on: boolean) =>
      run(who, 'update public.events set archived_at=$1 where id=$2 returning published', [on ? new Date().toISOString() : null, event]);
    await expect(archive(editor, true)).rejects.toThrow(denied);
    expect(await archive(publisher, true)).toEqual([{ published: false }]);
    await expect(archive(editor, false)).rejects.toThrow(denied);
    expect(await archive(publisher, false)).toEqual([{ published: true }]);
    await archive(publisher, true);
    expect(await run(publisher, 'delete from public.events where id=$1 returning id', [event])).toEqual([]);
    expect(await run(remover, 'delete from public.events where id=$1 returning id', [event])).toHaveLength(1);
  });

  it('shows linked names to people who cannot open the directories', async () => {
    const [{ id: vendor }] = await run(boss, "insert into public.vendors(data) values('{\"name\":\"Peet’s\"}') returning id");
    const { id: event } = await save(boss, { ...live, vendors: [vendor] });
    const viewer = await person('events.read');
    expect(await run(viewer, 'select id from public.vendors')).toEqual([]);
    const [row] = await run(viewer, 'select vendors,credits,location from public.admin_events where id=$1', [event]);
    expect(row).toEqual({ vendors: [vendor], location: 'Arlington',
      credits: { hosts: null, vendors: [{ name: 'Peet’s' }], collaborators: null, speakers: null } });
  });
});

it('updates live listings when someone without event access edits a directory', async () => {
  const [{ id: vendor }] = await run(boss, "insert into public.vendors(data) values('{\"name\":\"Before\"}') returning id");
  const { id: event } = await save(boss, { ...live, vendors: [vendor] });
  const editor = await person('vendors.update');
  await run(editor, "update public.vendors set data='{\"name\":\"After\"}' where id=$1", [vendor]);
  const { rows } = await db.query<any>('select vendors, published from public.events where id=$1', [event]);
  expect(rows).toEqual([{ vendors: [{ name: 'After' }], published: true }]);
  // Editing an event keeps credits the editor cannot open.
  const [creator, before] = [await person('events.update', 'events.publish'), await version(event)];
  await save(creator, { ...live, id: event, updated_at: before, vendors: [vendor], title: 'Renamed' });
  expect((await db.query<any>('select vendors from public.events where id=$1', [event])).rows[0].vendors).toEqual([{ name: 'After' }]);
});

it('writes area-only locations without a dot', async () => {
  const { rows } = await db.query<any>(`select public.event_area('{"region":"Northern Virginia","city":"Arlington","state":"VA"}') area, public.event_area('{"city":"Arlington"}') missing`);
  expect(rows).toEqual([{ area: 'Northern Virginia, Arlington, VA', missing: null }]);
});

describe('accounts', () => {
  it('gives password-only, disabled and unknown sessions nothing', async () => {
    const manager = await person(...permissions);
    await save(boss, draft);
    const drafts = 'select id from public.admin_events where not published';
    expect((await run(manager, drafts)).length).toBeGreaterThan(0);
    for (const who of [boss, manager]) {
      expect(await run(who, drafts, [], { aal: 'aal1' })).toEqual([]);
      expect(await run(who, 'select public.admin_session() s', [], { aal: 'aal1' })).toEqual([{ s: { assurance: 'aal1' } }]);
      await expect(run(who, "insert into public.hosts(data) values('{\"name\":\"x\"}')", [], { aal: 'aal1' })).rejects.toThrow(denied);
      expect(await run(who, 'select public.admin_session() s', [], { aal: 'aal1', iat: Math.floor(Date.now() / 1000) - 400 }))
        .toEqual([{ s: null }]);
    }
    expect(await run({ sub: id(9) }, drafts)).toEqual([]);
    expect(await run({ sub: id(9) }, 'select public.admin_session() s, public.admin_assurance() a')).toEqual([{ s: null, a: null }]);

    await run(boss, 'update public.staff set active=false where user_id=$1', [manager.sub]);
    expect(await run(manager, drafts)).toEqual([]);
    expect(await run(manager, 'select public.admin_session() s, public.admin_assurance() a')).toEqual([{ s: null, a: null }]);
    // Enabling the account again does not revive sessions from before it was disabled.
    await run(boss, 'update public.staff set active=true where user_id=$1', [manager.sub]);
    expect(await run(manager, drafts, [], { iat: Math.floor(Date.now() / 1000) - 60 })).toEqual([]);
    expect((await run(manager, drafts, [], { iat: Math.floor(Date.now() / 1000) + 1 })).length).toBeGreaterThan(0);
  });

  it('applies role changes immediately', async () => {
    const editor = await person('hosts.create');
    const add = () => run(editor, "insert into public.hosts(data) values('{\"name\":\"x\"}')");
    await add();
    await run(boss, 'update public.staff_roles set permissions=$1 where id=$2', [['hosts.read'], editor.role]);
    await expect(add()).rejects.toThrow(denied);
    expect((await run(editor, 'select public.admin_session() s'))[0].s).toEqual({ assurance: 'aal2', id: editor.sub,
      owner: false, name: 'Person', role: 'Role ' + editor.sub, permissions: ['hosts.read'] });
  });

  it('keeps accounts and roles visible to the Owner only', async () => {
    const manager = await person(...permissions);
    expect((await run(boss, 'select public.staff_list() l'))[0].l.length).toBeGreaterThan(1);
    await expect(run(manager, 'select public.staff_list()')).rejects.toThrow(denied);
    await expect(run(manager, 'select admin_private.staff_list()')).rejects.toThrow(denied);
    for (const table of ['staff', 'staff_roles', 'event_admins']) expect(await run(manager, `select * from public.${table}`)).toEqual([]);
    expect(await run(manager, 'update public.staff set active=true returning user_id')).toEqual([]);
    expect(await run(manager, "update public.staff_roles set permissions='{}' returning id")).toEqual([]);
    expect(await run(manager, 'delete from public.staff returning user_id')).toEqual([]);
    await expect(run(manager, "insert into public.staff_roles(name) values('Mine')")).rejects.toThrow(denied);
    await expect(run(manager, 'insert into public.staff(user_id,name,email,role_id) values($1,$2,$3,$4)',
      [manager.sub, 'x', 'x@example.test', manager.role])).rejects.toThrow(denied);
    await expect(run(manager, 'insert into public.event_admins values($1)', [manager.sub])).rejects.toThrow(denied);
    await expect(run(manager, 'select * from admin_private.member()')).rejects.toThrow(denied);
    await expect(run(manager, "select admin_private.refresh_listing('x')")).rejects.toThrow(denied);
    // A password-only Owner session cannot manage anyone either.
    await expect(run(boss, 'select public.staff_list()', [], { aal: 'aal1' })).rejects.toThrow(denied);
    expect(await run(boss, 'select user_id from public.staff', [], { aal: 'aal1' })).toEqual([]);
  });

  it('allows one Owner, who cannot also be staff, and protects roles in use', async () => {
    const member = await person('events.read');
    await expect(db.query('insert into public.event_admins values($1)', [member.sub])).rejects.toThrow('single_owner');
    await expect(run(boss, 'insert into public.staff(user_id,name,email,role_id) values($1,$2,$3,$4)',
      [owner, 'Me', 'owner@example.test', member.role])).rejects.toThrow('Owner already');
    await expect(run(boss, 'delete from public.staff_roles where id=$1', [member.role])).rejects.toThrow('foreign key');
    expect((await run(boss, 'select name from public.staff_roles where name not like $1 order by name', ['Role %']))
      .map(r => r.name)).toEqual(expect.arrayContaining(['Check-in Staff', 'Event Editor', 'Event Manager', 'Viewer']));
  });

  it('keeps events when their creator’s account is deleted, including archived ones', async () => {
    const creator = await person('events.create', 'events.update', 'events.publish');
    const kept = await save(creator, { ...live, start: '2020-01-01T10:00:00Z', end: '2020-01-01T12:00:00Z' });
    await run(creator, 'update public.events set archived_at=now() where id=$1', [kept.id]);
    await db.query('delete from auth.users where id=$1', [creator.sub]);
    expect((await db.query('select created_by from public.events where id=$1', [kept.id])).rows).toEqual([{ created_by: null }]);
    expect((await db.query('select from public.staff where user_id=$1', [creator.sub])).rows).toEqual([]);
  });
});

it('accepts events saved by the previous release, which sends fewer fields', async () => {
  const { area, crop, gallery, collaborators, collaboratorRoles, ...older } = { ...live, publish_at: null };
  const { id: event, updated_at } = await save(boss, older);
  await save(boss, { ...older, id: event, updated_at, title: 'Edited' });
  const rows = await run(boss, 'select title,collaborators from public.admin_events where id=$1', [event]);
  expect(rows).toEqual([{ title: 'Edited', collaborators: [] }]);
  expect(await run(boss, 'select public.admin_assurance() a')).toEqual([{ a: 'aal2' }]);
});

it('saves each day of an event and refuses older editors that would lose them', async () => {
  const days = [{ start: '2099-01-01T10:00:00Z', end: '2099-01-01T12:00:00Z' }, { start: '2099-01-03T10:00:00Z', end: '2099-01-03T12:00:00Z' }];
  const { id: event, updated_at } = await save(boss, { ...live, days, end: days[1].end });
  const stored = async (who: Claims, table: string) => (await as<any>(db, who, `select days from public.${table} where id=$1`, [event]))[0]?.days;
  expect(await stored(boss, 'admin_events')).toEqual(days);
  expect(await stored({ role: 'anon' }, 'events')).toEqual(days);
  const { days: _, ...older } = { ...live, id: event, updated_at, days: null };
  await expect(save(boss, older)).rejects.toThrow('Reload to edit this event');
  await save(boss, { ...older, days: null });
  expect(await stored(boss, 'admin_events')).toBeNull();
  await expect(db.query("update public.events set days='[]' where id=$1", [event])).rejects.toThrow('event_days_list');
});

it('limits image uploads to people who can edit something that uses them', async () => {
  const upload = (who: { sub: string }, claims: Claims = {}) =>
    run(who, 'insert into storage.objects(bucket_id,name) values($1,$2)', ['event-media', crypto.randomUUID() + '.png'], claims);
  await upload(boss);
  await upload(await person('speakers.update'));
  await expect(upload(boss, { aal: 'aal1' })).rejects.toThrow(denied);
  for (const p of ['attendees.update', 'events.read', 'events.publish'] as Permission[])
    await expect(upload(await person(p)), p).rejects.toThrow(denied);
  expect(await run(await person(), 'select id from storage.objects')).toEqual([]);

  // A migration creates the bucket. The portal can still create it if it's missing.
  await db.query("delete from storage.buckets where id='event-media'");
  const bucket = "insert into storage.buckets values('event-media','event-media',false,5242880,array['image/png'])";
  await expect(run(await person('events.read'), bucket)).rejects.toThrow(denied);
  await run(boss, bucket);
  expect(await run(await person('events.create'), 'select id from storage.buckets')).toHaveLength(1);
  expect(await run(await person('events.read'), 'select id from storage.buckets')).toEqual([]);
});

it('leaves public visitors and the sample import working', async () => {
  const visitor = { role: 'anon' } as const;
  const { id: event } = await save(boss, live);
  const { id: hidden } = await save(boss, draft);
  const listed = (await as<{ id: string }>(db, visitor, 'select id from public.events')).map(row => row.id);
  expect(listed).toContain(event);
  expect(listed).not.toContain(hidden);
  for (const table of ['staff', 'staff_roles', 'hosts', 'event_places', 'event_attendees', 'admin_events'])
    await expect(as(db, visitor, `select * from public.${table}`), table).rejects.toThrow(denied);
  await expect(as(db, visitor, 'select public.admin_session()')).rejects.toThrow(denied);
  const { sampleAdminRecords, sampleEvents } = await import('../scripts/sample-events.mjs' as string);
  const [{ n }] = await as<{ n: number }>(db, { role: 'service_role' }, 'select public.seed_events($1) n', [JSON.stringify(sampleEvents())]);
  expect(n).toBe(12);
  expect((await as(db, visitor, "select id from public.events where seed_key is not null and vendors is not null")).length).toBeGreaterThan(0);

  const { archived, templates } = sampleAdminRecords();
  const service = { role: 'service_role' } as const;
  const add = 'select public.seed_admin_samples($1,$2) n';
  const samples = [JSON.stringify(archived), JSON.stringify(templates)];
  const before = await as(db, service, "select * from public.events where archived_at is null order by id");
  await expect(run(boss, add, samples)).rejects.toThrow(denied);
  expect(await as(db, service, add, samples)).toEqual([{ n: 6 }]);
  expect(await as(db, service, add, samples)).toEqual([{ n: 0 }]);
  expect(await as(db, service, "select * from public.events where archived_at is null order by id")).toEqual(before);
  expect(await run(boss, "select id, published, was_published, cardinality(hosts) hosts, venue_id is not null venue from public.admin_events where archived_at is not null and seed_key is not null order by id"))
    .toEqual([true, true, false].map((was_published, i) => ({ id: 'sample-archived-' + (i + 1), published: false, was_published, hosts: 2, venue: true })));
  expect(await as(db, visitor, "select id from public.events where id like 'sample-archived-%'")).toEqual([]);
});

it('publishes profiles, and a venue’s only while its address is public', async () => {
  const links = { socialUrl: 'https://x.com/a', socialLinks: [{ platform: 'x', url: 'https://x.com/a' }, { platform: 'website', url: 'https://a.example/' }] };
  const photo = crypto.randomUUID() + '.webp';
  const about = { bio: 'A bright room.', logo: '/api/media/' + photo, focus: '20% 30%', zoom: 1.5, fit: 'contain' };
  const visitor = { role: 'anon' } as const;
  const photos = () => as(db, visitor, 'select name from storage.objects where name=$1', [photo]);
  await run(boss, 'insert into storage.objects(bucket_id,name) values($1,$2)', ['event-media', photo]);
  const people: Record<string, string> = {};
  for (const kind of directories)
    [{ id: people[kind] }] = await run(boss, `insert into public.${kind}(data) values($1) returning id`,
      [{ name: 'Linked', ...(kind === 'venues' && { street: '1 Secret St', region: 'NoVA', city: 'Arlington', state: 'VA', ...about }), ...links }]) as { id: string }[];
  const { venues, ...credits } = people;
  const item = { ...live, ...Object.fromEntries(Object.entries(credits).map(([kind, one]) => [kind, [one]])), venue_id: venues };
  const listing = async (changes: object) => {
    const { id: event } = await save(boss, { ...item, ...changes });
    return { event, row: (await as<Record<string, any>>(db, { role: 'anon' }, 'select * from public.events where id=$1', [event]))[0] };
  };
  // Hidden first, so nothing else has published the photo yet.
  for (const hidden of [{ locationHidden: true, label: 'Somewhere' }, { locationHidden: true, area: true }]) {
    const { row } = await listing(hidden);
    expect(row.venue).toBeNull();
    expect(JSON.stringify(row)).not.toMatch(/Secret|bright room|api\/media/);
  }
  expect(await photos()).toEqual([]);
  const { event, row } = await listing({});
  for (const kind of ['hosts', 'vendors', 'collaborators', 'speakers']) expect(row[kind], kind).toMatchObject([links]);
  // Its address stays in the location line, and never in the profile.
  expect(row.venue).toEqual({ name: 'Linked', ...about, ...links });
  expect(await photos()).toHaveLength(1);
  // Editing the venue refreshes its events. A venue without links still has a profile.
  await run(boss, 'update public.venues set data=$2 where id=$1', [venues, { name: 'Linked', region: 'NoVA', city: 'Arlington', state: 'VA', socialLinks: [] }]);
  expect((await run(boss, 'select venue from public.events where id=$1', [event]))[0].venue).toEqual({ name: 'Linked', socialLinks: [] });
  expect(await photos()).toEqual([]);
});
