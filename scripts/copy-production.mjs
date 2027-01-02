// Brings events, the directory and templates from production into development, so local work looks like the live site.
//   npm run dev       does this first. If it can't, it says so and starts anyway
//   npm run db:copy   does only this
//
// Production is only ever read. Guests, staff accounts and walk-ins are never read: for guests, production answers how many
// there are of each status, and development gets that many made-up people. Luma links and hidden addresses are left out.
//
// An item is copied again only when it changes in production, so edits made in development stay until then. Items made in
// development are never touched. What was copied is remembered in production_copy.items, which exists only in development.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import site from '../src/content/site.json' with { type: 'json' };
import { query, separate, supabase, targets } from './supabase.mjs';

const directories = ['hosts', 'vendors', 'speakers', 'venues', 'collaborators'];
const all = (table, row = 'to_jsonb(t)', order = 'id') => `(select coalesce(jsonb_agg(${row} order by ${order}), '[]') from public.${table} t)`;

/** Everything read from production. It must never name a column that identifies a guest or a member of staff. */
export const productionSql = `select jsonb_build_object(
  'limited', row_security_active('public.events'),
  ${directories.map(table => `'${table}', ${all(table, "jsonb_build_object('id', id, 'data', data)")}`).join(',\n  ')},
  'templates', ${all('templates')},
  'roles', ${all('staff_roles', "to_jsonb(t) - 'id'", 'name')},
  'settings', ${all('admin_settings')},
  'featured', ${all('featured', undefined, 'position')},
  'events', ${all('events', "to_jsonb(t) - 'created_by' - 'seed_key'")},
  'places', ${all('event_places', undefined, 'event_id')},
  'people', ${all('event_people', "to_jsonb(t) - 'id'", 'event_id, position, id')},
  'galleries', ${all('event_galleries', undefined, 'event_id')},
  'guests', (select coalesce(jsonb_agg(to_jsonb(g) order by event_id, luma_status, luma, manual, manual_added), '[]') from (
    select event_id, luma_status, luma_checked_in_at is not null as luma, manual_checked_in_at is not null as manual, manual_added, count(*)::int as count
    from public.event_attendees group by 1, 2, 3, 4, 5) g)
) as copy`;

export const setupSql = `create schema if not exists production_copy;
revoke all on schema production_copy from public;
create table if not exists production_copy.items (kind text not null, id text not null, hash text not null, primary key (kind, id));
alter table production_copy.items enable row level security;`;

export const developmentSql = `select jsonb_build_object(
  'limited', row_security_active('public.events'),
  'columns', (select jsonb_object_agg(name, columns) from (select c.relname as name, jsonb_agg(a.attname) as columns
    from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and a.attnum > 0 and not a.attisdropped and a.attidentity = '' and a.attgenerated = '' group by 1) t),
  'have', jsonb_build_object(${[...directories, 'templates', 'events'].map(table => `'${table}', ${all(table, 'to_jsonb(id)')}`).join(', ')}),
  'mainHost', (select id from public.hosts where data->>'name' = '${site.name}' order by id limit 1),
  'templateNames', ${all('templates', "jsonb_build_object('id', id, 'name', unique_name)")},
  'images', (select coalesce(jsonb_agg(name), '[]') from storage.objects where bucket_id = 'event-media'),
  'copied', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from production_copy.items i)
) as copy`;

const luma = /https?:\/\/(?:[\w-]+\.)*(?:luma\.com|lu\.ma)(?![\w.-])[^\s"'<>)\]]*/gi;
const isLuma = value => typeof value === 'string' && value.replace(luma, '').trim() === '' && value.trim() !== '';
/** Removes every Luma link, wherever it was typed. A social link that was one goes entirely. */
export function withoutLuma(value) {
  if (typeof value === 'string') return value.replace(luma, '');
  if (Array.isArray(value)) return value.filter(item => !isLuma(item?.url)).map(withoutLuma);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutLuma(item)]));
  return value;
}
const standIn = ({ suite, ...address }) => address.street ? { ...address, street: '123 Sample Street' } : address;

const text = value => "'" + value.replaceAll("'", "''") + "'";
const json = value => text(JSON.stringify(value)) + '::jsonb';
const list = values => 'array(select jsonb_array_elements_text(' + json(values) + '))';
const first = ['Alex', 'Amara', 'Ben', 'Camila', 'Dana', 'Elias', 'Farah', 'Grace', 'Hugo', 'Imani', 'Jonah', 'Keiko', 'Leo', 'Maya', 'Noor', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Talia', 'Umar', 'Vera', 'Will', 'Yara'];
const last = ['Adler', 'Bello', 'Chen', 'Diaz', 'Ellis', 'Fofana', 'Garcia', 'Haddad', 'Ito', 'Jones', 'Kim', 'Lopez', 'Monroe', 'Novak', 'Okafor', 'Patel', 'Reed', 'Silva', 'Tran', 'Usman', 'Vega', 'West', 'Young'];
const jobs = ['Designer', 'Teacher', 'Software Engineer', 'Student', 'Nurse', 'Product Manager', 'Writer', ''];
const companies = ['Sample Studio', 'Example Labs', '', 'Sample Market', 'Example Health', ''];

/** What to change in development, and which images it still needs. Pure, so the tests can run it on any two databases. */
export function plan(production, development) {
  // A role without full access would see nothing, which looks the same as everything having been deleted.
  if (production.limited !== false || development.limited !== false) throw new Error('This Supabase account can’t read every row.');
  // An event keeps its place without its link. Only links inside a list are dropped whole.
  const source = withoutLuma({ ...production, events: production.events.map(event => ({ ...event, url: withoutLuma(event.url) })) });

  // Third Spæce comes first on every event and is found by its name, so development keeps a single one.
  const main = source.hosts.find(host => host.data.name === site.name)?.id;
  const mainHost = main && !development.have.hosts.includes(main) ? development.mainHost ?? main : main;
  const host = id => id === main ? mainHost : id;
  // An address stays hidden unless an event that uses the venue shows it.
  const hidden = new Set(source.events.filter(event => event.locationHidden).map(event => event.id));
  const shown = new Set(source.places.filter(place => !hidden.has(place.event_id)).map(place => place.venue_id));
  const concealed = new Set(source.places.filter(place => hidden.has(place.event_id) && !shown.has(place.venue_id)).map(place => place.venue_id));

  const items = [];
  const add = (kind, id, value) => items.push({ kind, id, value, hash: createHash('md5').update(JSON.stringify(value)).digest('hex') });
  for (const kind of directories) for (const { id, data } of source[kind])
    add(kind, kind === 'hosts' ? host(id) : id, kind === 'venues' && concealed.has(id) ? standIn(data) : data);
  for (const role of source.roles) add('roles', role.name.toLowerCase(), role);
  for (const template of source.templates) add('templates', template.id, template);
  for (const settings of source.settings) add('settings', 'settings', settings);
  if (source.featured.length) add('featured', 'featured', source.featured);
  for (const event of source.events) {
    const mine = row => row.event_id === event.id;
    add('events', event.id, {
      event, place: source.places.filter(mine).map(place => hidden.has(event.id) ? { ...place, address: standIn(place.address) } : place),
      people: source.people.filter(mine).map(person => ({ ...person, host_id: host(person.host_id) })), gallery: source.galleries.filter(mine),
    });
    add('guests', event.id, source.guests.filter(mine));
  }

  const key = ({ kind, id }) => kind + ' ' + id;
  const before = new Map(development.copied.map(item => [key(item), item.hash]));
  const missing = ({ kind, id }) => development.have[kind === 'guests' ? 'events' : kind]?.includes(id) === false;
  const changed = items.filter(item => before.get(key(item)) !== item.hash || missing(item));
  const now = new Set(items.map(key));
  const gone = development.copied.filter(item => !now.has(key(item)));
  const of = (kind, from = changed) => from.filter(item => item.kind === kind);

  function put(table, rows, on = '(id)') {
    if (!rows.length) return '';
    const columns = development.columns[table].filter(name => name in rows[0]).map(name => '"' + name + '"');
    return `insert into public.${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table}, ${json(rows)})` +
      (on && ` on conflict ${on} do update set ${columns.map(name => name + ' = excluded.' + name)}`) + ';';
  }
  const ids = (kind, from) => list(of(kind, from).map(item => item.id));
  const events = of('events').map(item => item.value);
  const taken = new Map(development.templateNames.map(({ id, name }) => [name, id]));
  const guests = of('guests');

  const steps = [
    put('staff_roles', of('roles').map(item => item.value), '(lower(name))'),
    // Updating an entry also refreshes the events that show it, including ones made in development.
    ...directories.map(kind => put(kind, of(kind).map(({ id, value }) => ({ id, data: value })))),
    ...(events.length || of('events', gone).length ? [
      // The save rules are for people. They would give copies a new address and date, and refuse archived events.
      'alter table public.events disable trigger user;',
      `delete from public.events where id = any(${ids('events', gone)});`,
      put('events', events.map(({ event }) => event)),
      'alter table public.events enable trigger user;',
      put('event_places', events.flatMap(({ place }) => place), '(event_id)'),
      `delete from public.event_people where event_id = any(${ids('events')});`,
      put('event_people', events.flatMap(({ people }) => people), ''),
      `delete from public.event_galleries where event_id = any(${ids('events')});`,
      put('event_galleries', events.flatMap(({ gallery }) => gallery), ''),
    ] : []),
    `delete from public.templates where id::text = any(${ids('templates', gone)});`,
    // Names are unique. If development already has its own template with this one, both stay.
    put('templates', of('templates').map(({ value }) => value.unique_name && (taken.get(value.unique_name) ?? value.id) !== value.id
      ? { ...value, data: { ...value.data, name: value.data.name + ' (Production)' } } : value)),
    // Development may have its own settings already, so the first time only remembers what production has.
    put('admin_settings', of('settings').filter(item => before.has(key(item))).map(item => item.value)),
    ...of('featured').flatMap(item => ['delete from public.featured;', put('featured', item.value, '')]),
    ...(guests.length ? [
      `delete from public.event_attendees where event_id = any(${ids('guests')});`,
      `insert into public.event_attendees (id, event_id, luma_guest_id, luma_status, luma_checked_in_at, manual_checked_in_at, manual_added, imported, edits)
      select gen_random_uuid(), p.event_id, case when p.luma_status is not null then 'copy-' || p.event_id || '-' || p.n end, p.luma_status,
        case when p.luma then p.at end, case when p.manual then p.at end, p.manual_added,
        case when p.manual_added then '{}' else p.person end, case when p.manual_added then p.person else '{}' end
      from (select r.*, jsonb_build_object('firstName', r.first, 'lastName', r.last, 'displayName', r.first || ' ' || r.last,
          'email', 'guest' || r.n || '@example.com', 'company', (${list(companies)})[1 + r.n % ${companies.length}],
          'jobTitle', (${list(jobs)})[1 + r.n % ${jobs.length}], 'socials', '', 'affiliation', null) as person
        from (select g.*, coalesce(e.start, now()) as at, (${list(first)})[1 + g.n % ${first.length}] as first, (${list(last)})[1 + g.n % ${last.length}] as last
          from (select s.*, (row_number() over (partition by s.event_id))::int as n
            from jsonb_to_recordset(${json(guests.flatMap(item => item.value))})
              s(event_id text, luma_status text, luma boolean, manual boolean, manual_added boolean, count int), generate_series(1, s.count)) g
          join public.events e on e.id = g.event_id) r) p;`,
    ] : []),
    // An entry that an event made in development still uses stays, as that event's own.
    ...directories.map(kind => `delete from public.${kind} d where d.id::text = any(${ids(kind, gone)}) and not exists (select from public.${
      kind === 'venues' ? 'event_places p where p.venue_id' : `event_people p where p.${kind.slice(0, -1)}_id`} = d.id);`),
    `delete from production_copy.items i using jsonb_to_recordset(${json(gone)}) g(kind text, id text) where i.kind = g.kind and i.id = g.id;`,
    `insert into production_copy.items select * from jsonb_to_recordset(${json(changed.map(({ kind, id, hash }) => ({ kind, id, hash })))}) c(kind text, id text, hash text)
      on conflict (kind, id) do update set hash = excluded.hash;`,
  ].filter(Boolean);

  const tag = '$copy_' + randomBytes(8).toString('hex') + '$';
  const images = [...new Set([...JSON.stringify(items.map(item => item.value)).matchAll(/\/api\/media\/([a-f0-9-]{36}\.(?:jpg|png|webp))/g)].map(match => match[1]))]
    .filter(name => !development.images.includes(name));
  return {
    // One statement, so development gets all of it or none.
    sql: changed.length || gone.length ? `do ${tag}\nbegin\n${steps.join('\n')}\nend ${tag};` : '',
    images, changed, gone,
  };
}

const startup = process.argv.includes('--startup');
const limit = { timeout: 30000 };
const bucket = 'ss:///event-media/';
const plural = (count, one, many = one + 's') => count + ' ' + (count === 1 ? one : many);

async function main() {
  if (!separate) throw new Error('wrangler.json must name two different Supabase projects.');
  const folder = await mkdtemp(join(tmpdir(), 'third-spaece-copy-'));
  try {
    /** The only way this script changes a database, and it always means development. */
    const write = async sql => {
      const file = join(folder, 'copy.sql');
      await writeFile(file, sql);
      await supabase(['db', 'query', '--file', file, '--remote=' + targets.development, '--yes', '--output-format', 'json'], { timeout: 60000 });
    };
    const read = (target, sql) => query(target, [sql], limit).then(([row]) => row.copy);
    const readDevelopment = () => read('development', developmentSql).catch(async error => {
      if (!/production_copy/.test(error.message)) throw error;
      await write(setupSql);
      return read('development', developmentSql);
    });
    const { sql, images, changed, gone } = plan(...await Promise.all([read('production', productionSql), readDevelopment()]));
    if (sql) await write(sql);

    let failed = 0;
    for (let i = 0; i < images.length; i += 4) await Promise.all(images.slice(i, i + 4).map(async name => {
      const file = join(folder, name);
      try {
        await supabase(['storage', 'cp', bucket + name, file, '--remote=' + targets.production, '--experimental'], limit);
        await supabase(['storage', 'cp', file, bucket + name, '--remote=' + targets.development, '--yes', '--experimental'], limit);
      } catch { failed++; }
    }));
    const count = kind => changed.filter(item => item.kind === kind).length;
    const entries = directories.reduce((sum, kind) => sum + count(kind), 0);
    const parts = [count('events') && plural(count('events'), 'event'), entries && plural(entries, 'directory entry', 'directory entries'),
      count('templates') && plural(count('templates'), 'template'), images.length - failed && plural(images.length - failed, 'image')].filter(Boolean);
    console.log(parts.length ? 'Copied from production: ' + parts.join(', ') + '. Guests are made up.' : sql ? 'Updated development from production.' : 'Development is up to date with production.');
    if (gone.some(item => item.kind === 'events')) console.log('Removed ' + plural(gone.filter(item => item.kind === 'events').length, 'event') + ' that production no longer has.');
    if (failed) console.warn('Couldn’t copy ' + plural(failed, 'image') + '. The next start tries again.');
  } finally { await rm(folder, { recursive: true, force: true }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main().catch(error => {
  console.warn('Couldn’t copy from production: ' + error.message + (startup ? '\nStarting with what development already has.' : ''));
  if (!startup) process.exitCode = 1;
});
