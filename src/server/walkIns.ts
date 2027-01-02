import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import site from '../content/site.json';
import { isLumaUrl } from '../shared/events';
import { emailAddress, type WalkIn, type WalkInMatch, type WalkInState } from '../shared/forms';
import { needs } from './access';
import { eventId, fetchLumaGuests, findLumaEvent, lumaError, type RequestStore } from './attendance';
import type { Env } from './env';

async function rpc<T>(env: Env, name: string, body: object): Promise<T> {
  const response = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new RpcError(response.status);
  return (response.status === 204 ? null : await response.json()) as T;
}
class RpcError extends Error { constructor(readonly status: number) { super('Check-in request failed'); } }

type Door = { title: string; luma_event: string; open: boolean };
export const walkInDoor = (env: Env, code: string) => rpc<Door | null>(env, 'walk_in_door', { p_code: code });
export const walkInState = (env: Env, id: string) => rpc<WalkInState | null>(env, 'walk_in_state', { p_id: id });

const question = z.object({ id: z.string(), label: z.string(), question_type: z.string(), collect_job_title: z.boolean().nullish() });
const details = z.object({
  registration_questions: z.array(z.unknown()).nullish(),
  display_price: z.object({ amount: z.number(), is_flexible: z.boolean() }).nullish(),
});
const askTeam = ' Please see our team at the door.';
const closed = 'Check-in isn’t open right now.' + askTeam;

/** Answers the event's own questions about work, when it asks them. Labels match `importedGuest`, which reads them back. */
function answers(questions: unknown[], { company, jobTitle }: WalkIn) {
  return questions.flatMap((item): { question_id: string; value: unknown }[] => {
    const { id, label, question_type: type, collect_job_title: both } = question.safeParse(item).data ?? {};
    if (!id) return [];
    const name = label!.trim().toLowerCase();
    if (type === 'company') return company || jobTitle ? [{ question_id: id, value: { company: company || null, job_title: both && jobTitle || null } }] : [];
    const value = type !== 'text' ? '' : /^(company|company name|organization|organisation|employer)$/.test(name) ? company
      : /^(job title|role|position|title)$/.test(name) ? jobTitle : '';
    return value ? [{ question_id: id, value }] : [];
  });
}

/** Adds the guest to Luma if they aren't on the list, then tells the app at the door. Returns why not, when it can't. */
export async function registerWalkIn(env: Env, code: string, id: string, walkIn: WalkIn): Promise<string | undefined> {
  const door = await walkInDoor(env, code);
  if (!door?.open) return closed;
  const luma = (path: string, body?: object) => fetch('https://public-api.luma.com/v1/events/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(7000),
    headers: { 'x-luma-api-key': env.LUMA_API_KEY!, ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const event = door.luma_event;
  const known = await luma('guests/get?' + new URLSearchParams({ event_id: event, id: walkIn.email }));
  if (!known.ok && ![400, 404].includes(known.status)) throw new Error('Luma guest lookup failed');
  const status = known.ok ? z.object({ approval_status: z.string() }).parse(await known.json()).approval_status : '';
  // A host's decision on Luma stands. The form can't be used to skip a waitlist.
  if (['pending_approval', 'waitlist', 'declined'].includes(status)) return 'Your registration isn’t approved yet.' + askTeam;
  if (status !== 'approved') {
    const response = await luma('get?' + new URLSearchParams({ event_id: event }));
    if (!response.ok) throw new Error('Luma event lookup failed');
    const { registration_questions: questions, display_price: price } = details.parse(await response.json());
    // Guests added this way never pay, so a paid event isn't given away.
    if (price && price.amount > 0 && !price.is_flexible) return 'This event needs a paid ticket.' + askTeam;
    const added = await luma('guests/add', { event_id: event, approval_status: 'approved',
      guests: [{ email: walkIn.email, name: walkIn.name, registration_answers: answers(questions ?? [], walkIn) }] });
    if (!added.ok) throw new Error('Luma registration failed');
    const { skipped } = z.object({ skipped: z.array(z.unknown()) }).parse(await added.json());
    if (skipped.length) return 'We couldn’t register this email address.' + askTeam;
  }
  return request(env, code, id, { p_email: walkIn.email, p_name: walkIn.name, p_job_title: walkIn.jobTitle, p_company: walkIn.company });
}

/** Leaves a request for the app at the door. */
async function request(env: Env, code: string, id: string, details: object): Promise<string | undefined> {
  try {
    await rpc(env, 'add_walk_in', { p_code: code, p_id: id, p_guest: null, p_email: null, p_name: null, p_job_title: null, p_company: null, ...details });
  } catch (error) {
    if (error instanceof RpcError && [409, 429].includes(error.status)) return closed;
    throw error;
  }
}

type Guest = Awaited<ReturnType<typeof fetchLumaGuests>>[number];
/** Everyone at the door searches the same list, so it is kept for a moment instead of reading all of it every time. */
const lists = new Map<string, { at: number; guests: Promise<Guest[]> }>();
function guestList(env: Env, event: string) {
  const known = lists.get(event);
  if (known && Date.now() - known.at < 20000) return known.guests;
  const guests = fetchLumaGuests(env.LUMA_API_KEY!, event).then(all => all.filter(guest => guest.status === 'approved'));
  lists.set(event, { at: Date.now(), guests });
  guests.catch(() => lists.delete(event));
  return guests;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const nameOf = ({ profile }: Guest) => [profile.firstName, profile.lastName].filter(Boolean).join(' ') || profile.displayName;
/** Anyone at the door can search, so a result shows just enough to recognize yourself. */
function shortName(guest: Guest) {
  const [first, ...rest] = nameOf(guest).split(/\s+/).filter(Boolean);
  return first ? first + (rest.length ? ' ' + [...rest.at(-1)!][0].toUpperCase() + '.' : '') : 'Guest';
}

const sealKey = async (env: Env) => crypto.subtle.importKey('raw',
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode('third-spaece/walk-in/v1/' + env.LUMA_API_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']);
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const sealed = z.object({ guest: z.string(), code: z.string(), id: z.uuid(), expires: z.number() });

/** Finds approved guests by any part of their name, or by their whole email address. */
export async function findWalkIns(env: Env, code: string, query: string): Promise<{ matches: WalkInMatch[]; more: boolean } | { refusal: string }> {
  const door = await walkInDoor(env, code);
  if (!door?.open) return { refusal: closed };
  const guests = await guestList(env, door.luma_event);
  const email = query.includes('@') ? emailAddress(query) : '';
  const wanted = words(query);
  const found = query.includes('@') ? guests.filter(guest => email && guest.profile.email.toLowerCase() === email)
    : wanted.length ? guests.filter(guest => { const name = words(nameOf(guest)); return wanted.every(word => name.some(part => part.startsWith(word))); }) : [];
  const key = await sealKey(env);
  const matches = await Promise.all(found.slice(0, 6).map(async guest => {
    const id = crypto.randomUUID();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify({ guest: guest.id, code, id, expires: Date.now() + 10 * 60000 }));
    const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
    return { id, ref: base64(new Uint8Array([...iv, ...box])), name: shortName(guest) };
  }));
  return { matches, more: found.length > matches.length };
}

/** Checks in the person picked from a search, or prints their name tag again. */
export async function pickWalkIn(env: Env, code: string, ref: string): Promise<string | undefined> {
  let pick: z.infer<typeof sealed> | undefined;
  try {
    const bytes = Uint8Array.from(atob(ref.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await sealKey(env), bytes.slice(12));
    pick = sealed.parse(JSON.parse(new TextDecoder().decode(data)));
  } catch { /* changed or made up */ }
  if (!pick || pick.code !== code || pick.expires < Date.now()) return 'This search is out of date. Search for your name again.';
  return request(env, code, pick.id, { p_guest: pick.guest });
}

/** The event's walk-in QR code. Anyone who can see attendance can view it, and only the live website creates it. */
export function walkInRoutes(admin: FastifyInstance, env: Env, store: RequestStore) {
  const path = '/events/:eventId/attendance/walk-in-code';
  const production = env.ENVIRONMENT !== 'staging';
  const idOf = (req: FastifyRequest) => z.object({ eventId }).parse(req.params).eventId;
  const link = (code: string | null) => code && site.url + '/check-in?code=' + code;

  admin.get(path, needs('attendees.read'), async req => {
    const response = await store(req, '/rpc/saved_walk_in_code', 'POST', { p_event: idOf(req) });
    if (!response.ok) throw new Error('Walk-in code read failed');
    return { link: link(await response.json<string | null>()), create: production };
  });
  admin.post(path, needs('attendees.create'), async (req, reply) => {
    const id = idOf(req);
    if (!production) return reply.code(403).send({ message: 'Create this QR code in the portal on ' + new URL(site.url).hostname + '.' });
    if (!env.LUMA_API_KEY) return reply.code(503).send({ message: 'Set up the Luma calendar key first.' });
    const response = await store(req, '/admin_events?id=eq.' + id + '&select=url');
    if (!response.ok) throw new Error('Event read failed');
    const [event] = await response.json<{ url: string | null }[]>();
    if (!event) return reply.callNotFound();
    if (!event.url || !isLumaUrl(event.url)) return reply.code(400).send({ message: 'Add a Luma registration URL to this event first.' });
    let luma: string;
    try { luma = (await findLumaEvent(env.LUMA_API_KEY, event.url)).id; }
    catch (error) { return reply.code(502).send({ message: lumaError(error) }); }
    const created = await store(req, '/rpc/walk_in_code', 'POST', { p_event: id, p_luma: luma });
    if (!created.ok) throw new Error('Walk-in code creation failed');
    return { link: link(await created.json<string>()), create: true };
  });
}
