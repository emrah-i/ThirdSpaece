import { createInterface } from 'node:readline/promises';
import config from '../wrangler.json' with { type: 'json' };
import { sampleAdminRecords, sampleEvents } from './sample-events.mjs';

const url = process.env.SUPABASE_URL || config.env.staging.vars.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!key) throw new Error('Set SUPABASE_SECRET_KEY in .env to seed events.');
// Samples never belong in production.
if (url === config.vars.SUPABASE_URL) throw new Error('This is the production database. Seed the development one.');
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw new Error('Expected a hosted Supabase URL.');
const reset = process.argv.includes('--reset');
if (reset) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`Delete ALL events at ${url}, including real events? Type RESET to continue: `);
  prompt.close();
  if (answer !== 'RESET') throw new Error('Reset cancelled.');
}
async function call(name, body) {
  const response = await fetch(url + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'error',
  });
  if (!response.ok) throw new Error(`Supabase ${name} failed (${response.status}): ${await response.text()}`);
  return response.json();
}
console.log(`Seeded ${await call('seed_events', { samples: sampleEvents(), reset_events: reset })} events at ${url}.`);
console.log(`Added ${await call('seed_admin_samples', sampleAdminRecords())} archived events and templates.`);
