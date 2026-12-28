import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from '../src/server/api';
import { asTemplate, directories, eventSchema, profiles, type AdminEvent } from '../src/shared/admin';
import { dateRange, dayTimes } from '../src/shared/days';
import { socialLabels, socialLinksOf } from '../src/shared/socials';
import { agendaMinutes, agendaTime, dayLength, endsNextDay, eventDate, eventDates, instant, localTime, newEvent, publicationTime, readSchedule, savedTime, templateSchedule, writeSchedule, type Schedule } from '../src/admin/editor';
import site from '../src/content/site.json';
import { membership } from './session';

const env = {
  ENVIRONMENT: 'production',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'public',
  RATE_LIMITER: { limit: async () => ({ success: true }) },
} as const;
const headers = { origin: site.url, cookie: 'ts_session=example' };
afterEach(() => vi.unstubAllGlobals());

it('denies anonymous, cross-origin and non-admin writes before any mutation', async () => {
  const app = createApi(env);
  const stub = vi.fn().mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal('fetch', stub);
  expect((await app.inject('/api/admin/workspace')).statusCode).toBe(401);
  expect(
    (
      await app.inject({
        method: 'DELETE',
        url: '/api/admin/events/sample',
        headers: { ...headers, origin: 'https://other.example' },
      })
    ).statusCode
  ).toBe(403);
  expect((await app.inject({ method: 'DELETE', url: '/api/admin/events/sample', headers })).statusCode).toBe(401);
  expect(stub).toHaveBeenCalledOnce();
  expect(stub.mock.calls[0][0]).toContain('admin_session');
});

it('checks membership and keeps session credentials in the HttpOnly cookie', async () => {
  const app = createApi(env);
  const stub = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: 'example', expires_in: 3600, user: { factors: [] } }))
    .mockResolvedValueOnce(membership('aal1'));
  vi.stubGlobal('fetch', stub);
  const response = await app.inject({
    method: 'POST',
    url: '/api/admin/login',
    headers: { origin: site.url },
    payload: { email: 'test@example.org', password: 'test' },
  });
  expect(response.statusCode).toBe(200);
  expect(response.headers['set-cookie']).toContain('ts_mfa=example; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=300; Secure');
  expect(response.json()).toEqual({ enrolled: false });
  expect(stub.mock.calls[1][1].headers.Authorization).toBe('Bearer example');
});

it('renews a session in use for up to 12 hours after the authenticator code', async () => {
  const app = createApi(env);
  const token = (hours: number, method = 'totp') => 'a.' + Buffer.from(JSON.stringify({ amr: [
    { method, timestamp: Math.floor(Date.now() / 1000 - hours * 3600) }, { method: 'password', timestamp: Math.floor(Date.now() / 1000) }] })).toString('base64url') + '.c';
  const renew = async (cookie: string, answer = Response.json({ access_token: 'new', refresh_token: 'next', expires_in: 3600 })) => {
    const stub = vi.fn().mockResolvedValueOnce(membership()).mockResolvedValueOnce(answer);
    vi.stubGlobal('fetch', stub);
    const response = await app.inject({ method: 'POST', url: '/api/admin/session/renew', headers: { ...headers, cookie }, payload: {} });
    return { stub, response, cookies: response.headers['set-cookie'] as string[] | undefined };
  };
  const { stub, response, cookies } = await renew('ts_session=' + token(1) + '; ts_refresh=old');
  expect(response.json()).toEqual({ renewed: true });
  expect(JSON.parse(stub.mock.calls[1][1].body)).toEqual({ refresh_token: 'old' });
  expect(cookies).toEqual(['ts_session=new; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600; Secure',
    'ts_refresh=next; Path=/api/admin/session; HttpOnly; SameSite=Strict; Max-Age=3600; Secure']);

  // The last renewal stops at the limit.
  const late = (await renew('ts_session=' + token(11.5) + '; ts_refresh=old')).cookies!;
  for (const cookie of late) expect(Math.abs(Number(/Max-Age=(\d+)/.exec(cookie)![1]) - 1800)).toBeLessThan(5);

  // Too old, never confirmed with a code, unreadable, or nothing to renew with.
  for (const cookie of ['ts_session=' + token(12.1) + '; ts_refresh=old', 'ts_session=' + token(1, 'other') + '; ts_refresh=old', 'ts_session=example; ts_refresh=old', 'ts_session=' + token(1)]) {
    const refused = await renew(cookie);
    expect(refused.response.json()).toEqual({ renewed: false });
    expect(refused.stub).toHaveBeenCalledOnce();
    expect(refused.cookies).toBeUndefined();
  }
  // A refusal leaves the current session alone.
  const refused = await renew('ts_session=' + token(1) + '; ts_refresh=used', new Response('{}', { status: 400 }));
  expect(refused.response.json()).toEqual({ renewed: false });
  expect(refused.cookies).toBeUndefined();
});

it('allows incomplete drafts, validates publication and strips private input from the public location', async () => {
  const app = createApi(env);
  const draft = { ...newEvent(), title: 'Meetup', location: 'Untrusted', seed_key: 'no', locationHidden: true };
  expect(eventSchema.safeParse({ ...draft, published: true }).success).toBe(false);
  const scheduled = { ...draft, published: true, description: 'Meet up', address: { city: 'Pittsburgh' },
    publish_at: '2099-01-01T16:00:00Z', start: '2099-01-01T17:00:00Z', end: '2099-01-01T18:00:00Z' };
  expect(eventSchema.safeParse(scheduled).success).toBe(true);
  expect(eventSchema.safeParse({ ...scheduled, published: false }).success).toBe(false);
  expect(eventSchema.safeParse({ ...scheduled, publish_at: scheduled.start }).success).toBe(false);
  expect(eventSchema.safeParse({ ...scheduled, publish_at: '2000-01-01T00:00:00Z' }).success).toBe(false);
  expect(eventSchema.safeParse({ ...draft, reminders: [-1] }).success).toBe(false);
  expect(eventSchema.safeParse({ ...draft, url: 'javascript:alert(0)' }).success).toBe(false);
  const stub = vi
    .fn()
    .mockResolvedValueOnce(membership())
    .mockResolvedValueOnce(Response.json({ id: 'created', updated_at: '2030-01-01T00:00:00Z' }));
  vi.stubGlobal('fetch', stub);
  const result = await app.inject({ method: 'POST', url: '/api/admin/events', headers, payload: draft });
  expect(result.statusCode).toBe(200);
  const { item } = JSON.parse(stub.mock.calls[1][1].body);
  expect(result.json()).toEqual({ id: 'created', updated_at: '2030-01-01T00:00:00Z' });
  expect(item).not.toHaveProperty('location');
  expect(item).not.toHaveProperty('seed_key');
  expect(stub.mock.calls[1][0]).toContain('/rpc/save_event');
});

it('rejects invalid uploads before sending files to storage', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(membership()));
  const result = await createApi(env).inject({
    method: 'POST',
    url: '/api/admin/images',
    headers: { ...headers, 'content-type': 'image/png' },
    payload: 'not an image',
  });
  expect(result.statusCode).toBe(400);
  expect(fetch).toHaveBeenCalledOnce();
});

it('converts local times and inclusive all-day dates across daylight saving changes', () => {
  const zone = 'America/New_York';
  expect(instant('2026-03-08', zone, true)).toBe('2026-03-08T05:00:00Z');
  const end = instant('2026-03-08', zone, true, true);
  expect(end).toBe('2026-03-09T04:00:00Z');
  expect(localTime(end, zone, true, true)).toBe('2026-03-08');
  expect(instant('2026-07-10T10:30', 'America/Los_Angeles', false)).toBe('2026-07-10T17:30:00Z');
  expect(instant('2026-07-10T10:30', zone, false)).toBe('2026-07-10T14:30:00Z');
  expect(() => instant('2026-03-08T02:30', zone, false)).toThrow();
  expect(() => instant('2026-11-01T01:30', zone, false)).toThrow();
});

describe('event schedules', () => {
  const zone = 'America/New_York';
  const base = { ...newEvent(), title: 'Weekend', description: 'Join us', address: { city: 'Arlington' }, published: true };
  const day = (date: string, start = '10:00', end = '16:00') => ({ date, start, end });
  /** Saves a schedule, validates it and reads it back. */
  function trip(days: Schedule['days'], agenda: Schedule['agenda']) {
    const stored = writeSchedule({ days, agenda }, zone);
    const event = { ...base, ...stored, published: !!stored.end };
    const result = eventSchema.safeParse(event);
    expect(result.error?.issues[0]?.message).toBeUndefined();
    expect(readSchedule(result.data as AdminEvent)).toEqual({ days, agenda });
    return stored;
  }

  it('stores a single day as before', () => {
    expect(trip([day('2030-05-16', '18:00', '20:00')], [[[0, 'Arrive'], [30, 'Talks', 'Main room']]])).toEqual({
      allDay: false, start: '2030-05-16T22:00:00Z', end: '2030-05-17T00:00:00Z', days: null, agenda: [[0, 'Arrive'], [30, 'Talks', 'Main room']] });
  });
  it('keeps an agenda for each day, across gaps and daylight saving changes', () => {
    const stored = trip([day('2030-03-09'), day('2030-03-10'), day('2030-03-16', '09:30', '12:00')], [[[0, 'One']], [[60, 'Two']], [[30, 'Three']]]);
    expect(stored).toMatchObject({ start: '2030-03-09T15:00:00Z', end: '2030-03-16T16:00:00Z' });
    // The second day is only 23 hours later, because the clocks change overnight.
    expect(stored.agenda).toEqual([[0, 'One'], [23 * 60 + 60, 'Two'], [7 * 1440 - 30 - 60 + 30, 'Three']]);
  });
  it('runs past midnight', () => {
    const late = day('2030-05-16', '21:00', '01:00');
    expect(endsNextDay(late)).toBe(true);
    expect(trip([late], [[[210, 'Last song']]]).end).toBe('2030-05-17T05:00:00Z');
    expect([agendaTime(late, 210, zone), agendaMinutes(late, '00:30', zone), dayLength(late, zone)]).toEqual(['00:30', 210, 240]);
    // Without a date, for templates.
    const undated = { ...late, date: '' };
    expect([agendaTime(undated, 210, zone), agendaMinutes(undated, '00:30', zone), dayLength(undated, zone)]).toEqual(['00:30', 210, 240]);
  });
  it('never loses an unfinished draft', () => {
    expect(trip([day('', '18:00', '20:00')], [[[15, 'Arrive']]])).toMatchObject({ start: null, end: null, days: [day('', '18:00', '20:00')] });
    expect(trip([day('2030-05-16'), day('', '10:00', '')], [[], [[45, 'Later']]])).toMatchObject({ start: '2030-05-16T14:00:00Z', end: null });
    expect(trip([day('', '', '')], [[]]).days).toBeNull();
    // Equal times are treated as unfinished rather than a full day.
    expect(writeSchedule({ days: [day('2030-05-16', '10:00', '10:00')], agenda: [[]] }, zone).end).toBeNull();
  });
  it('reads events saved without a day list', () => {
    const agenda: [number, string][] = [[0, 'Start'], [1500, 'Second day']];
    const older = { ...base, start: '2030-05-16T14:00:00Z', end: '2030-05-17T20:00:00Z', agenda };
    expect(readSchedule(older)).toEqual({ days: [day('2030-05-16'), day('2030-05-17')], agenda: [[[0, 'Start']], [[60, 'Second day']]] });
    expect(readSchedule({ ...older, allDay: true, start: '2030-05-16T04:00:00Z', end: '2030-05-17T04:00:00Z', agenda: [] }).days)
      .toEqual([day('2030-05-16', '', '')]);
  });
  it('refuses overlapping, unordered, unfinished and out-of-hours days', () => {
    const [a, b] = [{ start: '2030-05-16T14:00:00Z', end: '2030-05-16T20:00:00Z' }, { start: '2030-05-18T14:00:00Z', end: '2030-05-18T20:00:00Z' }];
    const event = { ...base, start: a.start, end: b.end, days: [a, b] };
    const message = (changes: object) => eventSchema.safeParse({ ...event, ...changes }).error?.issues[0].message;
    expect(message({})).toBeUndefined();
    expect(message({ days: [b, a] })).toMatch('in order');
    expect(message({ days: [{ ...a, end: '2030-05-18T15:00:00Z' }, b] })).toMatch('in order');
    expect(message({ end: '2030-05-19T00:00:00Z' })).toMatch('in order');
    expect(message({ days: [a] })).toBeTruthy();
    expect(message({ days: Array(32).fill(a) })).toBeTruthy();
    expect(message({ agenda: [[600, 'Overnight']] })).toMatch('during its day');
    expect(message({ days: [day('2030-05-16'), day('')] })).toMatch('Finish every date');
  });
  it('keeps times but no dates in templates', () => {
    const template = asTemplate({ ...base, ...templateSchedule({ days: [day('2030-05-16'), day('2030-05-23')], agenda: [[[0, 'One']], [[30, 'Two']]] }) });
    expect(template).toMatchObject({ start: null, end: null, days: [day(''), day('')], agenda: [[0, 'One'], [1470, 'Two']] });
    expect(readSchedule(template)).toEqual({ days: [day(''), day('')], agenda: [[[0, 'One']], [[30, 'Two']]] });
    // Exact dates never reach a template, even from an older request.
    expect(asTemplate({ ...base, days: [{ start: '2030-05-16T14:00:00Z', end: '2030-05-16T20:00:00Z' }] })).toMatchObject({ days: null });
  });
  it('writes date ranges in the event’s time zone', () => {
    const days = [{ start: '2030-05-17T02:00:00Z', end: '2030-05-17T03:00:00Z' }, { start: '2031-01-01T02:00:00Z', end: '2031-01-01T03:00:00Z' }];
    expect(dateRange({ days, timeZone: zone })).toBe('May 16 to Dec 31, 2030');
    expect(dateRange({ days, timeZone: 'UTC' })).toBe('May 17, 2030 to Jan 1, 2031');
    expect(eventDates({ start: days[0].start, days: null, timeZone: zone, allDay: false })).toBe('May 16, 2030 @ 10:00 PM');
    expect(dayTimes(days[0], zone)).toBe('Thu, May 16, 10:00 PM to 11:00 PM');
  });
});

it('has no password management routes or code login', async () => {
  const app = createApi(env);
  vi.stubGlobal('fetch', vi.fn());
  for (const path of ['password', 'recover']) {
    const res = await app.inject({ method: 'POST', url: '/api/admin/' + path, headers, payload: {} });
    expect(res.statusCode).toBe(404);
  }
  const res = await app.inject({
    method: 'POST',
    url: '/api/admin/login',
    headers,
    payload: { email: 'editor@example.test', code: '123456' },
  });
  expect(res.statusCode).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it('protects archive actions and only sends a guarded archive timestamp to Supabase', async () => {
  const app = createApi(env);
  const stub = vi.fn();
  vi.stubGlobal('fetch', stub);
  for (const action of ['archive', 'restore']) {
    const url = '/api/admin/events/past-1/' + action;
    expect((await app.inject({ url, method: 'POST', headers: { origin: site.url } })).statusCode).toBe(401);
    stub
      .mockResolvedValueOnce(membership())
      .mockResolvedValueOnce(Response.json([{ id: 'past-1' }]));
    const response = await app.inject({ url, method: 'POST', headers, payload: { published: true } });
    expect(response.statusCode).toBe(200);
    const [path, options] = stub.mock.calls.at(-1)!;
    expect(path).toContain('id=eq.past-1&archived_at=' + (action === 'archive' ? 'is.null' : 'not.is.null'));
    expect(options.method).toBe('PATCH');
    expect(JSON.parse(options.body)).toEqual({ archived_at: action === 'archive' ? expect.any(String) : null });
  }
});

it('limits event deletion to archived, undated or ongoing records and reports an ineligible row', async () => {
  const stub = vi.fn().mockResolvedValueOnce(membership()).mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal('fetch', stub);
  const res = await createApi(env).inject({ method: 'DELETE', url: '/api/admin/events/ended', headers });
  expect(res.statusCode).toBe(409);
  expect(stub.mock.calls[1][0]).toContain('&or=(archived_at.not.is.null,end.is.null,end.gt.now)');
});

it('denies password-only sessions on protected routes and reads media anonymously', async () => {
  const app = createApi(env);
  const stub = vi.fn().mockImplementation(async (url: string) =>
    url.includes('/rpc/') ? membership('aal1') : new Response(null, { status: 404 })
  );
  vi.stubGlobal('fetch', stub);
  expect((await app.inject({ url: '/api/admin/session', headers })).statusCode).toBe(401);
  expect((await app.inject({ url: '/api/admin/events', method: 'POST', headers, payload: {} })).statusCode).toBe(401);
  const url = '/api/media/' + crypto.randomUUID() + '.jpg';
  expect((await app.inject({ url, headers })).statusCode).toBe(404);
  expect(stub.mock.calls.at(-1)![1].headers).not.toHaveProperty('Authorization');
});

it('blocks expired setup, replacement of a verified factor and access after membership removal', async () => {
  const app = createApi(env);
  const factor = { id: crypto.randomUUID(), status: 'verified', factor_type: 'totp' };
  const stub = vi.fn()
    .mockResolvedValueOnce(Response.json(null))
    .mockResolvedValueOnce(membership('aal1'))
    .mockResolvedValueOnce(Response.json({ factors: [factor] }))
    .mockResolvedValueOnce(membership('aal1'))
    .mockResolvedValueOnce(Response.json({ factors: [factor] }))
    .mockResolvedValueOnce(Response.json({ access_token: 'revoked', expires_in: 3600 }))
    .mockResolvedValueOnce(Response.json(null));
  vi.stubGlobal('fetch', stub);
  const post = (path: string, payload = {}) => app.inject({
    url: '/api/admin/mfa/' + path, method: 'POST', headers: { ...headers, cookie: 'ts_mfa=pending' }, payload,
  });
  expect((await post('challenge')).statusCode).toBe(401);
  expect((await post('enroll')).statusCode).toBe(409);
  const result = await post('verify', { challenge: crypto.randomUUID(), code: '012345' });
  expect(result.statusCode).toBe(403);
  expect(result.headers['set-cookie']).toBeUndefined();
  expect(result.body).not.toContain('revoked');
});

it('shows the local save time with a date for older saves', () => {
  const now = new Date(2030, 11, 18, 18);
  expect(savedTime(new Date(2030, 11, 18, 14, 35).toISOString(), now)).toBe('Saved at 2:35 PM');
  expect(savedTime(new Date(2030, 11, 17, 9, 5).toISOString(), now)).toBe('Saved Dec 17 at 9:05 AM');
});

it('allows optional event expectations up to 5000 characters and preserves paragraph breaks', () => {
  const draft = { ...newEvent(), title: 'Meetup' };
  const parse = (whatToExpect?: string | null) => eventSchema.safeParse({ ...draft, whatToExpect });
  expect(parse().success).toBe(true);
  expect(parse(null).success).toBe(true);
  expect(parse(' Intro\n\nBring a pen. ').data?.whatToExpect).toBe('Intro\n\nBring a pen.');
  expect(parse('a'.repeat(5000)).success).toBe(true);
  expect(parse('a'.repeat(5001)).success).toBe(false);
});

it('keeps only reusable settings and validates private locations, crops and gallery limits', async () => {
  const {asTemplate,areaLabel} = await import('../src/shared/admin');
  const {homepageEvents} = await import('../src/shared/events');
  const address = {name:'Private hall',street:'Secret street',region:'Northern Virginia',city:'Arlington',state:'VA'};
  expect(areaLabel(address)).toBe('Northern Virginia, Arlington, VA');
  const photo = {src:'/api/media/00000000-1111-2222-3333-444444444444.png',caption:'Workshop',alt:'Workshop',home:true};
  const e = {...newEvent(),title:'Meet & Greet',address,locationHidden:true,area:true,published:true,
    start:'2030-01-01T02:30:00Z',end:'2030-01-01T03:30:00Z',description:'Meet us',gallery:[photo],
    crop:{fill:true,x:55,y:25,zoom:2},url:'https://luma.com/example',recap:'Great day',slug:'old',id:'abc'};
  expect(eventSchema.safeParse(e).success).toBe(true);
  for(const patch of [{address:{name:'Hall'}},{locationHidden:false},{crop:{...e.crop,x:101}},
    {gallery:Array(21).fill(photo)},{gallery:[{...photo,src:'https://example.com'}]}])
    expect(eventSchema.safeParse({...e,...patch}).success).toBe(false);
  const template=asTemplate({...e,photo:'workshop'});
  expect(template).toMatchObject({photo:null,crop:null});
  expect(template).toMatchObject({start:null,end:null,published:false,url:'',gallery:[],recap:'',address});
  expect(template).not.toHaveProperty('slug');
  expect(template).not.toHaveProperty('id');
  const listings=['a','b','c','d'].map(id=>({id,title:e.title,start:e.start,timeZone:e.timeZone,allDay:false,location:'',url:'',
    featured:id==='d'?{position:2}:null}));
  expect(homepageEvents(listings).map(x=>x.id)).toEqual(['a','d','b']);
});

it('resolves past events by permanent link, date link and legacy ID', async () => {
  const {eventPageFromFeed} = await import('../src/shared/events');
  const event = {id:'original', slug:'past-meetup-ab1234', legacy_slug:'past-meetup-2025-04-10', title:'Past meetup', start:'2025-04-10',
    timeZone:'America/New_York', allDay:true, location:'Arlington, VA', url:''};
  for (const key of [event.slug, event.legacy_slug, event.id]) {
    expect(eventPageFromFeed({events:[],pastEvents:[event]},key)).toEqual({status:'ready',past:true,event});
  }
});

it('preserves protected admin editor and overlay URLs through login', async () => {
  const {redirectAdmin, returnPath} = await import('../src/shared/adminRoutes');
  for (const path of ['/admin/templates/new/preview?view=social', '/admin/templates/abc/edit',
    '/admin/events/abc/edit/preview', '/admin/events/abc/edit/venues/new',
    '/admin/events/abc/preview?device=mobile&q=coffee', '/admin/hosts/abc/edit', '/admin/speakers/new']) {
    const url = new URL(path,site.url);
    const login = new URL(redirectAdmin(url,false)!,site.url);
    expect(redirectAdmin(login,true)).toBe(path);
    expect(redirectAdmin(url,true)).toBeNull();
  }
  expect(redirectAdmin(new URL('/admin/events/abc/duplicate',site.url),true)).toBe('/admin/events');
  for (const path of ['//evil.test/admin','/admin/events/a/delete','/admin/login','/admin/hosts/new/preview'])
    expect(returnPath('?next='+encodeURIComponent(path))).toBe('/admin');
});

it('formats event and publication times in the event zone and omits all-day times', () => {
  const start = '2030-05-16T02:00:00Z';
  const zone = 'America/New_York';
  expect(eventDate(start, zone)).toBe('May 15, 2030 @ 10:00 PM');
  expect(eventDate(start, zone, true)).toBe('May 15, 2030');
  expect(publicationTime(start, zone)).toBe('May 15, 2030 @ 10:00 PM (America/New_York)');
});

it('reads a link saved before multiple links were supported', () => {
  for (const [url, platform] of [['https://www.instagram.com/a', 'instagram'], ['https://m.facebook.com/a', 'facebook'],
    ['https://twitter.com/a', 'x'], ['https://youtu.be/a', 'youtube'], ['https://notinstagram.com/a', 'website']])
    expect(socialLinksOf({ socialUrl: url })).toEqual([{ platform, url }]);
  expect(socialLinksOf({ socialUrl: '' })).toEqual([]);
  expect(socialLinksOf({ socialUrl: 'https://x.com/a', socialLinks: [] })).toEqual([]);
});

it('tells apart two accounts on one platform', () => {
  expect(socialLabels([{ platform: 'instagram', url: 'https://www.instagram.com/a/' }, { platform: 'x', url: 'https://x.com/a' },
    { platform: 'instagram', url: 'https://www.instagram.com/b' }]))
    .toEqual([{ label: 'Instagram', detail: 'instagram.com/a' }, { label: 'X' }, { label: 'Instagram', detail: 'instagram.com/b' }]);
});

const required = { name: 'Example', bio: 'About them', portrait: '/images/coffee-meetup-560.webp' };

it('validates social links in every directory', () => {
  const link = { platform: 'instagram', url: 'https://www.instagram.com/a' };
  for (const kind of directories) {
    const accepts = (socialLinks: unknown) => profiles[kind].safeParse({ ...required, socialLinks }).success;
    expect(accepts([link, { ...link, url: 'https://www.instagram.com/b' }]), kind).toBe(true);
    expect(accepts([])).toBe(true);
    for (const bad of [{ ...link, platform: 'myspace' }, { ...link, platform: '' }, { ...link, url: '' },
      { ...link, url: 'http://example.com' }, { ...link, url: 'javascript:alert(1)' }]) expect(accepts([bad])).toBe(false);
    expect(accepts(Array(10).fill(link))).toBe(true);
    expect(accepts(Array(11).fill(link))).toBe(false);
  }
});

it('stores how a logo or portrait sits in its frame', () => {
  for (const kind of ['hosts', 'vendors', 'collaborators', 'speakers'] as const) {
    const framing = { focus: '30% 70%', zoom: 1.5, fit: 'contain' };
    expect(profiles[kind].parse({ ...required, ...framing })).toMatchObject(framing);
    for (const bad of [{ focus: '101% 0%' }, { focus: '30.5% 1%' }, { zoom: 6 }, { zoom: .5 }, { fit: 'fill' }])
      expect(profiles[kind].safeParse({ ...required, ...bad }).success, kind + JSON.stringify(bad)).toBe(false);
  }
});

it('stores an optional short description for organizations', () => {
  for (const kind of ['hosts', 'vendors', 'collaborators'] as const) {
    const save = (bio?: string) => profiles[kind].parse({ name: 'Example', bio }).bio;
    expect(save('  Local roasters. ')).toBe('Local roasters.');
    expect(JSON.stringify(profiles[kind].parse({ name: 'Example', bio: '  ' }))).toBe('{"name":"Example"}');
    expect(save()).toBeUndefined();
    expect(profiles[kind].safeParse({ name: 'Example', bio: 'a'.repeat(601) }).success).toBe(false);
  }
});

it('keeps the older single link in step with the first social link', async () => {
  const app = createApi(env);
  const first = { platform: 'x', url: 'https://x.com/a' };
  const save = async (kind: string, data: object) => {
    const stub = vi.fn().mockResolvedValueOnce(membership()).mockResolvedValueOnce(Response.json([{ id: 'saved' }]));
    vi.stubGlobal('fetch', stub);
    const response = await app.inject({ method: 'POST', url: '/api/admin/directory/' + kind, headers, payload: { data: { ...required, ...data } } });
    expect(response.statusCode).toBe(200);
    return JSON.parse(stub.mock.calls[1][1].body).data;
  };
  for (const kind of directories)
    expect(await save(kind, { socialUrl: 'https://old.example', socialLinks: [first, { ...first, url: 'https://x.com/b' }] }))
      .toMatchObject({ socialUrl: first.url, socialLinks: [first, { ...first, url: 'https://x.com/b' }] });
  const cleared = await save('hosts', { socialUrl: first.url, socialLinks: [] });
  expect(cleared.socialLinks).toEqual([]);
  expect(cleared).not.toHaveProperty('socialUrl');
  expect(await save('hosts', { socialUrl: first.url })).toMatchObject({ socialUrl: first.url, socialLinks: [first] });
});
