import { createInterface } from 'node:readline/promises';
import config from '../wrangler.json' with { type: 'json' };
import { sampleEvents } from './sample-events.mjs';

const url = process.env.SUPABASE_URL || config.env.staging.vars.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!key) throw new Error('Set SUPABASE_SECRET_KEY in .env to seed events.');
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw new Error('Expected a hosted Supabase URL.');
const reset = process.argv.includes('--reset');
if (reset) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`Delete ALL events at ${url}, including real events? Type RESET to continue: `);
  prompt.close();
  if (answer !== 'RESET') throw new Error('Reset cancelled.');
}
const response = await fetch(url + '/rest/v1/rpc/seed_events', {
  method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ samples: sampleEvents(), reset_events: reset }),
  redirect: 'error',
});
if (!response.ok) throw new Error(`Supabase seed failed (${response.status}): ${await response.text()}`);
console.log(`Seeded ${await response.json()} events at ${url}.`);
