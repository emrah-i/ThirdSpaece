import { withMainHost, type Feed, type Listing, type PersonEvents } from '../shared/events';
import type { Env } from './env';

export async function eventFeed(env: Env, includePast: boolean, id?: string): Promise<Feed> {
  const feed: Feed = includePast ? { events: [], pastEvents: [] } : { events: [] };
  if (id !== undefined && !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return feed;
  const now = Date.now();
  try {
    const url = new URL('/rest/v1/events', env.SUPABASE_URL);
    url.searchParams.set('select', 'id,slug,crop,featured(position),title,location,venue,url,start,end,timeZone,allDay,days,description,summary,photo,hosts,vendors,collaborators,speakers,agenda,registrationClosed,whatToExpect,recap,locationHidden,reminders' + (id ? ',legacy_slug' : '') + (id && includePast ? ',event_galleries(photos)' : ''));
    url.searchParams.set('order', 'start.asc,id.asc');
    if (id) url.searchParams.set('or', '(id.eq.' + id + ',slug.eq.' + id + ',legacy_slug.eq.' + id + ')');
    if (!includePast) url.searchParams.set('end', 'gt.' + new Date(now).toISOString());
    const signal = AbortSignal.timeout(7000);
    let offset = 0;
    do {
      url.searchParams.set('offset', String(offset));
      const response = await fetch(url, {
        headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Prefer: 'count=exact' }, signal,
      });
      if (!response.ok) throw new Error('Event query failed');
      const rows = await response.json<(Listing & { end: string; event_galleries?: {photos: Listing["gallery"]} | null })[]>();
      for (const row of rows) {
        row.start = new Date(row.start).toISOString();
        row.end = new Date(row.end).toISOString();
        row.hosts = withMainHost(row.hosts);
        if (row.event_galleries && Date.parse(row.end) <= now) row.gallery = row.event_galleries.photos;
        delete row.event_galleries;
        if (Date.parse(row.end) > now) feed.events.push(row);
        else feed.pastEvents?.push(row);
      }
      offset += rows.length;
      if (!rows.length || offset >= Number(response.headers.get('content-range')?.split('/')[1] ?? offset)) break;
    } while (!id);
    feed.pastEvents?.reverse();
    return feed;
  } catch {
    return { events: [], ...(includePast && { pastEvents: [] }), unavailable: true };
  }
}

/** Matches the exact name in every role, so a vendor who later hosts has one history. Row level security leaves out unpublished events. */
export async function personEvents(env: Env, name: string): Promise<PersonEvents> {
  const url = new URL('/rest/v1/events', env.SUPABASE_URL);
  // PostgREST reads quoted values up to the next bare quote, so quotes and backslashes inside need escaping.
  const quoted = (value: unknown) => '"' + JSON.stringify(value).replace(/["\\]/g, '\\$&') + '"';
  url.searchParams.set('select', 'id,slug,title,start,end,timeZone,allDay,days');
  url.searchParams.set('or', '(' + ['hosts', 'vendors', 'collaborators', 'speakers'].map(role => role + '.cs.' + quoted([{ name }]))
    // An event names its venue only while its full address is public, so hidden locations never count.
    .concat('venue.cs.' + quoted({ name })).join(',') + ')');
  url.searchParams.set('end', 'lte.' + new Date().toISOString());
  url.searchParams.set('order', 'end.desc,id.asc');
  url.searchParams.set('limit', '3');
  const response = await fetch(url, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Prefer: 'count=exact' }, signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error('Event query failed');
  const events = await response.json<PersonEvents['events']>();
  const count = Number(response.headers.get('content-range')?.split('/')[1]);
  return { count: Number.isInteger(count) ? count : events.length, events };
}
