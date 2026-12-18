import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from '../src/server/api';
import { eventSchema } from '../src/shared/admin';
import { instant, localTime, newEvent, savedTime } from '../src/admin/editor';
import site from '../src/content/site.json';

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
  expect(stub.mock.calls[0][0]).toContain('admin_assurance');
});

it('checks membership and keeps session credentials in the HttpOnly cookie', async () => {
  const app = createApi(env);
  const stub = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ access_token: 'example', expires_in: 3600, user: { factors: [] } }))
    .mockResolvedValueOnce(Response.json('aal1'));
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
    .mockResolvedValueOnce(Response.json('aal2'))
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
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json('aal2')));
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
      .mockResolvedValueOnce(Response.json('aal2'))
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
  const stub = vi.fn().mockResolvedValueOnce(Response.json('aal2')).mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal('fetch', stub);
  const res = await createApi(env).inject({ method: 'DELETE', url: '/api/admin/events/ended', headers });
  expect(res.statusCode).toBe(409);
  expect(stub.mock.calls[1][0]).toContain('&or=(archived_at.not.is.null,end.is.null,end.gt.now)');
});

it('denies password-only sessions on protected routes and reads media anonymously', async () => {
  const app = createApi(env);
  const stub = vi.fn().mockImplementation(async (url: string) =>
    url.includes('/rpc/') ? Response.json('aal1') : new Response(null, { status: 404 })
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
    .mockResolvedValueOnce(Response.json('aal1'))
    .mockResolvedValueOnce(Response.json({ factors: [factor] }))
    .mockResolvedValueOnce(Response.json('aal1'))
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
