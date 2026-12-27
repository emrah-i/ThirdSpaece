import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import site from '../src/content/site.json' with { type: 'json' };
import config from '../wrangler.json' with { type: 'json' };

// The top level of wrangler.json is production, so a plain `wrangler deploy` ships the live site.
const prod = config;
const launch = [];
if (!site.turnstileSiteKey) launch.push('Set the production Turnstile site key.');
if (!prod.vars.MAILCHIMP_AUDIENCE_ID) launch.push('Set the Mailchimp audience ID.');
if (!prod.vars.EMAIL_FROM || !prod.vars.LEAD_EMAIL) launch.push('Set the Resend sender and inbox.');
if ((process.env.THIRD_SPAECE_LAUNCH_VERIFIED ?? prod.vars.THIRD_SPAECE_LAUNCH_VERIFIED) !== '1') launch.push('Verify the Mailchimp welcome automation, Amenti web rights, sender, monitored inbox and site content before enabling launch.');
if (!prod.routes.some(r => 'https://' + r.pattern === site.url)) launch.push('Fix the canonical domain.');
if (site.calendarUrl && !/^https:\/\/(luma\.com|lu\.ma)\//.test(site.calendarUrl)) launch.push('Use a public Luma calendar URL.');
const home = readFileSync('dist/client/index.html', 'utf8');
if (home.includes('noindex')) launch.push('Build production assets again.');
if (launch.length) {
  console.error(launch.join('\n'));
  process.exit(1);
}
const secrets = JSON.parse(execFileSync('wrangler', ['secret', 'list', '--env', '', '--format', 'json'], { encoding: 'utf8' }));
const required = ['TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'MAILCHIMP_API_KEY', 'CONFIRMATION_KEY'];
const names = secrets.map(s => s.name);
if (!prod.vars.SUPABASE_URL || !prod.vars.SUPABASE_PUBLISHABLE_KEY) throw new Error('Missing Supabase configuration.');
for (const name of required) if (!names.includes(name)) throw new Error('Missing production secret ' + name);
