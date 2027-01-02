import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { needs } from './access';
import { attendeeProfile } from '../shared/attendance';
import type { Attendee, AttendanceSettings } from '../shared/attendance';
import { isLumaUrl } from '../shared/events';

export const eventId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const lumaId = z.string().regex(/^evt-[A-Za-z0-9_-]{1,96}$/);
const lumaEvent = z.object({ id: lumaId, name: z.string(), start_at: z.iso.datetime({ offset: true }) });
const stamp = z.iso.datetime({ offset: true });
export const guestPage = z.object({
  entries: z.array(z.object({
    id: z.string().min(1).max(100),
    approval_status: z.string().max(50),
    user_email: z.string().nullish(),
    user_name: z.string().nullish(),
    user_first_name: z.string().nullish(),
    user_last_name: z.string().nullish(),
    registration_answers: z.array(z.object({
      label: z.string(), question_type: z.string(), value: z.unknown(),
    })).nullish(),
    event_tickets: z.array(z.object({ checked_in_at: stamp.nullish() })),
  })),
  has_more: z.boolean(),
  next_cursor: z.string().nullish(),
});

const field = (value: unknown, max = 250) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function importedGuest(guest: z.infer<typeof guestPage>['entries'][number]) {
  const profile = {
    firstName: field(guest.user_first_name, 180),
    lastName: field(guest.user_last_name, 180),
    displayName: field(guest.user_name),
    email: field(guest.user_email, 320),
    company: '',
    jobTitle: '',
    socials: '',
  };
  const socials: string[] = [];
  for (const answer of guest.registration_answers ?? []) {
    if (answer.question_type === 'company' && answer.value && typeof answer.value === 'object') {
      const value = answer.value as { company?: unknown; job_title?: unknown };
      profile.company ||= field(value.company);
      profile.jobTitle ||= field(value.job_title);
      continue;
    }
    const value = field(answer.value, 500);
    if (!value) continue;
    const label = answer.label.trim().toLowerCase();
    if (['linkedin', 'instagram', 'twitter', 'youtube', 'github', 'telegram', 'url'].includes(answer.question_type)) {
      socials.push(value);
    } else if (answer.question_type === 'text') {
      if (/^(company|company name|organization|organisation|employer)$/.test(label)) profile.company ||= value.slice(0, 250);
      if (/^(job title|role|position|title)$/.test(label)) profile.jobTitle ||= value.slice(0, 250);
      if (/^(linkedin|instagram|website|social links|social profiles)$/.test(label)) socials.push(value);
    }
  }
  profile.socials = [...new Set(socials)].join('\n').slice(0, 1600);
  const times = guest.event_tickets.flatMap(ticket => ticket.checked_in_at ? [ticket.checked_in_at] : []);
  times.sort((a, b) => Date.parse(a) - Date.parse(b));
  return { id: guest.id, status: guest.approval_status, checked_in_at: times[0] ?? null, profile };
}

async function luma(key: string, path: string, params: Record<string, string>) {
  const url = new URL('https://public-api.luma.com/v1/' + path);
  url.search = new URLSearchParams(params).toString();
  const response = await fetch(url, {
    headers: { 'x-luma-api-key': key },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('Luma is limiting requests. Try again in a minute.');
    if ([401, 403, 404].includes(response.status)) {
      throw new Error('This event is unavailable to the configured Luma calendar key.');
    }
    throw new Error('Luma could not complete the request. Try again.');
  }
  return response.json<unknown>();
}

export async function findLumaEvent(key: string, url: string) {
  const result = await luma(key, 'entities/lookup', { slug: url }) as { entity?: { type?: string; event?: unknown } };
  if (result.entity?.type !== 'event') throw new Error('Luma has no event at this event’s registration link.');
  return lumaEvent.parse(result.entity.event);
}

export async function fetchLumaGuests(key: string, id: string) {
  const guests = new Map<string, ReturnType<typeof importedGuest>>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = guestPage.parse(await luma(key, 'events/guests/list', {
      event_id: id,
      pagination_limit: '100',
      ...(cursor && { pagination_cursor: cursor }),
    }));
    for (const guest of page.entries) guests.set(guest.id, importedGuest(guest));
    if (!page.has_more) return [...guests.values()];
    cursor = page.next_cursor ?? undefined;
    if (!cursor || cursors.has(cursor)) throw new Error('Luma returned an incomplete roster. Try again.');
    cursors.add(cursor);
  }
}

const params = '/events/:eventId/attendance';
type Request = FastifyRequest<{ Params: { eventId: string } }>;
export type RequestStore = (req: FastifyRequest, path: string, method?: string, body?: unknown) => Promise<Response>;

export function attendanceRoutes(admin: FastifyInstance, key: string | undefined, store: RequestStore) {
  async function read<T>(req: FastifyRequest, path: string): Promise<T> {
    const response = await store(req, path);
    if (!response.ok) throw new Error('Attendance read failed');
    return response.json<T>();
  }

  const syncing = needs({ all: ['attendees.create', 'attendees.update'] });

  admin.get(params, needs('attendees.read'), async (req: Request, reply) => {
    const id = eventId.parse(req.params.eventId);
    const event = await read<{ id: string }[]>(req, '/admin_events?id=eq.' + id + '&select=id');
    if (!event.length) return reply.callNotFound();
    const [config, attendees] = await Promise.all([
      read<AttendanceSettings[]>(req, '/event_attendance_settings?event_id=eq.' + id +
        '&select=guests_synced_at'),
      (async () => {
        const rows: Attendee[] = [];
        for (;;) {
          const next = await read<Attendee[]>(req, '/event_attendees?event_id=eq.' + id +
            '&order=id&limit=500&offset=' + rows.length);
          rows.push(...next);
          if (next.length < 500) return rows;
        }
      })(),
    ]);
    return { attendees, settings: config[0] ?? null };
  });

  admin.post(params + '/attendee', {
    bodyLimit: 16 * 1024, ...needs(req => req.body?.create === true ? 'attendees.create' : 'attendees.update'),
  }, async (req: Request, reply) => {
    const event = eventId.parse(req.params.eventId);
    const input = z.object({
      id: z.uuid(), create: z.boolean().default(false),
      edits: attendeeProfile.partial().default({}),
    }).parse(req.body);
    if (input.create && !input.edits.firstName) {
      return reply.code(400).send({ message: 'Enter a first name.' });
    }
    if (input.edits.affiliation) {
      const { kind, id } = input.edits.affiliation;
      const [links] = await read<Record<string, string[]>[]>(req, '/admin_events?id=eq.' + event + '&select=' + kind);
      if (!links?.[kind]?.includes(id)) {
        return reply.code(400).send({ message: 'Choose a host, vendor, or contributor linked to this event.' });
      }
    }
    const response = await store(req, '/rpc/save_event_attendee', 'POST', {
      p_event: event, p_id: input.id, p_new: input.create, p_edits: input.edits, p_attended: null,
    });
    if (response.status === 404) return reply.code(404).send({ message: 'This attendee is no longer available.' });
    if (!response.ok) throw new Error('Attendance write failed');
    return { ok: true };
  });

  /** Checks guests in or back out, and answers with the ones that changed. */
  admin.post(params + '/check-in', needs('attendees.update'), async (req: Request) => {
    const event = eventId.parse(req.params.eventId);
    const { ids, attended } = z.strictObject({
      ids: z.array(z.uuid()).min(1).max(500), attended: z.boolean(),
    }).parse(req.body);
    const response = await store(req, '/rpc/mark_attendance', 'POST', { p_event: event, p_ids: ids, p_attended: attended });
    if (!response.ok) throw new Error('Check-in failed');
    return response.json<string[]>();
  });

  admin.delete(params + '/attendee/:id', needs('attendees.delete'), async (req, reply) => {
    const { eventId: event, id } = z.object({ eventId, id: z.uuid() }).parse(req.params);
    const response = await store(req, '/event_attendees?event_id=eq.' + event + '&id=eq.' + id + '&select=id', 'DELETE');
    if (!response.ok) throw new Error('Attendee deletion failed');
    if (!(await response.json<unknown[]>()).length)
      return reply.code(404).send({ message: 'This attendee is no longer available.' });
    return { ok: true };
  });

  admin.post(params + '/luma/sync', syncing, async (req: Request, reply) => {
    const id = eventId.parse(req.params.eventId);
    if (!key) return reply.code(503).send({ message: 'Set up the Luma calendar key to use direct sync.' });
    const [event] = await read<{ url: string | null }[]>(req, '/admin_events?id=eq.' + id + '&select=url');
    if (!event) return reply.callNotFound();
    if (!event.url || !isLumaUrl(event.url)) {
      return reply.code(400).send({ message: 'Add a Luma registration URL to this event first.' });
    }
    const started = new Date().toISOString();
    let linked, guests;
    try {
      linked = await findLumaEvent(key, event.url);
      guests = await fetchLumaGuests(key, linked.id);
    } catch (error) {
      return reply.code(502).send({ message: lumaError(error) });
    }
    // The database keeps a synced roster with its first Luma event, so two guest lists never mix.
    const link = await store(req, '/rpc/link_luma_event', 'POST', { p_event: id, p_link: linked });
    if (link.status === 409) {
      return reply.code(409).send({ message: 'This roster was synced from a different Luma event. Restore that registration URL to sync again.' });
    }
    if (!link.ok) throw new Error('Could not link Luma event');
    const response = await store(req, '/rpc/sync_event_attendance', 'POST', {
      p_event: id, p_luma: linked.id, p_started: started, p_check_ins_only: false, p_guests: guests,
    });
    if (response.status === 409) {
      return reply.code(409).send({ message: 'Another sync finished first. Refresh the roster and try again.' });
    }
    if (!response.ok) throw new Error('Attendance sync failed');
    return { ok: true };
  });
}

export function lumaError(error: unknown) {
  return error instanceof Error && /^(Luma |This event is unavailable)/.test(error.message)
    ? error.message
    : 'Could not read this Luma event. Check the event’s registration URL and calendar access, then try again.';
}
