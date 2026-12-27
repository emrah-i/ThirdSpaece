import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { emailAddress } from '../shared/forms';
import {
  canInvite, canUnsubscribe, counted, filters, type Counts, type Entry, type Group, type Member, type MergeField,
  type Note, type Subscriber, type SubscriberDetails, type SubscriberPage, type Tag,
} from '../shared/subscribers';
import { needs } from './access';
import type { Env } from './env';
import { eventsTag, mailchimp, MailchimpError, mailchimpServer, memberId } from './mailchimp';

const pageSize = 50;
const summary = ['id', 'email_address', 'full_name', 'status', 'timestamp_signup', 'timestamp_opt', 'date_added', 'last_changed', 'vip'] as const;
const contact = z.object({ id: z.string().regex(/^[a-f0-9]{32}$/) });
const noted = contact.extend({ note: z.string().regex(/^\d{1,20}$/) });
const noteText = z.strictObject({ note: z.string().trim().min(1, 'Enter a note.').max(1000) });
const status = z.enum(filters).optional();
const edits = z.strictObject({
  merge_fields: z.record(z.string().regex(/^\w{1,50}$/),
    z.union([z.string().max(1000), z.number(), z.record(z.string().max(20), z.string().max(255))])),
  interests: z.record(z.string().regex(/^\w{1,50}$/), z.boolean()),
  language: z.string().trim().max(10),
  email_type: z.enum(['html', 'text']),
  vip: z.boolean(),
}).partial().refine(data => Object.keys(data).length, 'Nothing to change.');

const brief = (member: Subscriber) => Object.fromEntries(summary.map(key => [key, member[key]])) as Subscriber;
/** Drops Mailchimp's API links, which are of no use in the portal. */
function plain<T extends object>(row: T): T {
  const { _links, ...rest } = row as T & { _links?: unknown };
  return rest as T;
}

/** Mailchimp is the only record of subscribers. Nothing here is copied to the database. */
export function subscriberRoutes(admin: FastifyInstance, env: Env) {
  const call = <T = unknown>(path: string, method?: string, body?: unknown) => mailchimp<T>(env, path, method, body);
  const read = (id: string) => call<Member>('/members/' + id);

  admin.get('/subscribers', needs('subscribers.read'), async (req): Promise<SubscriberPage> => {
    const query = z.object({ status, offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const params = new URLSearchParams({
      count: String(pageSize), offset: String(query.offset), sort_dir: 'DESC',
      sort_field: query.status === 'subscribed' ? 'timestamp_opt' : query.status === 'pending' ? 'timestamp_signup' : 'last_changed',
      fields: ['total_items', ...summary.map(key => 'members.' + key)].join(','),
      ...(query.status && { status: query.status }),
    });
    const { members, total_items } = await call<{ members: Subscriber[]; total_items: number }>('/members?' + params);
    return { members: members.map(brief), total: total_items };
  });

  admin.get('/subscribers/counts', needs('subscribers.read'), async () => Object.fromEntries(await Promise.all(
    counted.map(async key => [key,
      (await call<{ total_items: number }>('/members?count=1&fields=total_items&status=' + key)).total_items]))) as Counts);

  // A POST keeps names and addresses out of our URLs and request logs.
  admin.post('/subscribers/search', needs('subscribers.read'), async (req): Promise<SubscriberPage> => {
    const input = z.strictObject({ query: z.string().trim().min(2).max(100), status }).parse(req.body);
    type Matches = { members: Subscriber[]; total_items: number };
    const found = await call<{ exact_matches: Matches; full_search: Matches }>('/search-members?' +
      new URLSearchParams({ list_id: env.MAILCHIMP_AUDIENCE_ID ?? '', query: input.query }));
    const unique = new Map([...found.exact_matches.members, ...found.full_search.members].map(row => [row.id, brief(row)]));
    const members = [...unique.values()].filter(row => !input.status || row.status === input.status);
    return { members, total: members.length, partial: found.full_search.total_items > found.full_search.members.length };
  });

  admin.get('/subscribers/:id', needs('subscribers.read'), async (req): Promise<SubscriberDetails> => {
    const { id } = contact.parse(req.params);
    const member = plain(await read(id));
    /** Reads one list, or null, so a single failure doesn't hide everything else. */
    const list = <T extends object>(path: string, key: string) =>
      call<Record<string, T[]>>(path).then(result => (result[key] ?? []).map(plain), () => null);
    const base = '/members/' + id;
    // Mailchimp allows 10 connections at once.
    const [tags, notes, activity, events, goals, fields, categories, audience] = await Promise.all([
      list<Tag>(base + '/tags?count=1000', 'tags'),
      list<Note>(base + '/notes?count=1000&sort_field=created_at&sort_dir=DESC', 'notes'),
      list<Entry>(base + '/activity-feed?count=50', 'activity'),
      list<Entry>(base + '/events?count=50', 'events'),
      list<Entry>(base + '/goals', 'goals'),
      list<MergeField>('/merge-fields?count=1000', 'merge_fields'),
      list<{ id: string; title: string }>('/interest-categories?count=100', 'categories'),
      call<{ subscribe_url_short?: string }>('?fields=subscribe_url_short').catch(() => undefined),
    ]);
    let groups: Group[] | null = categories && [];
    for (let i = 0; groups && i < categories!.length; i += 8) {
      const batch = await Promise.all(categories!.slice(i, i + 8).map(async ({ id, title }) => ({
        id, title, options: await list<{ id: string; name: string }>(`/interest-categories/${id}/interests?count=1000`, 'interests'),
      })));
      groups = batch.every(group => group.options) ? [...groups, ...batch as Group[]] : null;
    }
    return {
      member, tags: tags ?? member.tags ?? null, notes, activity, events, goals, fields, groups,
      signupUrl: audience?.subscribe_url_short,
      mailchimpUrl: member.web_id ? `https://${mailchimpServer(env)}.admin.mailchimp.com/lists/members/view?id=${member.web_id}` : undefined,
    };
  });

  // Mailchimp emails the confirmation. The portal never marks someone as confirmed.
  admin.post('/subscribers', needs('subscribers.create'), async (req, reply) => {
    const email = emailAddress(z.strictObject({ email: z.string() }).parse(req.body).email);
    if (!email) return reply.code(400).send({ message: 'Enter a valid email address.' });
    const id = memberId(email);
    const existing = await read(id).catch(error => {
      if (error instanceof MailchimpError && error.code === 404) return null;
      throw error;
    });
    if (existing) return { id, existing: true };
    await call('/members', 'POST', { email_address: email, status: 'pending', tags: [eventsTag] });
    return { id, existing: false };
  });

  admin.patch('/subscribers/:id', needs('subscribers.update'), async (req) => {
    const { id } = contact.parse(req.params);
    await call('/members/' + id, 'PATCH', edits.parse(req.body));
    return { ok: true };
  });

  /** Acts on the contact's current status, which may differ from the one on screen. */
  function change(action: string, permission: 'subscribers.update' | 'subscribers.delete',
    allowed: (member: Member) => boolean, run: (path: string, member: Member) => Promise<unknown>) {
    admin.post('/subscribers/:id/' + action, needs(permission), async (req, reply) => {
      const { id } = contact.parse(req.params);
      const member = await read(id);
      if (!allowed(member)) return reply.code(409).send({ message: 'This contact’s status has changed. Refresh the page.' });
      await run('/members/' + id, member);
      return { ok: true };
    });
  }
  change('unsubscribe', 'subscribers.update', member => canUnsubscribe(member.status),
    path => call(path, 'PATCH', { status: 'unsubscribed' }));
  // PUT also restores archived contacts. They stay pending until they confirm.
  change('invite', 'subscribers.update', member => canInvite(member.status),
    (path, member) => call(path, 'PUT', { email_address: member.email_address, status_if_new: 'pending', status: 'pending' }));
  change('archive', 'subscribers.delete', member => member.status !== 'archived', path => call(path, 'DELETE'));
  change('delete', 'subscribers.delete', () => true, path => call(path + '/actions/delete-permanent', 'POST'));

  admin.post('/subscribers/:id/tags', needs('subscribers.update'), async (req) => {
    const { id } = contact.parse(req.params);
    const { name, active } = z.strictObject({ name: z.string().trim().min(1, 'Enter a tag.').max(100), active: z.boolean() }).parse(req.body);
    await call(`/members/${id}/tags`, 'POST', { tags: [{ name, status: active ? 'active' : 'inactive' }] });
    return { ok: true };
  });
  admin.post('/subscribers/:id/notes', needs('subscribers.update'), async (req) => {
    const { id } = contact.parse(req.params);
    await call(`/members/${id}/notes`, 'POST', noteText.parse(req.body));
    return { ok: true };
  });
  admin.patch('/subscribers/:id/notes/:note', needs('subscribers.update'), async (req) => {
    const { id, note } = noted.parse(req.params);
    await call(`/members/${id}/notes/${note}`, 'PATCH', noteText.parse(req.body));
    return { ok: true };
  });
  admin.delete('/subscribers/:id/notes/:note', needs('subscribers.update'), async (req) => {
    const { id, note } = noted.parse(req.params);
    await call(`/members/${id}/notes/${note}`, 'DELETE');
    return { ok: true };
  });
}
