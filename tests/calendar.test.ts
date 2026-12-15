import { afterEach, expect, it, vi } from 'vitest';
import { calendarLinks } from '../src/shared/calendar';
import { calendarFile, parseCalendar, loadEvents } from '../src/server/calendar';

const calendar = (...rows: string[]) => [
  'BEGIN:VCALENDAR', 'VERSION:2.0', ...rows.map((r, i) => `BEGIN:VEVENT\nUID:${i}\nSUMMARY:Gathering ${i}\n${r}\nEND:VEVENT`),
  'END:VCALENDAR',
].join('\n');
const feed = 'webcal://api2.luma.com/calendar/test.ics';
const now = Date.parse('2026-02-01T00:00:00Z');

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('converts local times, keeps public history, and filters invalid and cancelled listings', () => {
  const list = parseCalendar(calendar(
    'DTSTART;TZID=America/Chicago:20260704T100000\nURL:https://lu.ma/summer\nLOCATION:Park\\, IL',
    'DTSTART:20260302T120000\nDESCRIPTION:Sign up https://luma.com/coffee',
    'DTSTART:20260201T183000Z\nURL:javascript:invalid',
    'DTSTART:20260202T173000Z\nSTATUS:CANCELLED',
    'DTSTART:20260303T173000Z\nCLASS:PRIVATE',
    'DTSTART:20260101T183000Z\nURL:https://luma.com/past',
    'DTSTART:20260103T190000Z\nDTEND:20260103T180000Z',
    'LOCATION:Missing date',
  ));
  expect(list.map(i => i.start)).toEqual(['2026-01-01T18:30:00.000Z', '2026-02-01T18:30:00.000Z', '2026-03-02T17:00:00.000Z', '2026-07-04T15:00:00.000Z']);
  expect(list.map(i => i.url)).toEqual(['https://luma.com/past', '', 'https://luma.com/coffee', 'https://lu.ma/summer']);
  expect(list[3]).toMatchObject({ location: 'Park, IL', timeZone: 'America/Chicago' });
  expect(list[1].timeZone).toBe('America/New_York');
  expect(parseCalendar(calendar())).toEqual([]);
});

it('uses local all-day boundaries, timed ends, durations, and explicit end timezones', () => {
  const list = parseCalendar(calendar(
    'DTSTART;VALUE=DATE:20260131',
    'DTSTART;VALUE=DATE:20260201\nDTEND;VALUE=DATE:20260203',
    'DTSTART:20260201T163000Z\nDURATION:PT2H',
    'DTSTART;TZID=America/Chicago:20260704T100000\nDTEND;TZID=America/New_York:20260704T123000',
  ));
  expect(list.map(i => new Date(i.end).toISOString())).toEqual([
    '2026-02-01T05:00:00.000Z', '2026-02-03T05:00:00.000Z',
    '2026-02-01T18:30:00.000Z', '2026-07-04T16:30:00.000Z',
  ]);
  expect(list[0].allDay).toBe(true);
});

it('caches successful feeds for 15 minutes and moves completed events into newest-first history', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const request = vi.fn().mockResolvedValue(new Response(calendar(
    'DTSTART:20260131T230000Z\nDTEND:20260201T000500Z\nURL:https://luma.com/ongoing\nDESCRIPTION:An introduction.\\n\\nA longer story.',
    'DTSTART:20260115T190000Z\nURL:https://luma.com/old',
    'DTSTART:20260120T180000Z',
  )));
  vi.stubGlobal('fetch', request);
  const put = vi.fn();
  const match = vi.fn();
  const cache = { match, put } as unknown as Cache;
  const initial = await loadEvents(feed, cache);
  expect(initial.events).toHaveLength(1);
  expect(initial.events[0]).toMatchObject({ summary: 'An introduction.', description: 'A longer story.' });
  expect(initial.events[0].end).toBe('2026-02-01T00:05:00.000Z');
  expect(calendarFile(initial.events[0])).toContain('DTEND:20260201T000500Z');
  expect(initial.events[0].id).toMatch(/^[a-f0-9]{32}$/);
  expect(initial.pastEvents).toBeUndefined();
  expect(put.mock.calls[0][1].headers.get('Cache-Control')).toContain('900');
  match.mockResolvedValue(put.mock.calls[0][1]);
  vi.setSystemTime(now + 5 * 60000);
  const archived = await loadEvents(feed, cache, true);
  expect(archived.events).toEqual([]);
  expect(archived.pastEvents?.[0].id).toBe(initial.events[0].id);
  expect(archived.pastEvents?.map(i => i.title)).toEqual(['Gathering 0', 'Gathering 2', 'Gathering 1']);
  expect(request).toHaveBeenCalledOnce();
});

it('rejects invalid or failed feeds without caching them', async () => {
  const cache = { match: vi.fn(), put: vi.fn() };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Unavailable', {status: 503})));
  await expect(loadEvents(feed, cache as unknown as Cache)).rejects.toThrow();
  expect(cache.put).not.toHaveBeenCalled();
  expect(() => parseCalendar('<html>Error</html>')).toThrow();
});

it('keeps local all-day dates and exclusive ends across daylight saving changes', () => {
  const event = {
    id: 'spring', title: 'Art, music & coffee', location: 'DC', url: 'https://lu.ma/spring',
    start: '2026-03-08T05:00:00.000Z', end: '2026-03-09T04:00:00.000Z', timeZone: 'America/New_York', allDay: true,
  };
  const [google, outlook] = calendarLinks(event).map(link => new URL(link.href, event.url).searchParams);
  expect(google.get('dates')).toBe('20260308/20260309');
  expect(outlook.get('startdt')).toBe('2026-03-08');
  expect(outlook.get('allday')).toBe('true');
  const file = calendarFile(event);
  expect(file).toContain('DTSTART;VALUE=DATE:20260308');
  expect(file).toContain('DTEND;VALUE=DATE:20260309');
  expect(file).toContain('SUMMARY:Art\\, music & coffee');
});
