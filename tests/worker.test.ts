import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import app from '../src/server';
import { issueToken, readToken } from '../src/server/confirm';
import { joinSegment } from '../src/server/resend';
import type { Env } from '../src/server/env';
import site from '../src/content/site.json';

const key = btoa('a'.repeat(32));
const email = 'test+event@example.com';
const env = {
  ENVIRONMENT: 'production', RATE_LIMITER: { limit: vi.fn() },
  TURNSTILE_SECRET_KEY: 'test-only', RESEND_API_KEY: 'test-only', RESEND_SEGMENT_ID: 'events-id', CONFIRMATION_KEY: key,
  LEAD_EMAIL: 'team@example.com', EMAIL_FROM: 'sender@example.com',
} as unknown as Env;
const fetchMock = vi.fn();
const send = (path: string, input: unknown, config = env, headers = {}) => app.request(site.url + '/api/' + path, {
  method: 'POST',
  headers: { Origin: site.url, 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ token: 'valid', ...input as object }),
}, config);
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
  expect((await send('subscribe',{email})).status).toBe(202);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [path, request] = fetchMock.mock.calls[1];
  expect(path).toBe('https://api.resend.com/emails');
  const body = JSON.parse(request.body);
  const confirmation = body.text.split('/confirm#')[1].split('\n')[0];
  expect(body.html).toContain(site.url + '/confirm#' + confirmation);
  expect(body.html).not.toContain(email);
  verify('confirm');
  fetchMock.mockResolvedValueOnce(new Response(null, {status:404})).mockResolvedValueOnce(Response.json({id:'person'}));
  const result = await send('subscribe/confirm', {confirmation});
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({accepted:true, unsubscribed:false});
  expect(JSON.parse(fetchMock.mock.calls[4][1].body)).toEqual({email, segments:[{id:'events-id'}]});
});

it('respects unsubscribes and duplicate signups without rewriting subscription preferences', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({id:'person', unsubscribed:true}));
  expect(await joinSegment(env,email)).toBe('unsubscribed');
  expect(fetchMock).toHaveBeenCalledOnce();
  fetchMock.mockResolvedValueOnce(Response.json({id:'person', unsubscribed:false}))
    .mockResolvedValueOnce(Response.json({data:[{id:'events-id'}]}));
  expect(await joinSegment(env,email)).toBe('joined');
  expect(fetchMock.mock.calls.every(([,init]) => init.method === 'GET')).toBe(true);
  fetchMock.mockResolvedValueOnce(Response.json({id:'person', unsubscribed:false}))
    .mockResolvedValueOnce(Response.json({data:[]})).mockResolvedValueOnce(Response.json({id:'person'}));
  expect(await joinSegment(env,email)).toBe('joined');
  expect(fetchMock.mock.calls.at(-1)?.[0]).toMatch(/person\/segments\/events-id$/);
});

it('rejects an expired confirmation without calling Resend', async () => {
  vi.useFakeTimers();
  const confirmation = await issueToken(email,key);
  vi.advanceTimersByTime(86400001);
  verify('confirm');
  expect((await send('subscribe/confirm',{confirmation})).status).toBe(410);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('sends the team and the visitor separate messages and reuses the same key after a timeout', async () => {
  const log = vi.spyOn(console,'error').mockImplementation(() => {});
  verify('inquiries');
  fetchMock.mockRejectedValueOnce(new Error(email));
  expect((await send('inquiries',message)).status).toBe(503);
  expect(JSON.stringify(log.mock.calls)).not.toContain(email);
  verify('inquiries');
  fetchMock.mockResolvedValueOnce(Response.json({data:[{id:'a'},{id:'b'}]}));
  expect((await send('inquiries',message)).status).toBe(202);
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
  expect(receipt.text).not.toContain(message.message);
});
it('rejects failed provider responses without claiming success', async () => {
  vi.spyOn(console,'error').mockImplementation(() => {});
  verify('subscribe');
  fetchMock.mockResolvedValueOnce(new Response(null,{status:429}));
  expect((await send('subscribe',{email})).status).toBe(503);
  verify('inquiries');
  fetchMock.mockResolvedValueOnce(Response.json({data:[{id:'a'}]}));
  expect((await send('inquiries',message)).status).toBe(503);
});
it('rejects cross-origin, oversized, missing configuration, malformed and bot submissions', async () => {
  expect((await send('subscribe',{email},env,{Origin:'https://example.org'})).status).toBe(403);
  expect((await send('subscribe',{email},env,{'Content-Type':'text/plain'})).status).toBe(415);
  expect((await send('subscribe',{email:'a'.repeat(17000)})).status).toBe(413);
  expect((await send('subscribe',{email},{...env, RESEND_API_KEY:undefined})).status).toBe(503);
  expect((await send('subscribe',{email,token:''})).status).toBe(403);
  expect((await send('subscribe',{email,website:'spam'})).status).toBe(202);
  expect(fetchMock).not.toHaveBeenCalled();
  verify('inquiries');
  expect((await send('subscribe',{email})).status).toBe(403);
  verify('subscribe');
  expect((await send('subscribe',{email:'invalid'})).status).toBe(400);
  verify('inquiries');
  expect((await send('inquiries',{...message,topic:'invalid'})).status).toBe(400);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
it('rate limits requests before any external call', async () => {
  vi.mocked(env.RATE_LIMITER!.limit).mockResolvedValueOnce({success:false});
  const result = await send('subscribe',{email});
  expect(result.status).toBe(429);
  expect(result.headers.get('Retry-After')).toBe('60');
  expect(fetchMock).not.toHaveBeenCalled();
});
it('redirects www to the canonical site and serves a real empty state before launch', async () => {
  const response = await app.request('https://www.thirdspaece.com/events?q=1', {}, env);
  expect(response.status).toBe(308);
  expect(response.headers.get('Location')).toBe(site.url+'/events?q=1');
  const empty = await app.request(site.url+'/api/events',{},env);
  expect(await empty.json()).toEqual({events:[]});
  const archive = await app.request(site.url+'/api/events?include=past',{},env);
  expect(await archive.json()).toEqual({events:[], pastEvents:[]});
  expect(fetchMock).not.toHaveBeenCalled();
});

it('rejects Turnstile responses from a different host and fails closed without credentials', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({success:true, hostname:'invalid.example', action:'subscribe'}));
  expect((await send('subscribe',{email})).status).toBe(403);
  expect((await send('subscribe',{email},{...env, TURNSTILE_SECRET_KEY:undefined})).status).toBe(503);
  expect(fetchMock).toHaveBeenCalledOnce();
});
