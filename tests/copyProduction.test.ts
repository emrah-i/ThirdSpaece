import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
// @ts-expect-error A plain script without types.
import { developmentSql, plan, productionSql, setupSql, withoutLuma } from '../scripts/copy-production.mjs';
import { countGuests, type GuestMarks } from '../src/shared/attendance';
import { as, database } from './database';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const image = id(77) + '.jpg';
const owner = id(99);
const secrets = ['Real Person', 'real.person@private.test', 'gst-real', 'Secret Employer', '9 Hidden Lane', 'luma.com', 'lu.ma', 'staff@private.test'];
let production: PGlite;
let development: PGlite;

const value = async (db: PGlite, sql: string) => Object.values((await db.query<Record<string, any>>(sql)).rows[0] ?? {})[0];
const rows = async (db: PGlite, sql: string) => (await db.query<any>(sql)).rows;
async function copy() {
  const made = plan(await value(production, productionSql), await value(development, developmentSql));
  if (made.sql) await development.exec(made.sql);
  return made as { sql: string; images: string[]; changed: { kind: string; id: string }[]; gone: { kind: string; id: string }[] };
}
async function addEvent(db: PGlite, event: string, title: string, more: Record<string, unknown> = {}) {
  const row = { id: event, title, location: 'Elm Café, Washington, DC', url: 'https://luma.com/' + event, start: '2027-02-06T18:00:00Z', end: '2027-02-06T20:00:00Z',
    timeZone: 'America/New_York', description: 'Meet people.', published: true, ...more };
  const names = Object.keys(row).map(name => '"' + name + '"').join();
  await db.query(`insert into public.events(${names}) select ${names} from jsonb_populate_record(null::public.events, $1)`, [JSON.stringify(row)]);
}

// Each test starts from the same two databases, both already holding rows.
beforeAll(async () => { [production, development] = await Promise.all([database(), database()]); }, 60000);
beforeEach(async () => {
  for (const db of [production, development]) await db.exec(`truncate public.events, public.hosts, public.vendors, public.speakers, public.venues, public.collaborators, public.templates,
    public.featured, public.event_people, public.event_places, public.event_galleries, public.event_attendees, public.staff, public.event_admins cascade; delete from auth.users; drop schema if exists production_copy cascade;`);
  await development.exec(setupSql);
  await production.exec(`
    insert into auth.users(id, email) values ('${owner}', 'staff@private.test');
    insert into public.hosts(id, data) values ('${id(1)}', '{"name":"Third Spæce","socialLinks":[{"platform":"website","url":"https://luma.com/third"},{"platform":"instagram","url":"https://www.instagram.com/third/"}]}'),
      ('${id(2)}', '{"name":"Ink Circle","logo":"/api/media/${image}"}');
    insert into public.venues(id, data) values ('${id(3)}', '{"name":"Elm Café","street":"1 Public Street","city":"Washington","state":"DC"}'),
      ('${id(4)}', '{"name":"Someone’s Home","street":"9 Hidden Lane","suite":"2B","city":"Arlington","state":"VA"}');
    insert into public.templates(id, data) values ('${id(5)}', '{"name":"Coffee","event":{}}');`);
  await addEvent(production, 'coffee', 'Coffee', { description: 'Sign up at https://lu.ma/coffee?x=1 today. It’s $5.', created_by: owner });
  await addEvent(production, 'dinner', 'Dinner', { locationHidden: true, location: 'Location hidden', url: 'https://tickets.example/dinner' });
  await production.exec(`
    insert into public.event_places(event_id, venue_id, address, label) values ('coffee', '${id(3)}', '{}', ''), ('dinner', '${id(4)}', '{}', '');
    insert into public.event_people(event_id, position, host_id) values ('coffee', 0, '${id(1)}'), ('coffee', 1, '${id(2)}');
    insert into public.featured(position, event_id) values (1, 'coffee');
    insert into public.event_attendees(id, event_id, luma_guest_id, luma_status, luma_checked_in_at, manual_checked_in_at, manual_added, imported, edits)
      select gen_random_uuid(), 'coffee', case when s is not null then 'gst-real-' || n end, s, case when n % 3 = 0 and s = 'approved' then now() end, null, s is null,
        '{"displayName":"Real Person","email":"real.person@private.test"}', '{"company":"Secret Employer"}'
      from generate_series(1, 40) n, lateral (select (array['approved', 'approved', 'waitlist', null])[1 + n % 4] as s) x;`);
});
const marks = (db: PGlite, event: string) => rows(db, `select luma_status, luma_checked_in_at, manual_checked_in_at, manual_added from public.event_attendees where event_id = '${event}'`) as Promise<GuestMarks[]>;
const everything = async (db: PGlite) => JSON.stringify(await Promise.all(['events', 'hosts', 'venues', 'templates', 'event_places', 'event_people', 'event_attendees', 'featured', 'staff', 'walk_ins', 'walk_in_doors',
  'event_attendance_settings', 'event_admins'].map(table => rows(db, 'select * from public.' + table))));

it('copies events and the directory without anything private', async () => {
  const before = await everything(production);
  const { images, sql } = await copy();
  const copied = await everything(development);
  for (const secret of secrets) { expect(copied).not.toContain(secret); expect(sql).not.toContain(secret); }
  expect(await everything(production)).toBe(before);

  const [coffee, dinner] = await rows(development, 'select * from public.events order by id');
  const [source] = await rows(production, "select * from public.events where id = 'coffee'");
  expect(coffee).toMatchObject({ title: 'Coffee', slug: source.slug, updated_at: source.updated_at, published: true, url: '', created_by: null, description: 'Sign up at  today. It’s $5.' });
  expect(dinner.url).toBe('https://tickets.example/dinner');
  expect(await value(development, `select data from public.venues where id = '${id(4)}'`)).toEqual({ name: 'Someone’s Home', street: '123 Sample Street', city: 'Arlington', state: 'VA' });
  expect((await value(development, `select data from public.venues where id = '${id(3)}'`)).street).toBe('1 Public Street');
  expect((await value(development, `select data from public.hosts where id = '${id(1)}'`)).socialLinks).toEqual([{ platform: 'instagram', url: 'https://www.instagram.com/third/' }]);
  expect(await rows(development, 'select position, event_id from public.featured')).toEqual([{ position: 1, event_id: 'coffee' }]);
  expect(images).toEqual([image]);
  // The save rules are back on.
  expect(await value(development, "select count(*)::int from pg_trigger where tgrelid = 'public.events'::regclass and tgenabled <> 'O'")).toBe(0);
});
it('makes up the same number of guests with the same statuses', async () => {
  await copy();
  const [real, made] = [await marks(production, 'coffee'), await marks(development, 'coffee')];
  expect(made).toHaveLength(40);
  expect(countGuests(made)).toEqual(countGuests(real));
  const tally = (list: GuestMarks[]) => list.map(row => [row.luma_status, !!row.luma_checked_in_at, row.manual_added].join()).sort();
  expect(tally(made)).toEqual(tally(real));
  const people = await rows(development, 'select coalesce(nullif(imported, \'{}\'), edits) as person from public.event_attendees');
  expect(new Set(people.map(({ person }) => person.displayName)).size).toBe(40);
  expect(people.every(({ person }) => /^guest\d+@example\.com$/.test(person.email))).toBe(true);
});
it('reads only the number of guests from production', async () => {
  const read = JSON.stringify(await value(production, productionSql));
  for (const secret of ['Real Person', 'real.person@private.test', 'gst-real', 'Secret Employer', 'staff@private.test', owner]) expect(read).not.toContain(secret);
  // Every table it reads, so a new one is a decision.
  expect([...new Set([...productionSql.matchAll(/(?:from|join) public\.(\w+)/g)].map(match => match[1]))].sort()).toEqual(['admin_settings', 'collaborators', 'event_attendees', 'event_galleries',
    'event_people', 'event_places', 'events', 'featured', 'hosts', 'speakers', 'staff_roles', 'templates', 'vendors', 'venues']);
});
it('leaves development alone until production changes', async () => {
  await addEvent(development, 'mine', 'My Test');
  await copy();
  expect((await copy()).sql).toBe('');
  await development.exec("update public.events set title = 'Edited Here' where id = 'dinner'");
  expect((await copy()).sql).toBe('');

  await production.exec("update public.events set title = 'Coffee and Cake' where id = 'coffee'");
  expect((await copy()).changed.map(item => item.kind + ' ' + item.id)).toEqual(['events coffee']);
  expect(await rows(development, 'select id, title from public.events order by id')).toEqual([
    { id: 'coffee', title: 'Coffee and Cake' }, { id: 'dinner', title: 'Edited Here' }, { id: 'mine', title: 'My Test' }]);
  // Guests stay the same people, so a check-in made while testing stays too.
  expect(await marks(development, 'coffee')).toHaveLength(40);

  await production.exec("update public.events set title = 'Supper' where id = 'dinner'");
  await copy();
  expect(await value(development, "select title from public.events where id = 'dinner'")).toBe('Supper');
});
it('follows new guests, and brings back a deleted copy', async () => {
  await copy();
  await production.exec("insert into public.event_attendees(id, event_id, luma_guest_id, luma_status, manual_added, imported, edits) values (gen_random_uuid(), 'dinner', 'gst-real-x', 'approved', false, '{}', '{}')");
  expect((await copy()).changed.map(item => item.kind + ' ' + item.id)).toEqual(['guests dinner']);
  expect(await marks(development, 'dinner')).toHaveLength(1);
  await development.exec("delete from public.events where id = 'coffee'");
  await copy();
  expect(await marks(development, 'coffee')).toHaveLength(40);
});
it('removes only what it copied', async () => {
  await addEvent(development, 'mine', 'My Test');
  await development.exec(`insert into public.hosts(id, data) values ('${id(50)}', '{"name":"Local Host"}')`);
  await copy();
  // An event made here uses a copied host.
  await development.exec(`insert into public.event_people(event_id, position, host_id) values ('mine', 0, '${id(2)}')`);
  await production.exec("delete from public.events; delete from public.hosts; delete from public.venues; delete from public.templates");
  await copy();
  expect(await rows(development, 'select id from public.events')).toEqual([{ id: 'mine' }]);
  expect((await rows(development, 'select id from public.hosts order by id')).map(row => row.id)).toEqual([id(2), id(50)]);
  expect(await rows(development, 'select id from public.templates')).toEqual([]);
  expect((await copy()).sql).toBe('');
});
it('works with what development already has', async () => {
  // The samples have their own Third Spæce and a template with the same name.
  await development.exec(`insert into public.hosts(id, data) values ('${id(60)}', '{"name":"Third Spæce"}');
    insert into public.templates(id, data) values ('${id(61)}', '{"name":"Coffee","event":{}}')`);
  await addEvent(development, 'sample', 'Sample');
  await development.exec(`insert into public.event_people(event_id, position, host_id) values ('sample', 0, '${id(60)}'); insert into public.featured values (1, 'sample')`);
  await copy();
  expect((await rows(development, "select id from public.hosts where data->>'name' = 'Third Spæce'")).map(row => row.id)).toEqual([id(60)]);
  expect((await rows(development, 'select event_id from public.event_people where host_id is not null order by 1, position')).map(row => row.event_id)).toEqual(['coffee', 'coffee', 'sample']);
  expect(await value(development, "select string_agg(data->>'name', ', ' order by id) from public.templates")).toBe('Coffee (Production), Coffee');
  expect((await copy()).sql).toBe('');
});
it('keeps development’s settings until production’s change', async () => {
  const size = (db: PGlite) => value(db, "select name_tag->>'nameSize' from public.admin_settings");
  await development.exec(`update public.admin_settings set name_tag = name_tag || '{"nameSize":30}'`);
  await copy();
  expect(await size(development)).toBe('30');
  await production.exec(`update public.admin_settings set name_tag = name_tag || '{"nameSize":26}'`);
  await copy();
  expect(await size(development)).toBe('26');
});
it('copies archived and scheduled events as they are', async () => {
  await addEvent(production, 'old', 'Old', { start: '2026-01-06T18:00:00Z', end: '2026-01-06T20:00:00Z' });
  await addEvent(production, 'soon', 'Soon', { start: '2099-01-06T18:00:00Z', end: '2099-01-06T20:00:00Z', publish_at: '2098-01-06T18:00:00Z' });
  await production.exec("update public.events set archived_at = now() where id = 'old'");
  await copy();
  const states = 'select id, archived_at, was_published, published, publish_at from public.events order by id';
  expect(await rows(development, states)).toEqual(await rows(production, states));
  await production.exec("update public.events set archived_at = null where id = 'old'");
  await copy();
  expect(await rows(development, states)).toEqual(await rows(production, states));
});
it('leaves everything as it was when a copy fails', async () => {
  const before = await everything(development);
  const made = plan(await value(production, productionSql), await value(development, developmentSql));
  await expect(development.exec(made.sql.replace('enable trigger user', 'enable trigger nothing'))).rejects.toThrow();
  expect(await everything(development)).toBe(before);
  expect(() => plan({ ...made, limited: true }, { limited: false })).toThrow('can’t read every row');
});
it('keeps the remembered items out of reach of the site', async () => {
  await expect(as(development, { role: 'anon' }, 'select * from production_copy.items')).rejects.toThrow(/permission denied/);
  await expect(as(development, { sub: owner }, 'select * from production_copy.items')).rejects.toThrow(/permission denied/);
});
it('recognizes Luma links only', () => {
  expect(withoutLuma({ a: 'See https://lu.ma/x, or https://www.luma.com/y.', links: [{ url: 'https://luma.com' }, { url: 'https://aluma.com/' }, { url: 'https://luma.community/z' }] }))
    .toEqual({ a: 'See  or ', links: [{ url: 'https://aluma.com/' }, { url: 'https://luma.community/z' }] });
});
