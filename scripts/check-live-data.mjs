// Reads the public event feed and pages, and lists anything that would display badly. It only sends GET requests and changes nothing.
// Usage: npm run check:data [-- https://example.com]   (the local site by default)
import { existsSync } from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const problems = [];
const images = new Map();
const get = (path) => fetch(new URL(path, base), { redirect: 'manual' });
const date = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const secure = (value) => { try { return new URL(value).protocol === 'https:'; } catch { return false; } };

const response = await get('/api/events?include=past').catch(() => undefined);
if (!response?.ok) {
  console.error(`Couldn’t read the events from ${base}. Start the site with npm run dev, then try again.`);
  process.exit(1);
}
const { events, pastEvents = [], unavailable } = await response.json();
if (unavailable) problems.push('The feed says the calendar is unavailable');

function checkEvent(event, past) {
  const fail = (text) => problems.push(`${event.title || event.id}: ${text}`);
  const image = (src, what) => { if (src) images.set(src, `${event.title}: ${what}`); };
  if (!event.title?.trim()) fail('has no title');
  if (!event.location?.trim()) fail('has no location');
  if (!/^[a-z0-9-]+-[a-f0-9]{6}$/.test(event.slug ?? '')) fail(`has an unusual address (${event.slug})`);
  try { new Intl.DateTimeFormat('en-US', { timeZone: event.timeZone }); } catch { fail(`has an unknown time zone (${event.timeZone})`); }
  if (!date(event.start)) fail('has no valid start');
  else if (event.end && !(Date.parse(event.end) > Date.parse(event.start))) fail('ends before it starts');
  const over = Date.parse(event.end ?? event.start) < Date.now();
  if (over !== past) fail(over ? 'has ended but is listed as upcoming' : 'has not ended but is listed as past');

  const days = event.days ?? [];
  days.forEach((day, i) => {
    if (!date(day.start) || !date(day.end) || !(Date.parse(day.end) > Date.parse(day.start))) fail(`day ${i + 1} has no valid times`);
    if (i && Date.parse(day.start) < Date.parse(days[i - 1].end)) fail(`day ${i + 1} starts before day ${i} ends`);
  });
  const minutes = (Date.parse(event.end) - Date.parse(event.start)) / 60000;
  (event.agenda ?? []).forEach(([at, activity], i, all) => {
    if (!activity?.trim()) fail(`agenda item ${i + 1} has no name`);
    if (!(at >= 0) || at > minutes) fail(`agenda item “${activity}” is outside the event`);
    if (i && at < all[i - 1][0]) fail(`agenda item “${activity}” is out of order`);
  });

  if (event.url && !secure(event.url)) fail(`has a registration link that is not https (${event.url})`);
  if (event.locationHidden && (event.venue || /\d+ .*(street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr)\b/i.test(event.location))) fail('hides its address but still shows it');
  image(event.photo && (event.photo.startsWith('/') ? event.photo : `/images/${event.photo}-560.webp`), 'photo');
  if (event.crop && ![event.crop.x, event.crop.y].every((at) => at >= 0 && at <= 100)) fail('has a crop outside its photo');
  if (event.crop && !(event.crop.zoom >= 1)) fail('has a crop smaller than its frame');
  for (const [i, photo] of (event.gallery ?? []).entries()) {
    image(photo.src, `gallery photo ${i + 1}`);
    if (!photo.alt?.trim()) fail(`gallery photo ${i + 1} has no alternative text`);
  }
  for (const role of ['hosts', 'vendors', 'collaborators', 'speakers', 'venue']) {
    for (const person of [event[role] ?? []].flat()) {
      if (!person.name?.trim()) fail(`one of its ${role} has no name`);
      image(person.logo ?? person.portrait, `${role}, ${person.name}`);
      if (person.focus && !/^\d+% \d+%$/.test(person.focus)) fail(`${person.name} has an unusual image position (${person.focus})`);
      for (const link of person.socialLinks ?? []) if (!secure(link.url)) fail(`${person.name} has a link that is not https (${link.url})`);
    }
  }
}
events.forEach((event) => checkEvent(event, false));
pastEvents.forEach((event) => checkEvent(event, true));

const all = [...events, ...pastEvents];
for (const [field, label] of [['id', 'id'], ['slug', 'address']]) {
  const seen = new Set();
  for (const event of all) { if (seen.has(event[field])) problems.push(`${event.title}: shares its ${label} with another event`); seen.add(event[field]); }
}
const slots = events.map((event) => event.featured?.position).filter(Boolean);
if (new Set(slots).size !== slots.length) problems.push('Two events share a featured position');

for (const [src, where] of images) {
  if (!src.startsWith('/')) { problems.push(`${where} is on another site, which the security policy blocks (${src})`); continue; }
  const file = await get(src);
  // The development server answers unknown files with a page, so check what came back.
  if (!file.ok || !file.headers.get('content-type')?.startsWith('image/')) problems.push(`${where} does not load (${src})`);
  if (src.startsWith('/images/') && !existsSync('public' + src)) problems.push(`${where} is missing from public${src}`);
}
for (const event of all) {
  const page = await get('/events/' + event.slug);
  if (page.status !== 200) problems.push(`${event.title}: its page answers ${page.status}`);
  const detail = await get('/api/events/' + event.slug);
  if (!detail.ok) problems.push(`${event.title}: its details answer ${detail.status}`);
}

console.log(`Checked ${events.length} upcoming and ${pastEvents.length} past events, ${images.size} images and ${all.length} event pages on ${base}.`);
if (problems.length) {
  console.log(`\n${problems.length} to look at:\n` + problems.map((problem) => '- ' + problem).join('\n'));
  process.exitCode = 1;
} else console.log('Everything will display correctly.');
