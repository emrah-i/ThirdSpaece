import type { Feed, Listing } from '../shared/events';
import type { Env } from './env';

export async function eventFeed(env: Env, includePast: boolean, id?: string): Promise<Feed> {
  const feed: Feed = includePast ? { events: [], pastEvents: [] } : { events: [] };
  if (id !== undefined && !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) return feed;
  const now = Date.now();
  try {
    const url = new URL('/rest/v1/events', env.SUPABASE_URL);
    url.searchParams.set('select', 'id,title,location,url,start,end,timeZone,allDay,description,summary,photo,hosts,vendors,speakers,agenda,registrationClosed,whatToExpect,recap,locationHidden,reminders');
    url.searchParams.set('order', 'start.asc,id.asc');
    if (id) url.searchParams.set('id', 'eq.' + id);
    if (!includePast) url.searchParams.set('end', 'gt.' + new Date(now).toISOString());
    const signal = AbortSignal.timeout(7000);
    let offset = 0;
    do {
      url.searchParams.set('offset', String(offset));
      const response = await fetch(url, {
        headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Prefer: 'count=exact' }, signal,
      });
      if (!response.ok) throw new Error('Event query failed');
      const rows = await response.json<(Listing & { end: string })[]>();
      for (const row of rows) {
        row.start = new Date(row.start).toISOString();
        row.end = new Date(row.end).toISOString();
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
