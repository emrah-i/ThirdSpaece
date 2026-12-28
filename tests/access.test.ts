import Fastify, { type RouteOptions } from 'fastify';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newEvent } from '../src/admin/editor';
import site from '../src/content/site.json';
import { adminRoutes } from '../src/server/admin';
import { createApi } from '../src/server/api';
import type { Env } from '../src/server/env';
import { expandPermissions, implied, permissions, type Permission } from '../src/shared/permissions';
import { redirectAdmin } from '../src/shared/adminRoutes';
import { createHandler } from '../supabase/functions/staff-accounts/handler';
import { membership, ownerSession } from './session';

const env: Env = {
  ENVIRONMENT: 'production', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public',
  RESEND_API_KEY: 'fixture', EMAIL_FROM: 'Third Spæce <hello@example.test>',
  RATE_LIMITER: { limit: async () => ({ success: true }) },
};
const headers = { origin: site.url, cookie: 'ts_session=example' };
const id = '00000000-0000-4000-8000-000000000002';
const staff = (...chosen: Permission[]) =>
  membership({ id, owner: false, name: 'Jane', role: 'Editor', permissions: expandPermissions(chosen) });
afterEach(() => vi.unstubAllGlobals());

describe('admin routes', () => {
  const routes: { method: string; url: string; open: boolean; declared: boolean }[] = [];
  beforeAll(async () => {
    const app = Fastify();
    app.addHook('onRoute', (route: RouteOptions) => {
      if (route.method === 'HEAD' || !route.url.startsWith('/api/admin')) return;
      routes.push({ method: String(route.method), url: route.url,
        open: !!route.config?.publicAuth, declared: !!route.config?.needs });
    });
    adminRoutes(app, env);
    await app.ready();
  });

  it('all declare who may use them', () => {
    expect(routes.length).toBeGreaterThan(20);
    expect(routes.filter(route => !route.open && !route.declared)).toEqual([]);
    expect(routes.filter(route => route.open).map(route => route.url).sort()).toEqual([
      '/api/admin/invite/accept', '/api/admin/login', '/api/admin/logout',
      '/api/admin/mfa/challenge', '/api/admin/mfa/enroll', '/api/admin/mfa/verify',
    ]);
  });

  it('refuse someone with no permissions, and refuse account management to every staff role', async () => {
    const app = createApi(env);
    const send = (route: { method: string; url: string }) => app.inject({
      method: route.method as 'GET', headers, payload: route.method === 'GET' || route.method === 'DELETE' ? undefined : {},
      url: route.url.replace(':kind', 'vendors').replace(/:(id|eventId)/g, id),
    });
    for (const route of routes.filter(r => !r.open && !/\/(session|session\/renew|workspace)$/.test(r.url))) {
      const chosen = /\/(staff|roles)/.test(route.url) ? permissions : [];
      const stub = vi.fn().mockResolvedValueOnce(staff(...chosen));
      vi.stubGlobal('fetch', stub);
      const response = await send(route);
      expect(response.statusCode, route.method + ' ' + route.url).toBe(403);
      expect(response.json()).toMatchObject({ forbidden: true });
      expect(stub, 'only the session is checked').toHaveBeenCalledOnce();
    }
  });
});

it('checks the operation each request performs', async () => {
  const app = createApi(env);
  const draft = { ...newEvent(), title: 'Meetup' };
  const cases: [Permission, 'POST' | 'DELETE', string, object | undefined, boolean][] = [
    ['vendors.create', 'POST', 'directory/vendors', { data: { name: 'A' } }, true],
    ['vendors.create', 'POST', 'directory/vendors', { id, data: { name: 'A' } }, false],
    ['vendors.update', 'POST', 'directory/vendors', { id, data: { name: 'A' } }, true],
    ['vendors.update', 'POST', 'directory/hosts', { id, data: { name: 'A' } }, false],
    ['vendors.update', 'DELETE', 'vendors/' + id, undefined, false],
    ['vendors.delete', 'DELETE', 'vendors/' + id, undefined, true],
    ['events.update', 'POST', 'events', draft, false],
    ['events.create', 'POST', 'events', draft, true],
    ['events.update', 'POST', 'events', { ...draft, id: 'a', updated_at: '2030-01-01T00:00:00Z' }, true],
    ['templates.create', 'POST', 'templates', { id, name: 'A', event: draft }, false],
    ['attendees.create', 'POST', 'events/a/attendance/attendee', { id, edits: {} }, false],
    ['attendees.update', 'POST', 'events/a/attendance/attendee', { id, edits: {} }, true],
    ['attendees.create', 'POST', 'events/a/attendance/check-in', { ids: [id], attended: true }, false],
    ['attendees.update', 'POST', 'events/a/attendance/check-in', { ids: [id], attended: true }, true],
    ['attendees.update', 'POST', 'events/a/attendance/luma/sync', {}, false],
    ['attendees.delete', 'DELETE', 'events/a/attendance/attendee/' + id, undefined, true],
  ];
  for (const [permission, method, path, payload, allowed] of cases) {
    const stub = vi.fn().mockResolvedValueOnce(staff(permission))
      .mockImplementation(async () => Response.json(path === 'events' ? { id: 'a' } : [{ id }]));
    vi.stubGlobal('fetch', stub);
    const response = await app.inject({ method, url: '/api/admin/' + path, headers, payload });
    expect(response.statusCode, permission + ' ' + method + ' ' + path).toBe(allowed ? 200 : 403);
    if (!allowed) expect(stub).toHaveBeenCalledOnce();
  }
});

it('saves a short template summary beside the event', async () => {
  const app = createApi(env);
  const save = async (summary?: string) => {
    const stub = vi.fn().mockResolvedValueOnce(staff('templates.create')).mockImplementation(async () => Response.json([{ id }]));
    vi.stubGlobal('fetch', stub);
    const response = await app.inject({ method: 'POST', url: '/api/admin/templates', headers, payload: { name: 'A', summary, event: { ...newEvent(), title: 'Meetup' } } });
    return { status: response.statusCode, body: stub.mock.calls[1] && JSON.parse(stub.mock.calls[1][1].body).data };
  };
  const { status, body } = await save(' Monthly mornings ');
  expect(status).toBe(200);
  expect(body).toMatchObject({ name: 'A', summary: 'Monthly mornings', event: { title: 'Meetup', summary: '' } });
  expect((await save()).body).not.toHaveProperty('summary');
  expect((await save('a'.repeat(201))).status).toBe(400);
});

it('passes on a refusal from the database, and returns 404 for unknown areas', async () => {
  const app = createApi(env);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(staff('events.create')).mockResolvedValueOnce(new Response('{}', { status: 403 })));
  const refused = await app.inject({ method: 'POST', url: '/api/admin/events', headers,
    payload: { ...newEvent(), title: 'x', id: 'someone-elses', updated_at: '2030-01-01T00:00:00Z' } });
  expect([refused.statusCode, refused.json().forbidden]).toEqual([403, true]);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(membership()));
  expect((await app.inject({ method: 'DELETE', url: '/api/admin/staff_roles/' + id, headers })).statusCode).toBe(404);
});

it('blames the event only when a featured event is no longer available', async () => {
  for (const [status, code, message] of [[409, 409, 'has ended'], [400, 502, 'Could not save']] as const) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(staff('events.publish')).mockResolvedValueOnce(new Response('{}', { status })));
    const res = await createApi(env).inject({ method: 'POST', url: '/api/admin/featured', headers, payload: ['a', null, null] });
    expect([res.statusCode, res.json().message]).toEqual([code, expect.stringContaining(message)]);
  }
});

it('loads only readable areas and names event partners without opening the directory', async () => {
  const event = { id: 'a', hosts: [], vendors: [id], collaborators: [], speakers: [], venue_id: null,
    credits: { hosts: null, vendors: [{ name: 'Starbucks' }] } };
  const stub = vi.fn(async (url: string) => url.includes('admin_session') ? staff('events.read')
    : Response.json(url.includes('admin_events') ? [event] : []));
  vi.stubGlobal('fetch', stub);
  const workspace = (await createApi(env).inject({ url: '/api/admin/workspace', headers })).json();
  expect(stub.mock.calls.map(([url]) => /v1\/(rpc\/)?(\w+)/.exec(url)![2]).sort()).toEqual(['admin_events', 'admin_session', 'featured']);
  expect(workspace).toMatchObject({ vendors: [{ id, data: { name: 'Starbucks' } }], hosts: [], templates: [],
    session: { owner: false, permissions: ['events.read'] } });
  expect(workspace.events[0]).not.toHaveProperty('credits');
  expect(workspace).not.toHaveProperty('guests');
});

it('totals guests by event without loading anything that identifies them', async () => {
  const none = { event_id: 'a', luma_status: null, luma_checked_in_at: null, manual_checked_in_at: null, manual_added: false };
  const guests = [
    { ...none, luma_status: 'approved' },
    { ...none, luma_status: 'approved', luma_checked_in_at: '2030-01-01T00:00:00Z' },
    { ...none, manual_added: true },
    { ...none, luma_status: 'not_listed', manual_checked_in_at: '2030-01-01T00:00:00Z' },
    ...['waitlist', 'pending_approval', 'declined', 'invited', 'not_listed'].map(luma_status => ({ ...none, luma_status })),
    { ...none, event_id: 'b', luma_status: 'waitlist' },
  ];
  const stub = vi.fn(async (url: string) => url.includes('admin_session') ? staff('attendees.read')
    : Response.json(url.includes('event_attendees') ? guests : []));
  vi.stubGlobal('fetch', stub);
  const workspace = (await createApi(env).inject({ url: '/api/admin/workspace', headers })).json();
  expect(workspace.guests).toEqual({ a: { expected: 4, attended: 2 }, b: { expected: 0, attended: 0 } });
  const query = new URL(stub.mock.calls.map(([url]) => url).find(url => url.includes('event_attendees'))!);
  expect(query.searchParams.get('select')).toBe('event_id,luma_status,luma_checked_in_at,manual_checked_in_at,manual_added');
});

describe('invitations', () => {
  const accept = (payload: object, cookie = '') => createApi(env).inject({
    method: 'POST', url: '/api/admin/invite/accept', headers: { origin: site.url, cookie }, payload });
  const token_hash = 'a'.repeat(56);

  it('sets a password and continues to authenticator setup, never straight to a session', async () => {
    const stub = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'opened' }))
      .mockResolvedValueOnce(membership('aal1')).mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal('fetch', stub);
    const response = await accept({ token_hash, type: 'invite', password: 'long enough password' });
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(stub.mock.calls[0][1].body)).toEqual({ type: 'invite', token_hash });
    const cookies = response.headers['set-cookie'] as string[];
    expect(cookies[0]).toContain('ts_session=; ');
    expect(cookies[1]).toContain('ts_mfa=opened; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=300; Secure');
    expect(response.body).not.toContain('opened');
  });

  it('lets a rejected password be corrected without a new link', async () => {
    const stub = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'opened' })).mockResolvedValueOnce(membership('aal1'))
      .mockResolvedValueOnce(Response.json({ error_code: 'weak_password' }, { status: 422 }))
      .mockResolvedValueOnce(membership('aal1')).mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal('fetch', stub);
    const weak = await accept({ token_hash, type: 'invite', password: 'passwordpassword' });
    expect([weak.statusCode, weak.json().opened]).toEqual([400, true]);
    expect((await accept({ password: 'a better password' }, 'ts_mfa=opened')).statusCode).toBe(200);
    expect(stub.mock.calls[4][1].headers.Authorization).toBe('Bearer opened');
  });

  it('rejects used links, short passwords and accounts without a role', async () => {
    const stub = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 403 }))
      .mockResolvedValueOnce(Response.json({ access_token: 'stranger' })).mockResolvedValueOnce(Response.json(null));
    vi.stubGlobal('fetch', stub);
    for (let i = 0; i < 2; i++) {
      const response = await accept({ token_hash, type: 'recovery', password: 'long enough password' });
      expect(response.statusCode).toBe(400);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect((await accept({ token_hash, type: 'invite', password: 'short' })).statusCode).toBe(400);
    expect((await accept({ password: 'long enough password' })).statusCode).toBe(400);
    expect(stub).toHaveBeenCalledTimes(3);
  });

  it('emails the link and returns it to the Owner, even if the email fails', async () => {
    for (const sent of [true, false]) {
      const stub = vi.fn().mockResolvedValueOnce(membership())
        .mockResolvedValueOnce(Response.json({ id, token: 'secret-token', type: 'invite' }))
        .mockResolvedValueOnce(sent ? Response.json({ id: 'email' }) : new Response('', { status: 500 }));
      vi.stubGlobal('fetch', stub);
      const response = await createApi(env).inject({ method: 'POST', url: '/api/admin/staff', headers,
        payload: { name: 'Jane <b>', email: 'Jane@Example.test', role_id: id } });
      expect(response.json()).toEqual({ url: site.url + '/admin/invite#token=secret-token&type=invite', emailed: sent });
      expect(stub.mock.calls[1][0]).toBe('https://example.supabase.co/functions/v1/staff-accounts');
      expect(JSON.parse(stub.mock.calls[1][1].body)).toEqual({ action: 'invite', name: 'Jane <b>', email: 'jane@example.test', role_id: id });
      const email = JSON.parse(stub.mock.calls[2][1].body);
      expect(email.to).toEqual(['jane@example.test']);
      expect(email.html).toContain('Jane &#60;b&#62;');
      expect(email.html).not.toContain('<b>');
    }
  });

  it('opens the invitation page signed in or out, and keeps it out of sign-in redirects', () => {
    const url = new URL('/admin/invite', site.url);
    expect([redirectAdmin(url, false), redirectAdmin(url, true)]).toEqual([null, null]);
    expect(redirectAdmin(new URL('/admin/login?next=%2Fadmin%2Finvite', site.url), true)).toBe('/admin');
    expect(redirectAdmin(new URL('/admin/access/roles', site.url), true)).toBeNull();
  });
});

describe('account service', () => {
  const handler = createHandler({ url: 'https://example.supabase.co', publishable: 'public', secret: 'top-secret' });
  const call = (body: object) => handler(new Request('https://example.supabase.co/functions/v1/staff-accounts', {
    method: 'POST', headers: { Authorization: 'Bearer caller' }, body: JSON.stringify(body) }));
  /** Answers each request by "METHOD path" and records them, so the order and the key used are visible. */
  function supabase(answers: Record<string, unknown>, session: unknown = { assurance: 'aal2', ...ownerSession }) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const key = init.method + ' ' + new URL(url).pathname.replace(/^\/(rest|auth)\/v1\//, '');
      const sent = init.headers as Record<string, string>;
      const elevated = sent.apikey === 'top-secret';
      expect(elevated, key).toBe(url.includes('/auth/v1/admin/'));
      expect(sent.Authorization, key).toBe(elevated ? undefined : 'Bearer caller');
      calls.push(key);
      if (key.endsWith('admin_session')) return Response.json(session);
      const answer = answers[key];
      return answer instanceof Response ? answer : Response.json(answer ?? {});
    }));
    return calls;
  }

  it('refuses everyone but the Owner with a verified code, before using the secret key', async () => {
    for (const session of [null, { assurance: 'aal1' }, { ...ownerSession, assurance: 'aal1' },
      { ...ownerSession, assurance: 'aal2', owner: false }]) {
      for (const action of ['invite', 'reset', 'delete']) {
        const calls = supabase({}, session);
        expect((await call({ action, id, name: 'x', email: 'x@example.test', role_id: id })).status).toBe(403);
        expect(calls).toEqual(['POST rpc/admin_session']);
      }
    }
  });

  it('removes a new account when its role cannot be saved, but never an older one', async () => {
    for (const [created, removed] of [[new Date(), true], [new Date(0), false]] as const) {
      const calls = supabase({ 'GET staff': [], 'POST staff': new Response('{}', { status: 409 }),
        'POST admin/generate_link': { id, created_at: created.toISOString(), hashed_token: 't', verification_type: 'invite' } });
      expect((await call({ action: 'invite', name: 'Jane', email: 'jane@example.test', role_id: id })).status).toBe(409);
      expect(calls.includes('DELETE admin/users/' + id)).toBe(removed);
    }
  });

  it('locks out old sessions, password and authenticator before issuing a reset link', async () => {
    const calls = supabase({ 'PATCH staff': [{ email: 'jane@example.test' }], [`GET admin/users/${id}/factors`]: [{ id: 'factor' }],
      ['GET admin/users/' + id]: { id, email_confirmed_at: '2030-01-01' },
      'POST admin/generate_link': { id, hashed_token: 'new', verification_type: 'recovery' } });
    expect(await (await call({ action: 'reset', id })).json()).toEqual({ id, email: 'jane@example.test', token: 'new', type: 'recovery' });
    expect(calls.slice(1)).toEqual(['PATCH staff', 'PUT admin/users/' + id, `GET admin/users/${id}/factors`,
      `DELETE admin/users/${id}/factors/factor`, 'GET admin/users/' + id, 'POST admin/generate_link']);
  });

  it('only touches staff accounts and hides internal errors', async () => {
    for (const action of ['reset', 'delete']) {
      const calls = supabase({ 'PATCH staff': [], 'GET staff': [] });
      expect((await call({ action, id })).status).toBe(404);
      expect(calls.some(name => name.includes('admin/'))).toBe(false);
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    supabase({ 'GET staff': [{ user_id: id }], ['DELETE admin/users/' + id]: new Response('{"msg":"top-secret detail"}', { status: 500 }) });
    const failed = await call({ action: 'delete', id });
    expect([failed.status, await failed.text()]).toEqual([503, '{"message":"Account service unavailable. Try again."}']);
    expect((await call({ action: 'delete', id: '../x' })).status).toBe(400);
  });
});

it('locks reads that other permissions depend on', () => {
  const chosen: Permission[] = ['attendees.update'];
  expect(expandPermissions(chosen)).toEqual(['events.read', 'attendees.read', 'attendees.update']);
  expect(implied(expandPermissions(chosen), 'events.read')).toBe(true);
  expect(implied(chosen, 'attendees.update')).toBe(false);
});
