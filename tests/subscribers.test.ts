import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import site from '../src/content/site.json';
import { createApi } from '../src/server/api';
import type { Env } from '../src/server/env';
import { redirectAdmin, tabFor } from '../src/shared/adminRoutes';
import { expandPermissions, type Permission } from '../src/shared/permissions';
import { unsubscribedAt } from '../src/shared/subscribers';
import { membership } from './session';

const env: Env = {
  ENVIRONMENT: 'production', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public',
  RATE_LIMITER: { limit: async () => ({ success: true }) }, MAILCHIMP_API_KEY: 'testonly-us12', MAILCHIMP_AUDIENCE_ID: 'audience',
};
const headers = { origin: site.url, cookie: 'ts_session=example' };
const email = 'jane@example.test';
const id = '33e89525c1768b83de106c0ef199bbe3';
const root = 'https://us12.api.mailchimp.com/3.0';
const base = '/lists/audience/members/' + id;
type Call = { method: string; path: string; body?: any };
let calls: Call[];

/** Answers Mailchimp requests by "METHOD path" and records them. Unlisted reads return an empty object. */
function mailchimp(answers: Record<string, unknown> = {}, ...permissions: Permission[]) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url.includes('admin_session')) return permissions.length
      ? membership({ owner: false, permissions: expandPermissions(permissions) }) : membership();
    expect(url.startsWith(root)).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer testonly-us12');
    const { pathname, search } = new URL(url);
    const path = pathname.replace('/3.0', '');
    calls.push({ method: init.method!, path: path + search, body: init.body && JSON.parse(String(init.body)) });
    const answer = answers[init.method + ' ' + path];
    if (answer instanceof Error) throw answer;
    return answer instanceof Response ? answer.clone() : Response.json(answer ?? {});
  }));
}
const send = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object, settings = env) =>
  createApi(settings).inject({ method, url: '/api/admin/subscribers' + path, headers, payload });
const person = (status: string, more = {}) => ({ id, email_address: email, status, ...more });
beforeEach(() => mailchimp());
afterEach(() => vi.unstubAllGlobals());

it('lists contacts by status with only the fields the list shows', async () => {
  mailchimp({ 'GET /lists/audience/members': { total_items: 70, members: [person('subscribed', { full_name: 'Jane', ip_opt: '192.0.2.1' })] } });
  const response = await send('GET', '?status=subscribed&offset=50');
  expect(response.json()).toEqual({ total: 70, members: [{ id, email_address: email, status: 'subscribed', full_name: 'Jane' }] });
  const params = new URLSearchParams(calls[0].path.split('?')[1]);
  expect(Object.fromEntries(params)).toMatchObject({ count: '50', offset: '50', status: 'subscribed', sort_field: 'timestamp_opt', sort_dir: 'DESC' });
  for (const bad of ['?status=everyone', '?offset=-1']) expect((await send('GET', bad)).statusCode).toBe(400);
});

it('counts each status', async () => {
  mailchimp({ 'GET /lists/audience/members': { total_items: 3 } });
  expect((await send('GET', '/counts')).json()).toEqual({ subscribed: 3, pending: 3, unsubscribed: 3, cleaned: 3 });
});

it('searches this audience once per person and applies the status', async () => {
  const other = { ...person('pending'), id: 'b'.repeat(32) };
  mailchimp({ 'GET /search-members': { exact_matches: { members: [person('subscribed')], total_items: 1 },
    full_search: { members: [person('subscribed'), other], total_items: 40 } } });
  const all = (await send('POST', '/search', { query: 'jane' })).json();
  expect([all.members.length, all.total, all.partial]).toEqual([2, 2, true]);
  expect(calls[0].path).toBe('/search-members?list_id=audience&query=jane');
  const pending = (await send('POST', '/search', { query: 'jane', status: 'pending' })).json();
  expect(pending.members.map((row: { id: string }) => row.id)).toEqual([other.id]);
  expect((await send('POST', '/search', { query: 'j' })).statusCode).toBe(400);
});

describe('details', () => {
  const feed = [{ activity_type: 'unsub', created_at_timestamp: '2026-02-01T00:00:00+00:00' },
    { activity_type: 'unsub', created_at_timestamp: '2026-03-01T00:00:00+00:00' }, { activity_type: 'open', created_at_timestamp: '2026-04-01T00:00:00+00:00' }];
  const answers = {
    ['GET ' + base]: person('unsubscribed', { web_id: 42, brand_new_field: 'kept', _links: [{ href: 'x' }] }),
    [`GET ${base}/tags`]: { tags: [{ id: 1, name: 'Third Spæce Events' }] },
    [`GET ${base}/activity-feed`]: { activity: feed },
    [`GET ${base}/notes`]: { notes: [{ id: 5, note: 'Hi', _links: [] }] },
    'GET /lists/audience/merge-fields': { merge_fields: [{ tag: 'FNAME', name: 'First Name', type: 'text' }] },
    'GET /lists/audience/interest-categories': { categories: [{ id: 'c1', title: 'Topics' }] },
    'GET /lists/audience/interest-categories/c1/interests': { interests: [{ id: 'i1', name: 'Coffee' }] },
    'GET /lists/audience': { subscribe_url_short: 'https://eepurl.com/x' },
  };

  it('returns everything Mailchimp has, including fields added later', async () => {
    mailchimp(answers);
    const body = (await send('GET', '/' + id)).json();
    expect(body.member).toEqual(person('unsubscribed', { web_id: 42, brand_new_field: 'kept' }));
    expect(body).toMatchObject({ notes: [{ id: 5, note: 'Hi' }], events: [], goals: [], signupUrl: 'https://eepurl.com/x',
      groups: [{ id: 'c1', title: 'Topics', options: [{ id: 'i1', name: 'Coffee' }] }],
      mailchimpUrl: 'https://us12.admin.mailchimp.com/lists/members/view?id=42' });
    expect(unsubscribedAt(body)).toBe('2026-03-01T00:00:00+00:00');
    expect(unsubscribedAt({ activity: null })).toBeUndefined();
  });

  it('marks a section that failed instead of failing the page', async () => {
    mailchimp({ ...answers, [`GET ${base}/notes`]: new Response('', { status: 500 }), [`GET ${base}/goals`]: new Error('offline'),
      'GET /lists/audience/interest-categories/c1/interests': new Response('', { status: 429 }) });
    const response = await send('GET', '/' + id);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ notes: null, goals: null, groups: null, activity: feed });
  });
});

it('adds people as pending and leaves existing contacts alone', async () => {
  mailchimp({ ['GET ' + base]: new Response('{}', { status: 404 }) });
  expect((await send('POST', '', { email: 'Jane@Example.test' })).json()).toEqual({ id, existing: false });
  expect(calls[1]).toMatchObject({ method: 'POST', path: '/lists/audience/members', body: { status: 'pending', tags: ['Third Spæce Events'] } });
  mailchimp({ ['GET ' + base]: person('unsubscribed') });
  expect((await send('POST', '', { email })).json()).toEqual({ id, existing: true });
  expect(calls.map(call => call.method)).toEqual(['GET']);
  // An outage must not look like a new contact.
  mailchimp({ ['GET ' + base]: new Response('', { status: 500 }) });
  expect((await send('POST', '', { email })).statusCode).toBe(503);
  expect(calls).toHaveLength(1);
  expect((await send('POST', '', { email: 'nope' })).statusCode).toBe(400);
});

it('changes status only from the statuses that allow it', async () => {
  const cases: [string, string, Partial<Call> | null][] = [
    ['unsubscribe', 'subscribed', { method: 'PATCH', path: base, body: { status: 'unsubscribed' } }],
    ['unsubscribe', 'pending', { method: 'PATCH', path: base }],
    ['unsubscribe', 'cleaned', null],
    ['invite', 'unsubscribed', { method: 'PUT', path: base, body: { email_address: email, status_if_new: 'pending', status: 'pending' } }],
    ['invite', 'archived', { method: 'PUT', path: base }],
    ['invite', 'subscribed', null],
    ['invite', 'pending', null],
    ['archive', 'subscribed', { method: 'DELETE', path: base }],
    ['archive', 'archived', null],
    ['delete', 'archived', { method: 'POST', path: base + '/actions/delete-permanent' }],
  ];
  for (const [action, status, expected] of cases) {
    mailchimp({ ['GET ' + base]: person(status), ['DELETE ' + base]: new Response(null, { status: 204 }) });
    const response = await send('POST', `/${id}/${action}`, {});
    expect(response.statusCode, action + ' ' + status).toBe(expected ? 200 : 409);
    if (expected) expect(calls[1]).toMatchObject(expected);
    else expect(calls).toHaveLength(1);
  }
});

it('edits details, tags and notes, and never a status', async () => {
  await send('PATCH', '/' + id, { merge_fields: { FNAME: 'Jane', ADDRESS: { city: 'Arlington' } }, interests: { i1: true }, vip: true });
  await send('POST', `/${id}/tags`, { name: 'Volunteer', active: false });
  await send('POST', `/${id}/notes`, { note: ' Hello ' });
  await send('PATCH', `/${id}/notes/5`, { note: 'Bye' });
  await send('DELETE', `/${id}/notes/5`);
  expect(calls).toEqual([
    { method: 'PATCH', path: base, body: { merge_fields: { FNAME: 'Jane', ADDRESS: { city: 'Arlington' } }, interests: { i1: true }, vip: true } },
    { method: 'POST', path: base + '/tags', body: { tags: [{ name: 'Volunteer', status: 'inactive' }] } },
    { method: 'POST', path: base + '/notes', body: { note: 'Hello' } },
    { method: 'PATCH', path: base + '/notes/5', body: { note: 'Bye' } },
    { method: 'DELETE', path: base + '/notes/5', body: undefined },
  ]);
  mailchimp();
  for (const body of [{ status: 'subscribed' }, { email_address: 'x@example.test' }, {}])
    expect((await send('PATCH', '/' + id, body)).statusCode).toBe(400);
  expect((await send('GET', '/not-a-member')).statusCode).toBe(400);
  expect(calls).toEqual([]);
});

it('checks the permission for each operation', async () => {
  const cases: [Permission, 'GET' | 'POST' | 'PATCH' | 'DELETE', string, object | undefined, boolean][] = [
    ['subscribers.read', 'GET', '/' + id, undefined, true],
    ['subscribers.read', 'POST', '', { email }, false],
    ['subscribers.read', 'PATCH', '/' + id, { vip: true }, false],
    ['subscribers.create', 'POST', '', { email }, true],
    ['subscribers.create', 'POST', `/${id}/unsubscribe`, {}, false],
    ['subscribers.update', 'POST', `/${id}/unsubscribe`, {}, true],
    ['subscribers.update', 'POST', `/${id}/archive`, {}, false],
    ['subscribers.update', 'POST', `/${id}/delete`, {}, false],
    ['subscribers.delete', 'POST', `/${id}/delete`, {}, true],
    ['events.update', 'GET', '', undefined, false],
  ];
  for (const [permission, method, path, body, allowed] of cases) {
    mailchimp({ ['GET ' + base]: person('subscribed') }, permission);
    expect((await send(method, path, body)).statusCode, permission + ' ' + method + ' ' + path).toBe(allowed ? 200 : 403);
    if (!allowed) expect(calls).toEqual([]);
  }
});

it('explains Mailchimp failures without ending the portal session', async () => {
  const answers: [Response | Error, number, RegExp][] = [
    [Response.json({ title: 'Member In Compliance State' }, { status: 400 }), 409, /sign-up form/],
    [Response.json({ title: 'Invalid Resource', errors: [{ field: 'FNAME', message: 'Required' }] }, { status: 400 }), 400, /FNAME: Required/],
    [new Response('', { status: 401 }), 503, /API key/],
    [new Response('', { status: 403 }), 503, /API key/],
    [new Response('', { status: 404 }), 404, /no longer/],
    [new Response('', { status: 429 }), 429, /minute/],
    [new Response('<html>', { status: 502 }), 503, /unavailable/],
    [new Error('timeout'), 503, /Refresh to see/],
  ];
  for (const [answer, code, message] of answers) {
    mailchimp({ ['PATCH ' + base]: answer });
    const response = await send('PATCH', '/' + id, { vip: true });
    expect(response.statusCode).toBe(code);
    expect(response.json().message).toMatch(message);
  }
  mailchimp();
  const missing = await send('GET', '', undefined, { ...env, MAILCHIMP_API_KEY: undefined });
  expect([missing.statusCode, missing.json().message]).toEqual([503, expect.stringContaining('isn’t connected')]);
  expect(calls).toEqual([]);
});

it('opens subscriber pages from a link', () => {
  expect(tabFor('/admin/subscribers')).toBe('subscribers');
  expect(tabFor('/admin/subscribers/' + id)).toBe('subscribers');
  expect(tabFor('/admin/subscribers/' + email)).toBeUndefined();
  expect(redirectAdmin(new URL('/admin/subscribers/' + id, site.url), true)).toBeNull();
});
