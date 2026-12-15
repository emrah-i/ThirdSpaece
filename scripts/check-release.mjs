import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import site from '../src/content/site.json' with { type: 'json' };
import config from '../wrangler.json' with { type: 'json' };

const prod = config.env.production;
const launch = [];
if (!site.turnstileSiteKey) launch.push('Set the production Turnstile site key.');
if (!prod.vars.RESEND_SEGMENT_ID) launch.push('Set the Resend Events segment ID.');
if (!prod.vars.EMAIL_FROM || !prod.vars.LEAD_EMAIL) launch.push('Set the Resend sender and inbox.');
if (process.env.THIRD_SPAECE_LAUNCH_VERIFIED !== '1') launch.push('Verify Amenti web rights, sender, monitored inbox and site content before enabling launch.');
if (!prod.routes.some(r => 'https://' + r.pattern === site.url)) launch.push('Fix the canonical domain.');
if (site.calendarUrl && !/^https:\/\/(luma\.com|lu\.ma)\//.test(site.calendarUrl)) launch.push('Use a public Luma calendar URL.');
const home = readFileSync('dist/client/index.html', 'utf8');
if (home.includes('noindex') || existsSync('dist/client/preview-events.json')) launch.push('Build production assets again.');
if (launch.length) {
  console.error(launch.join('\n'));
  process.exit(1);
}
const secrets = JSON.parse(execFileSync('wrangler', ['secret', 'list', '--env', 'production', '--format', 'json'], { encoding: 'utf8' }));
const required = ['TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CONFIRMATION_KEY'];
const names = secrets.map(s => s.name);
if (site.calendarUrl || names.includes('LUMA_ICAL_URL')) {
  required.push('LUMA_ICAL_URL');
  if (!site.calendarUrl) throw new Error('Add the public Luma calendar link for the feed fallback.');
}
for (const name of required) if (!names.includes(name)) throw new Error('Missing production secret ' + name);
