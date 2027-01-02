// Keeps the development and production databases on the same schema. The SQL files in supabase/migrations are the only source.
//   npm run db:new -- add_something   creates the next migration file
//   npm run db:push                   applies new migrations to development, then to production, then compares both
//   npm run db:push -- development    stops after development, to try a change first
//   npm run db:check                  changes nothing, and fails if the databases and the files differ
// `npm run dev` runs the check with --startup, which only warns. Git runs it before a push to main (.githooks/pre-push).
import { readdirSync, writeFileSync } from 'node:fs';
import { query, root, separate, supabase, targets } from './supabase.mjs';

const folder = root + 'supabase/migrations/';
const files = readdirSync(folder).filter(name => name.endsWith('.sql')).sort();
const version = name => name.split('_')[0];

const startup = process.argv.includes('--startup');
function stop(message) {
  console.error('\n' + message + (startup ? '\n\nStarting anyway.\n' : ''));
  process.exit(startup ? 0 : 1);
}

/** What differs between the files and one database's own record of its migrations. */
async function history(target) {
  const [{ exists }] = await query(target, ["select to_regclass('supabase_migrations.schema_migrations') is not null as exists"]);
  const applied = exists ? await query(target, ['select version, name from supabase_migrations.schema_migrations order by version']) : [];
  const known = new Set(files.map(version));
  return {
    missing: files.filter(name => !applied.some(row => row.version === version(name))),
    unknown: applied.filter(row => !known.has(row.version)).map(row => row.version + '_' + row.name),
  };
}
async function schema(target) {
  const rows = await query(target, ['--file', root + 'supabase/schema.sql']);
  if (!rows.length) stop('The schema of ' + target + ' came back empty. Nothing was compared.');
  return new Map(rows.map(row => [row.kind + ' ' + row.name, row.hash]));
}
async function compare() {
  const [development, production] = await Promise.all([schema('development'), schema('production')]);
  const different = [...new Set([...development.keys(), ...production.keys()])].filter(key => development.get(key) !== production.get(key)).sort();
  if (different.length) stop('Development and production differ:\n' + different.map(key => '  ' + key +
    (!production.has(key) ? ' (only in development)' : !development.has(key) ? ' (only in production)' : ' (not the same)')).join('\n') +
    '\n\nSomeone changed a database outside the migrations. Write that change as a migration, or undo it.');
  console.log(`Development and production have the same schema (${development.size} parts compared).`);
}

const [command, choice] = process.argv.slice(2).filter(word => word !== '--startup');
try {
  if (command === 'new') {
    if (!/^[a-z][a-z0-9_]*$/.test(choice ?? '')) stop('Name the change in lowercase words, for example: npm run db:new -- add_event_notes');
    // Always after the last file, because migrations run in the order of their names.
    const now = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const last = version(files.at(-1) ?? '0');
    const next = now > last ? now : String(BigInt(last) + 1n);
    writeFileSync(folder + next + '_' + choice + '.sql', '', { flag: 'wx' });
    console.log('Created supabase/migrations/' + next + '_' + choice + '.sql. Write the SQL there, then run: npm run db:push');
  } else if (command === 'push' || command === 'check') {
    if (!separate) stop('wrangler.json must name two different Supabase projects.');
    if (choice && !(command === 'push' && choice === 'development')) stop('Use db:push, db:push -- development, or db:check.');
    const chosen = choice ? [choice] : ['development', 'production'];
    const states = await Promise.all(chosen.map(async target => ({ target, ...await history(target) })));
    for (const { target, unknown } of states) if (unknown.length)
      stop(target + ' has migrations without a file here:\n  ' + unknown.join('\n  ') + '\n\nPull the latest code first.');
    const behind = states.filter(state => state.missing.length);
    if (command === 'check' && behind.length)
      stop(behind.map(({ target, missing }) => target + ' is missing:\n  ' + missing.join('\n  ')).join('\n') + '\n\nApply them with: npm run db:push');
    // Development goes first. If a migration fails there, this stops and production stays as it was.
    for (const { target, missing } of behind) {
      console.log(`Applying to ${target}:\n  ${missing.join('\n  ')}`);
      await supabase(['db', 'push', '--remote=' + targets[target], '--include-all', '--yes']);
      const left = (await history(target)).missing;
      if (left.length) stop(target + ' is still missing:\n  ' + left.join('\n  '));
    }
    if (!choice) await compare();
    else console.log('Development is up to date. Run npm run db:push to bring production along.');
  } else stop('Use db:new, db:push or db:check.');
} catch (error) { stop(error.message); }
