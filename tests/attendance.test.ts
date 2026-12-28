import { afterEach, expect, it, vi } from 'vitest';
import { createApi } from '../src/server/api';
import { csvText } from '../src/admin/attendanceExport';
import { fullName, guestSummary, profileOf, registrationNote, type Attendee } from '../src/shared/attendance';
import site from '../src/content/site.json';
import { membership } from './session';

const env = {
  ENVIRONMENT: 'production',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'public',
  LUMA_API_KEY: 'fixture-key',
} as const;
const url = '/api/admin/events/event-1/attendance/luma/sync';
const headers = { origin: site.url, cookie: 'ts_session=example' };
const lumaEvent = { id: 'evt-mock', name: 'Coffee', start_at: '2030-01-01T00:00:00Z' };
const guest = {
  id: 'gst-1', user_name: 'John Doe', user_email: 'john@example.test', approval_status: 'approved',
  event_tickets: [{ checked_in_at: null }, { checked_in_at: '2030-01-01T00:00:00Z', amount: 100 }],
  registration_answers: [
    { question_type: 'company', label: 'Company', value: { company: 'Starbucks', job_title: 'Manager' } },
    { question_type: 'linkedin', label: 'LinkedIn', value: 'https://www.linkedin.com/in/example' },
    { question_type: 'text', label: 'Unrelated private question', value: 'Exclude this' },
  ],
  check_in_qr_code: 'Exclude this too',
};

afterEach(() => vi.unstubAllGlobals());

it('names signups before an event ends and attendees after', () => {
  const counts = { expected: 1200, attended: 1 };
  expect(guestSummary(counts, false)).toBe('1,200 signups');
  expect(guestSummary(counts, true)).toBe('1 attendee');
  expect([guestSummary(undefined, false), guestSummary(undefined, true)]).toEqual(['0 signups', '0 attendees']);
});

it('imports every Luma page and maps check-ins without storing unrelated answers or payment data', async () => {
  const mock = vi.fn()
    .mockResolvedValueOnce(membership())
    .mockResolvedValueOnce(Response.json([{ url: 'https://luma.com/coffee' }]))
    .mockResolvedValueOnce(Response.json({ entity: { type: 'event', event: lumaEvent } }))
    .mockResolvedValueOnce(Response.json({ entries: [guest], has_more: true, next_cursor: 'next' }))
    .mockResolvedValueOnce(Response.json({ entries: [{ ...guest, id: 'gst-2', event_tickets: [] }], has_more: false }))
    .mockResolvedValueOnce(Response.json(null))
    .mockResolvedValueOnce(Response.json(null));
  vi.stubGlobal('fetch', mock);
  // Pages opened before the update still ask for check-ins only. Everyone now gets the full sync.
  const reply = await createApi(env).inject({ method: 'POST', url, headers, payload: { checkInsOnly: true } });
  expect(reply.statusCode).toBe(200);
  expect(new URL(mock.mock.calls[2][0]).searchParams.get('slug')).toBe('https://luma.com/coffee');
  expect(String(mock.mock.calls[4][0])).toContain('pagination_cursor=next');
  expect(mock.mock.calls[4][1].headers['x-luma-api-key']).toBe('fixture-key');
  expect(mock.mock.calls[5][0]).toContain('/rpc/link_luma_event');
  expect(JSON.parse(mock.mock.calls[5][1].body)).toEqual({ p_event: 'event-1', p_link: lumaEvent });
  const req = JSON.parse(mock.mock.calls[6][1].body);
  expect(req).toMatchObject({ p_event: 'event-1', p_luma: 'evt-mock', p_check_ins_only: false });
  expect(req.p_guests).toEqual([
    { id: 'gst-1', status: 'approved', checked_in_at: '2030-01-01T00:00:00Z',
      profile: { company: 'Starbucks', jobTitle: 'Manager', displayName: 'John Doe', firstName: '', lastName: '',
        email: 'john@example.test', socials: 'https://www.linkedin.com/in/example' } },
    { id: 'gst-2', status: 'approved', checked_in_at: null,
      profile: { company: 'Starbucks', jobTitle: 'Manager', displayName: 'John Doe', firstName: '', lastName: '',
        email: 'john@example.test', socials: 'https://www.linkedin.com/in/example' } },
  ]);
});

it('leaves stored attendance alone if Luma fails partway through pagination and protects the roster API', async () => {
  const mock = vi.fn()
    .mockResolvedValueOnce(membership())
    .mockResolvedValueOnce(Response.json([{ url: 'https://luma.com/coffee' }]))
    .mockResolvedValueOnce(Response.json({ entity: { type: 'event', event: lumaEvent } }))
    .mockResolvedValueOnce(Response.json({ entries: [guest], has_more: true, next_cursor: 'next' }))
    .mockResolvedValueOnce(new Response(null, { status: 500 }));
  vi.stubGlobal('fetch', mock);
  const app = createApi(env);
  expect((await app.inject(url.replace('/luma/sync', ''))).statusCode).toBe(401);
  expect((await app.inject({ method: 'POST', url, headers, payload: {} })).statusCode).toBe(502);
  expect(mock).toHaveBeenCalledTimes(5);
});

it('syncs only from the event’s own Luma link and keeps a roster with its first Luma event', async () => {
  const sync = async (...replies: Response[]) => {
    const mock = vi.fn().mockResolvedValueOnce(membership());
    for (const reply of replies) mock.mockResolvedValueOnce(reply);
    vi.stubGlobal('fetch', mock);
    const reply = await createApi(env).inject({ method: 'POST', url, headers, payload: {} });
    expect(mock).toHaveBeenCalledTimes(replies.length + 1);
    return { status: reply.statusCode, message: reply.json().message };
  };
  for (const link of ['', null, 'https://example.com/tickets'])
    expect(await sync(Response.json([{ url: link }])))
      .toEqual({ status: 400, message: 'Add a Luma registration URL to this event first.' });
  const event = () => Response.json([{ url: 'https://lu.ma/coffee' }]);
  expect(await sync(event(), Response.json({ entity: { type: 'calendar' } })))
    .toEqual({ status: 502, message: 'Luma has no event at this event’s registration link.' });
  // Stops before the roster is written.
  expect(await sync(event(), Response.json({ entity: { type: 'event', event: lumaEvent } }),
    Response.json({ entries: [guest], has_more: false }), new Response('{}', { status: 409 })))
    .toMatchObject({ status: 409, message: expect.stringContaining('different Luma event') });
});

it('needs only a first name to add an attendee', async () => {
  const add = async (edits: object) => {
    const mock = vi.fn().mockResolvedValueOnce(membership()).mockResolvedValueOnce(Response.json(null));
    vi.stubGlobal('fetch', mock);
    const reply = await createApi(env).inject({ method: 'POST', url: url.replace('luma/sync', 'attendee'), headers,
      payload: { id: '00000000-0000-4000-8000-000000000001', create: true, edits } });
    return [reply.statusCode, mock.mock.calls.length];
  };
  expect(await add({ firstName: 'Andre' })).toEqual([200, 2]);
  expect(await add({ lastName: 'Dupree', email: 'andre@example.test' })).toEqual([400, 1]);
  expect(await add({ firstName: '  ' })).toEqual([400, 1]);
});

it('names guests from Luma’s full name when it sends no parts, and notes who isn’t a confirmed guest', () => {
  const row: Attendee = { id: 'a', luma_guest_id: 'gst-1', luma_status: 'waitlist', luma_checked_in_at: null, manual_checked_in_at: null,
    manual_added: false, imported: { displayName: ' Mary Ann Smith ', firstName: '', lastName: '', email: 'mary@example.test' }, edits: {} };
  expect(profileOf(row)).toMatchObject({ firstName: 'Mary', lastName: 'Ann Smith' });
  expect(profileOf(row)).not.toHaveProperty('displayName');
  expect(fullName(profileOf({ ...row, edits: { firstName: 'Marie' } }))).toBe('Marie Ann Smith');
  expect(fullName(profileOf({ ...row, imported: { ...row.imported, firstName: 'Mary', lastName: 'Smith' } }))).toBe('Mary Smith');
  expect(fullName(profileOf({ ...row, imported: { email: 'mary@example.test' } }))).toBe('mary@example.test');
  expect(registrationNote(row)).toBe('Waitlisted');
  expect(registrationNote({ ...row, luma_checked_in_at: '2030-01-01T00:00:00Z' })).toBe('');
  expect(registrationNote({ ...row, luma_guest_id: null, luma_status: null, manual_added: true })).toBe('');
});

it('writes CSV names containing quotes, newlines or spreadsheet formulas as literal text', () => {
  expect(csvText([['Full name', 'Company'], ['John "JD"\nDoe', '=1+1']]))
    .toBe('\uFEFF"Full name","Company"\r\n"John ""JD""\nDoe","\'=1+1"');
});
