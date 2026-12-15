import ICAL from 'ical.js';
import { defaultZone, type Feed, type Listing } from '../shared/events';
import site from '../content/site.json';

type TimedEvent = Listing & { end: number };
type ParsedEvent = Omit<TimedEvent, 'id'> & { sourceKey: string };

function lumaLink(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && ['luma.com', 'lu.ma', 'www.luma.com'].includes(url.hostname)
      && !url.username && !url.password && !url.port) return url.href;
  } catch { /* No usable public URL. */ }
  return '';
}

function zoneName(value: unknown) {
  if (typeof value === 'string' && value) {
    try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone; }
    catch { /* The feed may use a non-IANA identifier. */ }
  }
  return defaultZone;
}

// Luma may supply local clock times without a VTIMEZONE definition.
function instant(time: ICAL.Time, timeZone: string) {
  if (time.zone === ICAL.Timezone.utcTimezone) return time.toUnixTime() * 1000;
  const wall = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
  let utc = wall;
  for (let i = 0; i < 2; i++) {
    const offset = formatter.formatToParts(utc).find(part => part.type === 'timeZoneName')?.value;
    utc = Date.parse(new Date(wall).toISOString().slice(0, -1) + (offset?.slice(3) || 'Z'));
  }
  return utc;
}

export function parseCalendar(raw: string) {
  const calendar = new ICAL.Component(ICAL.parse(raw));
  if (calendar.name !== 'vcalendar') throw new Error('Invalid calendar');
  const events: ParsedEvent[] = [];
  for (const entry of calendar.getAllSubcomponents('vevent')) {
    const text = (key: string) => String(entry.getFirstPropertyValue(key) || '').trim();
    const title = text('summary');
    if (!title || text('status').toUpperCase() === 'CANCELLED' || ['PRIVATE', 'CONFIDENTIAL'].includes(text('class').toUpperCase())) continue;
    const start = entry.getFirstPropertyValue('dtstart');
    if (!(start instanceof ICAL.Time)) continue;
    const zone = entry.getFirstProperty('dtstart')?.getParameter('tzid') || calendar.getFirstPropertyValue('x-wr-timezone');
    const timeZone = zoneName(zone);
    const timestamp = instant(start, timeZone);
    const endDate = new ICAL.Event(entry).endDate;
    const endParameter = entry.getFirstProperty('dtend')?.getParameter('tzid');
    const endZone = endParameter ? zoneName(endParameter) : timeZone;
    const end = instant(endDate, endZone);
    if (!Number.isFinite(timestamp) || !Number.isFinite(end) || end < timestamp) continue;
    const description = text('description');
    const link = description.match(/https:\/\/(?:lu\.ma|luma\.com)\/[\w-]+/i)?.[0];
    const url = lumaLink(text('url')) || lumaLink(link || '');
    const startIso = new Date(timestamp).toISOString();
    const location = text('location');
    const uid = text('uid');
    const sourceKey = uid ? JSON.stringify([uid, text('recurrence-id')]) : JSON.stringify([title, startIso, location]);
    events.push({ title, location, start: startIso, allDay: start.isDate, timeZone, url, end, sourceKey, description });
  }
  return events.sort((a, b) => a.start.localeCompare(b.start));
}

export async function loadEvents(feedUrl: string, cache: Cache, includePast = false): Promise<Feed> {
  const url = new URL(feedUrl.replace(/^webcal:/i, 'https:'));
  if (url.protocol !== 'https:' || !/(^|\.)(luma\.com|lu\.ma)$/.test(url.hostname)) throw new Error('Invalid feed host');
  const key = new Request(site.url + '/api/events?cache=3');
  const cached = await cache.match(key);
  let events: TimedEvent[];
  if (cached) {
    events = await cached.json<TimedEvent[]>();
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(6500), redirect: 'error' });
    if (!response.ok) throw new Error('Calendar unavailable');
    events = await Promise.all(parseCalendar(await response.text()).map(async ({ sourceKey, ...event }) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourceKey));
      const id = Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
      return { ...event, id };
    }));
    events = Array.from(new Map(events.map(event => [event.id, event])).values());
    try {
      await cache.put(key, Response.json(events, { headers: { 'Cache-Control': 'public, max-age=900' } }));
    } catch {
      console.warn('Calendar cache write failed');
    }
  }
  const now = Date.now();
  const upcoming: Listing[] = [];
  const past: Listing[] = [];
  for (const { end, ...event } of events) {
    if (end > now) upcoming.push(event);
    else if (includePast) past.push(event);
  }
  return includePast ? { events: upcoming, pastEvents: past.reverse() } : { events: upcoming };
}
