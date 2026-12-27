import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApi } from '../src/server/api';
import { issueToken, readToken } from '../src/server/confirm';
import { joinAudience } from '../src/server/mailchimp';
import type { Env } from '../src/server/env';
import site from '../src/content/site.json';

const key = btoa('a'.repeat(32));
const email = 'test+event@example.com';
const env = {
  ENVIRONMENT: 'production', SUPABASE_URL: 'https://test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public', RATE_LIMITER: { limit: vi.fn() },
  TURNSTILE_SECRET_KEY: 'test-only', RESEND_API_KEY: 'test-only', MAILCHIMP_API_KEY: 'testonly-us12', MAILCHIMP_AUDIENCE_ID: 'events-id', CONFIRMATION_KEY: key,
  LEAD_EMAIL: 'team@example.com', EMAIL_FROM: 'sender@example.com',
} as unknown as Env;
const fetchMock = vi.fn();
const send = (path: string, input: unknown, config = env, headers = {}) => createApi(config).inject({
  url: '/api/' + path,
  method: 'POST',
  headers: { Origin: site.url, 'Content-Type': 'application/json', ...headers },
  payload: JSON.stringify({ token: 'valid', ...input as object }),
});
const verify = (action: string) => fetchMock.mockResolvedValueOnce(Response.json({ success: true, hostname: 'thirdspaece.com', action }));
const message = { name: 'Taylor', email, organization: 'Example', topic: 'host', message: 'Can I host?', key: crypto.randomUUID() };

beforeEach(() => {
  site.turnstileSiteKey = 'test';
  vi.mocked(env.RATE_LIMITER!.limit).mockResolvedValue({success: true});
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  site.turnstileSiteKey = '';
  fetchMock.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('uses authenticated encryption with a fresh IV, rejects tampering and expires at 24 hours', async () => {
  vi.useFakeTimers();
  const token = await issueToken(email, key);
  expect(token).not.toContain(email);
  expect(await issueToken(email, key)).not.toEqual(token);
  expect(await readToken(token, key)).toBe(email);
  expect(await readToken(token.slice(0, 32) + 'bad' + token.slice(35), key)).toBe('');
  expect(await readToken(token, btoa('b'.repeat(32)))).toBe('');
  vi.advanceTimersByTime(86400000);
  expect(await readToken(token, key)).toBe('');
});

it('only sends a confirmation before explicit opt-in and only creates the contact after it', async () => {
  verify('subscribe');
  fetchMock.mockResolvedValueOnce(Response.json({id:'mail'}));
  expect((await send('subscribe',{email})).statusCode).toBe(202);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [path, request] = fetchMock.mock.calls[1];
  expect(path).toBe('https://api.resend.com/emails');
  const body = JSON.parse(request.body);
  const confirmation = body.text.split('/confirm#')[1].split('\n')[0];
  expect(body.html).toContain(site.url + '/confirm#' + confirmation);
  expect(body.html).not.toContain(email);
  verify('confirm');
  fetchMock.mockResolvedValueOnce(Response.json({status:'subscribed', tags:[]}))
    .mockResolvedValueOnce(new Response(null, {status:204}));
  const result = await send('subscribe/confirm', {confirmation});
  expect(result.statusCode).toBe(200);
  expect(result.json()).toEqual({accepted:true, unsubscribed:false});
  const url = 'https://us12.api.mailchimp.com/3.0/lists/events-id/members/9e026f86fe725663efd553a7e76111c5';
  const [member, put] = fetchMock.mock.calls[3];
  expect(member).toBe(url);
  expect(put.method).toBe('PUT');
  expect(put.headers.Authorization).toBe('Bearer testonly-us12');
  expect(JSON.parse(put.body)).toEqual({email_address:email, status_if_new:'subscribed'});
  const [tags, post] = fetchMock.mock.calls[4];
  expect(tags).toBe(url + '/tags');
  expect(post.method).toBe('POST');
  expect(JSON.parse(post.body)).toEqual({tags:[{name:'Third Spæce Events',status:'active'}]});
});

it('preserves unsubscribes and does not reapply an existing tag', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({status:'unsubscribed'}));
  expect(await joinAudience(env,email)).toBe('unsubscribed');
  fetchMock.mockResolvedValueOnce(Response.json({status:'subscribed',tags:[{name:'Third Spæce Events'}]}));
  expect(await joinAudience(env,email)).toBe('joined');
  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const [,init] of fetchMock.mock.calls) expect(JSON.parse(init.body)).not.toHaveProperty('status');
});

it('confirms people who were invited from the portal or archived', async () => {
  for (const status of ['pending', 'archived']) {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(Response.json({status, tags:[]}))
      .mockResolvedValueOnce(Response.json({status:'subscribed', tags:[{name:'Third Spæce Events'}]}));
    expect(await joinAudience(env,email)).toBe('joined');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, patch] = fetchMock.mock.calls[1];
    expect([patch.method, JSON.parse(patch.body)]).toEqual(['PATCH', {status:'subscribed'}]);
  }
});

it('does not report success for blocked contacts or Mailchimp failures', async () => {
  vi.spyOn(console,'error').mockImplementation(() => {});
  const confirmation = await issueToken(email,key);
  for (const response of [Response.json({status:'cleaned'}), Response.json({status:'transactional'}),
    new Response(null,{status:401})]) {
    verify('confirm');
    fetchMock.mockResolvedValueOnce(response);
    expect((await send('subscribe/confirm',{confirmation})).statusCode).toBe(503);
  }
  verify('confirm');
  fetchMock.mockResolvedValueOnce(Response.json({status:'subscribed', tags:[]}))
    .mockResolvedValueOnce(new Response(null,{status:429}));
  expect((await send('subscribe/confirm',{confirmation})).statusCode).toBe(503);
  expect(fetchMock).toHaveBeenCalledTimes(9);
});

it('rejects an expired confirmation without calling Resend', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const confirmation = await issueToken(email,key);
  vi.advanceTimersByTime(86400001);
  verify('confirm');
  expect((await send('subscribe/confirm',{confirmation})).statusCode).toBe(410);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('sends the team and the visitor separate messages and reuses the same key after a timeout', async () => {
  const log = vi.spyOn(console,'error').mockImplementation(() => {});
  verify('inquiries');
  fetchMock.mockRejectedValueOnce(new Error(email));
  expect((await send('inquiries',message)).statusCode).toBe(503);
  expect(JSON.stringify(log.mock.calls)).not.toContain(email);
  verify('inquiries');
  fetchMock.mockResolvedValueOnce(Response.json({data:[{id:'a'},{id:'b'}]}));
  expect((await send('inquiries',message)).statusCode).toBe(202);
  const [,first] = fetchMock.mock.calls[1];
  const [endpoint,retry] = fetchMock.mock.calls[3];
  expect(endpoint).toBe('https://api.resend.com/emails/batch');
  expect(first.headers['Idempotency-Key']).toBe('third-spaece/inquiry/' + message.key);
  expect(retry.headers).toEqual(first.headers);
  expect(retry.body).toBe(first.body);
  const [team,receipt] = JSON.parse(first.body);
  expect(team.to).toEqual([env.LEAD_EMAIL]);
  expect(team.reply_to).toBe(email);
  expect(team.text).toContain(message.message);
  expect(receipt.to).toEqual([email]);
  expect(receipt.text).toContain('offer to host an event');
  expect(receipt.text).not.toContain(message.message);
});
it('rejects failed provider responses without claiming success', async () => {
  vi.spyOn(console,'error').mockImplementation(() => {});
  verify('subscribe');
  fetchMock.mockResolvedValueOnce(new Response(null,{status:429}));
  expect((await send('subscribe',{email})).statusCode).toBe(503);
  verify('inquiries');
  fetchMock.mockResolvedValueOnce(Response.json({data:[{id:'a'}]}));
  expect((await send('inquiries',message)).statusCode).toBe(503);
});
it('rejects cross-origin, oversized, missing configuration, malformed and bot submissions', async () => {
  expect((await send('subscribe',{email},env,{Origin:'https://example.org'})).statusCode).toBe(403);
  expect((await send('subscribe',{email},env,{'Content-Type':'text/plain'})).statusCode).toBe(415);
  expect((await send('subscribe',{email:'a'.repeat(17000)})).statusCode).toBe(413);
  expect((await send('subscribe',{email},{...env, RESEND_API_KEY:undefined})).statusCode).toBe(503);
  expect((await send('subscribe',{email},{...env, MAILCHIMP_API_KEY:undefined})).statusCode).toBe(503);
  expect((await send('subscribe',{email,token:''})).statusCode).toBe(403);
  expect((await send('subscribe',{email,website:'spam'})).statusCode).toBe(202);
  expect(fetchMock).not.toHaveBeenCalled();
  verify('inquiries');
  expect((await send('subscribe',{email})).statusCode).toBe(403);
  verify('subscribe');
  expect((await send('subscribe',{email:'invalid'})).statusCode).toBe(400);
  verify('inquiries');
  expect((await send('inquiries',{...message,topic:'invalid'})).statusCode).toBe(400);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
it('rate limits requests before any external call', async () => {
  vi.mocked(env.RATE_LIMITER!.limit).mockResolvedValueOnce({success:false});
  const result = await send('subscribe',{email});
  expect(result.statusCode).toBe(429);
  expect(result.headers['retry-after']).toBe('60');
  expect(fetchMock).not.toHaveBeenCalled();
});
it('loads Supabase pages in order and moves finished events into newest-first history', async () => {
  const app = createApi(env);
  const row = (id: string, end: string) => ({ id, start: '2020-01-01', end });
  fetchMock.mockResolvedValueOnce(Response.json([row('old', '2021-01-01'), row('recent', '2022-01-01')], {
    headers: { 'content-range': '0-1/3' },
  })).mockResolvedValueOnce(Response.json([row('next', '2099-01-01')]));
  const result = await app.inject('/api/events?include=past');
  expect(result.json()).toMatchObject({ events: [{ id: 'next' }], pastEvents: [{ id: 'recent' }, { id: 'old' }] });
  expect(fetchMock.mock.calls[0][0].searchParams.get('order')).toBe('start.asc,id.asc');
  expect(fetchMock.mock.calls[1][0].searchParams.get('offset')).toBe('2');
});

it('distinguishes empty listings from a Supabase outage', async () => {
  const app = createApi(env);
  fetchMock.mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(new Response(null, { status: 500 }));
  expect((await app.inject('/api/events')).json()).toEqual({ events: [] });
  const failed = await app.inject('/api/events?include=past');
  expect(failed.statusCode).toBe(503);
  expect(failed.json()).toEqual({ events: [], pastEvents: [], unavailable: true });
});

it('rejects Turnstile responses from a different host and fails closed without credentials', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({success:true, hostname:'invalid.example', action:'subscribe'}));
  expect((await send('subscribe',{email})).statusCode).toBe(403);
  expect((await send('subscribe',{email},{...env, TURNSTILE_SECRET_KEY:undefined})).statusCode).toBe(503);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('counts past events for one exact name in any role', async () => {
  const events = [{ id: 'a', slug: 'coffee-a1b2c3', title: 'Coffee', start: '2026-01-01T15:00:00Z', end: '2026-01-01T17:00:00Z', timeZone: 'America/New_York', allDay: false, days: null }];
  const ask = (query: string) => createApi(env).inject('/api/people/events' + query);
  const people = (total: string) => fetchMock.mockResolvedValueOnce(Response.json(events, { status: 206, headers: { 'Content-Range': total } }));
  // Quotes, backslashes, commas and parentheses must stay inside the quoted filter value.
  const name = 'Mo "The \\ Cook" (Jr.), Café & Co';
  people('0-0/12');
  const response = await ask('?name=' + encodeURIComponent(name));
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ count: 12, events });
  const [url, request] = fetchMock.mock.calls[0];
  expect(request.headers).toEqual({ apikey: 'public', Prefer: 'count=exact' });
  const query = new URL(url).searchParams;
  expect(query.get('limit')).toBe('3');
  expect(query.get('order')).toBe('end.desc,id.asc');
  expect(Date.parse(query.get('end')!.replace(/^lte\./, ''))).toBeLessThanOrEqual(Date.now());
  // Read the filter the way PostgREST does: a quoted value ends at the next unescaped quote.
  const values = [...query.get('or')!.matchAll(/(\w+)\.cs\."((?:\\.|[^"\\])*)"/g)];
  expect('(' + values.map(match => match[0]).join(',') + ')').toBe(query.get('or'));
  expect(values.map(match => match[1])).toEqual(['hosts', 'vendors', 'collaborators', 'speakers', 'venue']);
  // A venue is one object, and everyone else is in a list.
  for (const [, column, value] of values)
    expect(JSON.parse(value.replace(/\\(.)/g, '$1'))).toEqual(column === 'venue' ? { name } : [{ name }]);

  fetchMock.mockResolvedValueOnce(Response.json([], { headers: { 'Content-Range': '*/0' } }));
  expect((await ask('?name=New')).json()).toEqual({ count: 0, events: [] });

  fetchMock.mockClear();
  for (const bad of ['', '?name=', '?name=%20', '?name=a&name=b', '?name=' + 'a'.repeat(181)]) expect((await ask(bad)).statusCode).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();

  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
  expect((await ask('?name=New')).statusCode).toBe(503);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  expect((await ask('?name=New')).statusCode).toBe(503);
});
