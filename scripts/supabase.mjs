// The two databases, and the Supabase tool that reaches them. It uses the sign-in from: npx supabase login
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import config from '../wrangler.json' with { type: 'json' };

export const root = fileURLToPath(new URL('..', import.meta.url));
const projectOf = vars => /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(vars.SUPABASE_URL)?.[1];
// Tests replace these with local databases.
export const targets = process.env.DATABASE_TARGETS ? JSON.parse(process.env.DATABASE_TARGETS)
  : { development: projectOf(config.env.staging.vars), production: projectOf(config.vars) };
export const separate = !!targets.development && !!targets.production && targets.development !== targets.production;

const run = promisify(execFile);
export async function supabase(args, options = {}) {
  try { return (await run(root + 'node_modules/.bin/supabase', [...args, '--agent', 'no'], { cwd: root, encoding: 'utf8', maxBuffer: 50e6, ...options })).stdout; }
  catch (error) {
    if (/access token not provided|AccessTokenRequired/i.test(error.stderr + error.stdout)) throw new Error('Sign in to Supabase once with: npx supabase login');
    if (error.killed) throw new Error('Supabase didn’t answer in time.');
    // With JSON output the reason is in the answer, and the other stream only names the project.
    let reason;
    try { reason = JSON.parse(error.stdout).error.message; } catch { /* Plain text */ }
    throw new Error((reason || error.stderr || error.stdout || error.message).trim());
  }
}
/** Read-only, so it can never change either database. */
export async function query(target, sql, options) {
  const output = await supabase(['db', 'query', ...sql, '--remote=' + targets[target], '--read-only', '--output-format', 'json'], options);
  const result = JSON.parse(output);
  const rows = Array.isArray(result) ? result : result.rows ?? result.data ?? result.result;
  if (!Array.isArray(rows)) throw new Error('The Supabase tool sent an answer this script can’t read.');
  return rows;
}
