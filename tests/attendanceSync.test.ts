import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, expect, it } from 'vitest';
import { newEvent } from '../src/admin/editor';
import { fullName, profileOf, type Attendee, type AttendeeProfile } from '../src/shared/attendance';
import { as, database } from './database';

const owner = '00000000-0000-4000-8000-000000000001';
let db: PGlite;
const run = (sql: string, params: unknown[] = []) => as<Record<string, any>>(db, { sub: owner }, sql, params);

beforeAll(async () => {
  db = await database(async (current, file) => {
    if (!file.endsWith('_archive_events.sql')) return;
    await current.query('insert into auth.users values($1,$2,now())', [owner, 'owner@example.test']);
    await current.query("insert into auth.mfa_factors(user_id,factor_type,status) values($1,'totp','verified')", [owner]);
    await current.query('insert into public.event_admins values($1)', [owner]);
  });
}, 60000);

type Imported = Attendee['imported'];
const guest = (id: string, profile: Imported, checked_in_at: string | null = null) => ({ id, status: 'approved', checked_in_at,
  // Luma sends every field, blank when it has none.
  profile: { displayName: '', firstName: '', lastName: '', email: '', company: '', jobTitle: '', socials: '', ...profile } });

/** A new event linked to Luma. Each sync starts later than the last, as real ones do. */
async function meetup() {
  const [{ saved }] = await run('select public.save_event_versioned($1, gen_random_uuid()) as saved', [{ ...newEvent(), title: 'Meetup' }]);
  const event = saved.id as string;
  await run('select public.link_luma_event($1,$2)', [event, { id: 'evt-1' }]);
  let minute = 0;
  const save = (id: string, create: boolean, edits: Partial<AttendeeProfile>, attended: boolean | null = null) =>
    run('select public.save_event_attendee($1,$2,$3,$4,$5)', [event, id, create, edits, attended]);
  return {
    add: async (edits: Partial<AttendeeProfile>, attended = false) => {
      const id = crypto.randomUUID();
      await save(id, true, edits);
      if (attended) await save(id, false, {}, true);
      return id;
    },
    mark: async (ids: string[], attended: boolean) =>
      (await run('select public.mark_attendance($1,$2,$3) as id', [event, ids, attended])).map(row => row.id as string),
    edit: (id: string, edits: Partial<AttendeeProfile>) => save(id, false, edits),
    sync: (...guests: ReturnType<typeof guest>[]) => run('select public.sync_event_attendance($1,$2,$3,false,$4)',
      [event, 'evt-1', new Date(Date.UTC(2030, 0, 1, 0, ++minute)).toISOString(), JSON.stringify(guests)]),
    rows: () => run('select * from public.event_attendees where event_id=$1 order by luma_guest_id nulls first, id', [event]) as Promise<Attendee[]>,
  };
}

it('keeps every edit and cleared field, and updates the rest from Luma', async () => {
  const { edit, sync, rows } = await meetup();
  await sync(guest('gst-1', { displayName: 'Andre Dupree', email: 'andre@example.test', company: 'Dupree Foods', jobTitle: 'Cook' }));
  const [{ id }] = await rows();
  await edit(id, { jobTitle: 'Head Chef', email: '' });
  await sync(guest('gst-1', { displayName: 'Andre Dupree', email: 'new@example.test', company: 'Dupree Group', jobTitle: 'Owner' }, '2030-01-01T00:00:00Z'));
  const [row, ...others] = await rows();
  expect(others).toEqual([]);
  expect(profileOf(row)).toMatchObject({ firstName: 'Andre', lastName: 'Dupree', jobTitle: 'Head Chef', email: '', company: 'Dupree Group' });
  expect(row.luma_checked_in_at).not.toBeNull();
});

it('combines a guest with a hand-added entry of the same name, keeping what was typed', async () => {
  const { add, edit, sync, rows } = await meetup();
  const andre = await add({ firstName: 'Andre', lastName: 'Dupree', jobTitle: 'Chef' }, true);
  const mary = await add({ firstName: ' MARY  Ann', lastName: 'Smith' });
  const kim = await add({ firstName: 'Kim', lastName: 'Lee', email: 'kim@example.test', company: 'Bakery' });
  const guests = [
    guest('gst-1', { displayName: 'andre  dupree ', email: 'andre@example.test', company: 'Dupree Foods', jobTitle: 'Owner' }),
    guest('gst-2', { firstName: 'Mary', lastName: 'Ann Smith', email: 'mary@example.test' }),
    guest('gst-3', { displayName: 'Kimberly Lee', email: 'KIM@example.test', company: 'Other' }),
  ];
  await sync(...guests);
  // A second sync finds them by their Luma guest and changes nothing.
  for (let again = 0; again < 2; again++) {
    const list = await rows();
    expect(list.map(row => [row.id, row.luma_guest_id])).toEqual([[andre, 'gst-1'], [mary, 'gst-2'], [kim, 'gst-3']]);
    expect(profileOf(list[0])).toMatchObject({ firstName: 'Andre', lastName: 'Dupree', jobTitle: 'Chef', company: 'Dupree Foods', email: 'andre@example.test' });
    expect(list[0]).toMatchObject({ manual_added: true, luma_status: 'approved' });
    expect(list[0].manual_checked_in_at).not.toBeNull();
    expect(profileOf(list[2])).toMatchObject({ firstName: 'Kim', company: 'Bakery' });
    await sync(...guests);
  }
  await edit(andre, { company: 'Andre’s' });
  await sync(...guests);
  expect(profileOf((await rows())[0]).company).toBe('Andre’s');
});

it('keeps separate entries when a name could belong to someone else', async () => {
  const { add, sync, rows } = await meetup();
  const people: Partial<AttendeeProfile>[] = [
    { firstName: 'Andre' },
    { firstName: 'Dana', lastName: 'Cole', email: 'dana@home.test' },
    { firstName: 'Sam', lastName: 'Twin' }, { firstName: 'Sam', lastName: 'Twin' },
    { firstName: 'Alex', lastName: 'Rivera' },
  ];
  for (const person of people) await add(person);
  await sync(
    guest('gst-1', { displayName: 'Andre' }),
    guest('gst-2', { displayName: 'Dana Cole', email: 'dana@work.test' }),
    guest('gst-3', { displayName: 'Sam Twin', email: 'sam@example.test' }),
    guest('gst-4', { displayName: 'Alex Rivera', email: 'alex1@example.test' }),
    guest('gst-5', { displayName: 'Alex Rivera', email: 'alex2@example.test' }),
    guest('gst-6', { email: 'unnamed@example.test' }),
  );
  const list = await rows();
  expect(list).toHaveLength(people.length + 6);
  expect(list.filter(row => !row.luma_guest_id)).toHaveLength(people.length);
});

it('compares the same name that the roster shows', async () => {
  const cases: [Imported, Partial<AttendeeProfile>][] = [
    [{ displayName: ' Mary  Ann Smith ', firstName: '', lastName: '' }, {}],
    [{ displayName: 'Mary Ann Smith', firstName: 'Mary', lastName: 'Smith' }, {}],
    [{ displayName: 'Mary Ann Smith' }, { firstName: 'Marie' }],
    [{ displayName: 'Mary Ann Smith' }, { lastName: '' }],
    [{ displayName: 'Cher' }, {}],
    [{ firstName: 'Mary', lastName: 'Smith' }, { firstName: '', lastName: 'Jones' }],
  ];
  for (const [imported, edits] of cases) {
    const shown = fullName(profileOf({ imported, edits } as Attendee)).toLowerCase().replace(/\s+/g, ' ').trim();
    const [{ name }] = await run('select admin_private.attendee_name($1,$2) as name', [imported, edits]);
    expect(name).toBe(shown);
  }
  expect((await run("select admin_private.attendee_name('{\"email\":\"a@example.test\"}','{}') as name"))[0].name).toBeNull();
});

it('keeps the sync function closed to visitors and bound by each person’s permissions', async () => {
  const signature = 'public.sync_event_attendance(text,text,timestamptz,boolean,jsonb)';
  const { rows: [access] } = await db.query(`select has_function_privilege('anon',$1,'execute') as anon,
    has_function_privilege('authenticated',$1,'execute') as signed_in,
    has_function_privilege('anon','admin_private.attendee_name(jsonb,jsonb)','execute') as helper,
    (select prosecdef from pg_proc where oid=$1::regprocedure) as definer`, [signature]);
  expect(access).toEqual({ anon: false, signed_in: true, helper: false, definer: false });
});

it('checks guests in and out together, and reports only the ones that changed', async () => {
  const { add, mark, sync, rows } = await meetup();
  const other = await (await meetup()).add({ firstName: 'Elsewhere' });
  const [john, jane] = [await add({ firstName: 'John' }), await add({ firstName: 'Jane' }, true)];
  await sync(guest('gst-1', { displayName: 'Andre Dupree' }, '2030-01-01T00:00:00Z'));
  const andre = (await rows()).find(row => row.luma_guest_id)!.id;
  const here = async () => (await rows()).filter(row => row.manual_checked_in_at || row.luma_checked_in_at).map(row => row.id).sort();
  // Only John is new, so undoing this check-in leaves everyone else as they were.
  const changed = await mark([john, jane, andre, other], true);
  expect(changed).toEqual([john]);
  expect(await here()).toEqual([john, jane, andre].sort());
  expect(await mark(changed, false)).toEqual([john]);
  expect(await here()).toEqual([jane, andre].sort());
  // A Luma check-in can be cleared, and Luma restores it.
  expect(await mark([andre, john], false)).toEqual([andre]);
  expect(await here()).toEqual([jane]);
  await sync(guest('gst-1', { displayName: 'Andre Dupree' }, '2030-01-01T00:00:00Z'));
  expect(await here()).toEqual([jane, andre].sort());
});
