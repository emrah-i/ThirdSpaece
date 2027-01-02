import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEvent } from '../src/admin/editor';
import site from '../src/content/site.json';
import { createApi } from '../src/server/api';
import type { Env } from '../src/server/env';
import { membership } from './session';
import { as, database } from './database';

const uuid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const owner = { sub: uuid(1) };
const anon = { role: 'anon' } as const;

describe('the database', () => {
  let db: PGlite;
  let event: string;
  const key = 'k'.repeat(40);
  const make = async (who: { sub: string } = owner) => (await as<{ code: string }>(db, who, 'select public.walk_in_code($1,$2) code', [event, 'evt-one']))[0].code;
  const saved = async (who: { sub: string } = owner) => (await as<{ code: string | null }>(db, who, 'select public.saved_walk_in_code($1) code', [event]))[0].code;
  const open = async (mine = key) => { await as(db, owner, 'select public.open_walk_ins($1,$2,$3)', [event, 'evt-one', mine]); return make(); };
  const add = (code: string, id: string, name = 'Jane Doe') => as(db, anon, 'select public.add_walk_in($1,$2,null,$3,$4,$5,$6)', [code, id, 'jane@example.test', name, '', '']);
  const waiting = (mine = key) => as<{ id: string; name: string }>(db, anon, 'select * from public.waiting_walk_ins($1)', [mine]);
  const state = async (id: string) => (await as<{ s: string }>(db, anon, 'select public.walk_in_state($1) s', [id]))[0].s;

  beforeAll(async () => {
    db = await database(async (current, file) => {
      if (!file.endsWith('_archive_events.sql')) return;
      await current.query('insert into auth.users values($1,$2,now())', [owner.sub, 'owner@example.test']);
      await current.query("insert into auth.mfa_factors(user_id,factor_type,status) values($1,'totp','verified')", [owner.sub]);
      await current.query('insert into public.event_admins values($1)', [owner.sub]);
    });
    const [row] = await as<{ saved: { id: string } }>(db, owner, 'select public.save_event_versioned($1, gen_random_uuid()) saved', [{ ...newEvent(), title: 'Meetup' }]);
    event = row.saved.id;
  }, 60000);
  beforeEach(async () => { await db.exec('delete from public.walk_in_doors'); });

  it('carries a request to the Mac once, reports the outcome and erases the details', async () => {
    const code = await open();
    expect(code).toMatch(/^[a-f\d]{20}$/);
    await add(code, uuid(10));
    await add(code, uuid(10), 'Sent Twice');
    expect(await waiting()).toMatchObject([{ id: uuid(10), name: 'Jane Doe' }]);
    expect(await state(uuid(10))).toBe('waiting');
    await as(db, anon, 'select public.finish_walk_in($1,$2,$3)', [key, uuid(10), 'done']);
    expect([await waiting(), await state(uuid(10))]).toEqual([[], 'done']);
    expect((await db.query('select email, name, job_title, company from public.walk_ins')).rows).toEqual([{ email: null, name: null, job_title: null, company: null }]);
  });

  it('gives a guest with the QR code nothing except the form', async () => {
    const code = await open();
    await add(code, uuid(11));
    for (const table of ['walk_ins', 'walk_in_doors', 'event_attendees']) await expect(as(db, anon, 'select * from public.' + table)).rejects.toThrow(/permission denied/);
    await expect(waiting(code)).rejects.toThrow('Another Mac');
    await as(db, anon, 'select public.finish_walk_in($1,$2,$3)', [code, uuid(11), 'done']);
    expect(await state(uuid(11))).toBe('waiting');
    await expect(as(db, anon, 'select public.open_walk_ins($1,$2,$3)', [event, 'evt-one', key])).rejects.toThrow(/permission denied/);
    await expect(as(db, { sub: uuid(2) }, 'select public.open_walk_ins($1,$2,$3)', [event, 'evt-one', key])).rejects.toThrow(/privilege/);
    const [{ door }] = await as<{ door: object }>(db, anon, 'select public.walk_in_door($1) door', [code]);
    expect(Object.keys(door).sort()).toEqual(['luma_event', 'open', 'title']);
  });

  it('makes the QR code before the event without opening the form or taking over from a Mac', async () => {
    expect(await saved()).toBeNull();
    const code = await make();
    expect(await saved()).toBe(code);
    await expect(add(code, uuid(14))).rejects.toThrow('closed');
    await expect(make({ sub: uuid(2) })).rejects.toThrow(/privilege/);
    await expect(saved({ sub: uuid(2) })).rejects.toThrow(/privilege/);
    await expect(waiting('')).rejects.toThrow('Another Mac');
    expect([await open(), await make()]).toEqual([code, code]);
    await add(code, uuid(14));
    expect(await waiting()).toHaveLength(1);
  });

  it('lets a Mac start before the QR code exists, and carries a picked guest without personal details', async () => {
    await as(db, owner, 'select public.open_walk_ins($1,$2,$3)', [event, 'evt-one', key]);
    expect([await saved(), await waiting()]).toEqual([null, []]);
    const code = await make();
    await as(db, anon, 'select public.add_walk_in($1,$2,$3,null,null,null,null)', [code, uuid(15), 'gst-1']);
    expect(await waiting()).toEqual([{ id: uuid(15), guest: 'gst-1', email: null, name: null, job_title: null, company: null }]);
    await expect(as(db, anon, 'select public.add_walk_in($1,$2,null,null,null,null,null)', [code, uuid(16)])).rejects.toThrow('Nobody');
  });

  it('closes with the app, keeps the same code and follows the latest Mac', async () => {
    const code = await open();
    await as(db, anon, 'select public.close_walk_ins($1)', [key]);
    await expect(add(code, uuid(12))).rejects.toThrow('closed');
    expect(await open('z'.repeat(40))).toBe(code);
    await add(code, uuid(12));
    await expect(waiting()).rejects.toThrow('Another Mac');
    expect(await waiting('z'.repeat(40))).toHaveLength(1);
    await db.exec("update public.walk_in_doors set seen_at = now() - interval '2 minutes'");
    await expect(add(code, uuid(13))).rejects.toThrow('closed');
    // Checking for requests is what keeps the form open.
    await waiting('z'.repeat(40));
    await add(code, uuid(13));
  });
});

describe('the website', () => {
  const env = { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public', TURNSTILE_SECRET_KEY: 'test-only', LUMA_API_KEY: 'test-only',
    DOOR_LIMITER: { limit: vi.fn() } } as unknown as Env;
  const code = 'a'.repeat(20);
  const body = { token: 'valid', code, id: uuid(20), name: ' Jane  Doe ', email: 'Jane@Example.test', jobTitle: 'Designer', company: 'Studio' };
  let answers: Record<string, () => Response>;
  let calls: { url: string; body?: any }[];
  const post = (path: string, payload: object, config = env) => createApi(config).inject({ url: '/api/check-in' + path, method: 'POST',
    headers: { Origin: site.url, 'Content-Type': 'application/json' }, payload: JSON.stringify(payload) });
  const send = (change: object = {}, config = env) => post('', { ...body, ...change }, config);
  const called = (part: string) => calls.filter(call => call.url.includes(part));

  beforeEach(() => {
    site.turnstileSiteKey = 'test';
    vi.mocked(env.DOOR_LIMITER!.limit).mockResolvedValue({ success: true });
    calls = [];
    answers = {
      siteverify: () => Response.json({ success: true, hostname: 'thirdspaece.com', action: 'check-in' }),
      walk_in_door: () => Response.json({ title: 'Meetup', luma_event: 'evt-one', open: true }),
      'guests/get': () => new Response('{}', { status: 404 }),
      'events/get?': () => Response.json({ registration_questions: [
        { id: 'q1', label: 'Where do you work?', question_type: 'company', collect_job_title: true }, { id: 'q2', label: 'Job Title', question_type: 'text' },
        { id: 'q3', label: 'Dietary needs', question_type: 'text' }], display_price: null }),
      'guests/add': () => Response.json({ skipped: [] }),
      add_walk_in: () => new Response(null, { status: 204 }),
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init: RequestInit = {}) => {
      calls.push({ url: String(url), body: init.body && JSON.parse(String(init.body)) });
      return Object.entries(answers).find(([part]) => String(url).includes(part))![1]();
    }));
  });
  afterEach(() => { site.turnstileSiteKey = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('registers a new guest on Luma with their answers, then tells the Mac', async () => {
    expect((await send()).statusCode).toBe(202);
    expect(called('guests/add')[0].body).toEqual({ event_id: 'evt-one', approval_status: 'approved', guests: [{ email: 'jane@example.test', name: 'Jane Doe',
      registration_answers: [{ question_id: 'q1', value: { company: 'Studio', job_title: 'Designer' } }, { question_id: 'q2', value: 'Designer' }] }] });
    expect(called('add_walk_in')[0].body).toEqual({ p_code: code, p_id: body.id, p_guest: null, p_email: 'jane@example.test', p_name: 'Jane Doe', p_job_title: 'Designer', p_company: 'Studio' });
  });
  it('doesn’t register someone who already has a ticket again', async () => {
    answers['guests/get'] = () => Response.json({ approval_status: 'approved' });
    expect((await send()).statusCode).toBe(202);
    expect([called('guests/add').length, called('add_walk_in').length]).toEqual([0, 1]);
  });
  it.each([
    ['a waitlisted guest', 'guests/get', () => Response.json({ approval_status: 'waitlist' }), /approved/],
    ['a paid event', 'events/get?', () => Response.json({ display_price: { amount: 1500, is_flexible: false } }), /paid ticket/],
    ['an address Luma refuses', 'guests/add', () => Response.json({ skipped: [{ email: 'jane@example.test' }] }), /couldn’t register/],
    ['a closed door', 'walk_in_door', () => Response.json({ title: 'Meetup', luma_event: 'evt-one', open: false }), /isn’t open/],
    ['a door that closes meanwhile', 'add_walk_in', () => new Response('{}', { status: 409 }), /isn’t open/],
  ])('sends %s to the team', async (_, part, answer, message) => {
    answers[part] = answer;
    const response = await send();
    expect([response.statusCode, response.json().message]).toEqual([409, expect.stringMatching(message)]);
    if (part !== 'add_walk_in') expect(called('add_walk_in')).toEqual([]);
  });
  describe('search', () => {
    const entry = (id: string, user_name: string, user_email: string, approval_status = 'approved') => ({ id, user_name, user_email, approval_status, event_tickets: [] });
    let list = 0;
    const search = async (query: string) => (await post('/search', { token: 'valid', code, query })).json();
    const names = async (query: string) => (await search(query)).matches.map((match: { name: string }) => match.name);
    beforeEach(() => {
      // Each test reads its own list, past the copy kept for the last one.
      const event = 'evt-list' + ++list;
      answers.walk_in_door = () => Response.json({ title: 'Meetup', luma_event: event, open: true });
      answers['guests/list'] = () => Response.json({ has_more: false, entries: [entry('gst-1', 'José  Ángel Núñez', 'jose@example.test'), entry('gst-2', 'Josephine O’Neil', 'jo@example.test'),
        entry('gst-3', 'Cher', 'cher@example.test'), entry('gst-4', 'Joseph Waiting', 'wait@example.test', 'waitlist'), entry('gst-5', '', 'noname@example.test')] });
    });

    it('finds approved guests by first name, last name or email, and shows little about them', async () => {
      expect(await names('jos')).toEqual(['José N.', 'Josephine O.']);
      expect(await names('nunez')).toEqual(['José N.']);
      expect(await names('neil JO')).toEqual(['Josephine O.']);
      expect(await names(' JO@Example.test ')).toEqual(['Josephine O.']);
      expect(await names('noname@example.test')).toEqual(['Guest']);
      // Part of an address, or a domain, never lists people.
      for (const query of ['@example.test', 'jo@', 'example.test', 'waiting', '--']) expect(await names(query), query).toEqual([]);
      expect(called('guests/list')).toHaveLength(1);
      expect(JSON.stringify(await search('jos'))).not.toMatch(/example\.test|gst-|Núñez|Neil/);
    });
    it('sends the picked guest to the Mac, and each result works once and only for its event', async () => {
      const { matches: [match] } = await search('cher');
      for (let again = 0; again < 2; again++) expect((await post('/pick', { code, ref: match.ref })).statusCode).toBe(202);
      // The database ignores the same ID the second time.
      expect(called('add_walk_in').map(call => [call.body.p_id, call.body.p_guest, call.body.p_email])).toEqual([[match.id, 'gst-3', null], [match.id, 'gst-3', null]]);
      const changed = match.ref.slice(0, -4) + (match.ref.endsWith('AAAA') ? 'BBBB' : 'AAAA');
      for (const bad of [{ code: 'b'.repeat(20), ref: match.ref }, { code, ref: changed }]) expect((await post('/pick', bad)).statusCode).toBe(409);
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60000 });
      expect((await post('/pick', { code, ref: match.ref })).statusCode).toBe(409);
      vi.useRealTimers();
      expect(called('add_walk_in')).toHaveLength(2);
    });
    it('stays shut while the Mac is off', async () => {
      answers.walk_in_door = () => Response.json({ title: 'Meetup', luma_event: 'evt-shut', open: false });
      expect((await post('/search', { token: 'valid', code, query: 'cher' })).statusCode).toBe(409);
      expect(called('guests/list')).toEqual([]);
    });
  });
  it('creates the QR code only on the live website', async () => {
    answers.admin_session = () => membership();
    const create = (config: Env, host: string, origin: string) => createApi(config).inject({ url: '/api/admin/events/a/attendance/walk-in-code', method: 'POST',
      headers: { host, origin, cookie: 'ts_session=example' }, payload: {} });
    const local = await create({ ...env, ENVIRONMENT: 'staging' }, '127.0.0.1:4600', 'http://127.0.0.1:4600');
    expect([local.statusCode, local.json().message]).toEqual([403, 'Create this QR code in the portal on thirdspaece.com.']);
    expect(called('rpc/walk_in_code')).toEqual([]);
  });
  it('needs verification, a limit and the Luma key, and never repeats details in an error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await send({}, { ...env, LUMA_API_KEY: undefined })).statusCode).toBe(503);
    vi.mocked(env.DOOR_LIMITER!.limit).mockResolvedValueOnce({ success: false });
    expect((await send()).statusCode).toBe(429);
    expect((await send({ website: 'spam' })).statusCode).toBe(202);
    expect(calls).toEqual([]);
    answers.siteverify = () => Response.json({ success: true, hostname: 'thirdspaece.com', action: 'subscribe' });
    expect((await send()).statusCode).toBe(403);
    answers.siteverify = () => Response.json({ success: true, hostname: 'thirdspaece.com', action: 'check-in' });
    answers['guests/add'] = () => new Response('{}', { status: 500 });
    expect((await send()).statusCode).toBe(503);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/jane/i);
    expect(called('add_walk_in')).toEqual([]);
  });
});
