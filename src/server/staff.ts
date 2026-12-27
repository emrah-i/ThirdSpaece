import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { emailAddress } from '../shared/forms';
import { inviteUrl } from '../shared/adminRoutes';
import { permissions, type StaffMember, type StaffRole } from '../shared/permissions';
import { needs } from './access';

type Store = (req: FastifyRequest, path: string, method?: string, body?: unknown) => Promise<Response>;
type Link = { id: string; email?: string; token: string; type: string };
const person = z.string().trim().min(1, 'Enter a name.').max(120);
const params = z.object({ id: z.uuid() });

/** Owner-only account and role management. */
export function staffRoutes(admin: FastifyInstance, store: Store,
  sendInvite?: (email: string, name: string, url: string) => Promise<void>) {
  const owner = needs('owner');

  async function accounts<T>(req: FastifyRequest, reply: FastifyReply, body: unknown) {
    const response = await store(req, '/functions/v1/staff-accounts', 'POST', body);
    if (response.ok) return response.json<T>();
    if (![404, 409].includes(response.status)) throw new Error('Account service failed');
    const { message } = await response.json<{ message?: string }>();
    reply.code(response.status).send({ message: message || 'Could not update this account.' });
  }

  // The address belongs to the site that made the request, so local previews never point at production.
  async function deliver(req: FastifyRequest, link: Link, email: string, name: string) {
    const url = inviteUrl(req.headers.origin!, link.token, link.type);
    const emailed = sendInvite ? await sendInvite(email, name, url).then(() => true, () => false) : false;
    return { url, emailed };
  }

  admin.get('/staff', owner, async (req) => {
    const [people, roles] = await Promise.all([
      store(req, '/rest/v1/rpc/staff_list'),
      store(req, '/rest/v1/staff_roles?select=id,name,description,permissions&order=name'),
    ]);
    if (!people.ok || !roles.ok) throw new Error('Staff unavailable');
    return { people: await people.json<StaffMember[]>(), roles: await roles.json<StaffRole[]>() };
  });

  admin.post('/staff', owner, async (req, reply) => {
    const input = z.strictObject({ name: person, email: z.string(), role_id: z.uuid('Choose a role.') }).parse(req.body);
    const email = emailAddress(input.email)?.toLowerCase();
    if (!email) return reply.code(400).send({ message: 'Enter a valid email address.' });
    const link = await accounts<Link>(req, reply, { action: 'invite', ...input, email });
    return link ? deliver(req, link, email, input.name) : reply;
  });

  admin.patch('/staff/:id', owner, async (req, reply) => {
    const { id } = params.parse(req.params);
    const input = z.strictObject({ name: person, role_id: z.uuid('Choose a role.'), active: z.boolean() }).partial()
      .refine(data => Object.keys(data).length, 'Nothing to change.').parse(req.body);
    const response = await store(req, '/rest/v1/staff?select=user_id&user_id=eq.' + id, 'PATCH', input);
    if (response.status === 409) return reply.code(409).send({ message: 'This role no longer exists. Refresh the page.' });
    if (!response.ok) throw new Error('Staff update failed');
    if (!(await response.json<unknown[]>()).length)
      return reply.code(404).send({ message: 'This account no longer exists.' });
    return { ok: true };
  });

  // Replaces the password, authenticator and open sessions, then issues a new setup link.
  admin.post('/staff/:id/link', owner, async (req, reply) => {
    const { id } = params.parse(req.params);
    const { name } = z.strictObject({ name: person }).parse(req.body);
    const link = await accounts<Link>(req, reply, { action: 'reset', id });
    return link ? deliver(req, link, link.email!, name) : reply;
  });

  admin.delete('/staff/:id', owner, async (req, reply) => {
    const { id } = params.parse(req.params);
    return await accounts(req, reply, { action: 'delete', id }) ? { ok: true } : reply;
  });

  admin.post('/roles', owner, async (req, reply) => {
    const { id, ...role } = z.strictObject({
      id: z.uuid().optional(),
      name: z.string().trim().min(1, 'Enter a role name.').max(60),
      description: z.string().trim().max(200).default(''),
      permissions: z.array(z.enum(permissions as [string, ...string[]])).min(1, 'Choose at least one permission.').max(permissions.length),
    }).parse(req.body);
    const response = await store(req, '/rest/v1/staff_roles?select=id' + (id ? '&id=eq.' + id : ''), id ? 'PATCH' : 'POST', role);
    if (response.status === 409) return reply.code(409).send({ message: 'Another role has this name. Choose a unique name.' });
    if (!response.ok) throw new Error('Role update failed');
    const [saved] = await response.json<{ id: string }[]>();
    return saved ?? reply.code(404).send({ message: 'This role no longer exists.' });
  });

  admin.delete('/roles/:id', owner, async (req, reply) => {
    const { id } = params.parse(req.params);
    const response = await store(req, '/rest/v1/staff_roles?select=id&id=eq.' + id, 'DELETE');
    if (response.status === 409) return reply.code(409).send({ message: 'Move everyone to another role before deleting this one.' });
    if (!response.ok) throw new Error('Role deletion failed');
    if (!(await response.json<unknown[]>()).length) return reply.code(404).send({ message: 'This role no longer exists.' });
    return { ok: true };
  });
}
