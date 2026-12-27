import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { can, type AdminSession, type Permission } from '../shared/permissions';
import type { Env } from './env';

/** What a route requires. Routes that declare nothing are refused. */
export type Needs = 'member' | 'owner' | Permission | { any: Permission[] } | { all: Permission[] };
declare module 'fastify' {
  interface FastifyContextConfig {
    publicAuth?: boolean;
    needs?: Needs | ((req: FastifyRequest) => Needs);
  }
}
export const needs = (value: Needs | ((req: any) => Needs)) => ({ config: { needs: value } });

type Membership = { assurance: 'aal1' } | ({ assurance: 'aal2' } & AdminSession);

export async function membership(env: Env, token: string): Promise<Membership | null> {
  const response = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/admin_session', {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(15000),
    redirect: 'manual',
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('Membership unavailable');
  return response.json<Membership | null>();
}

export class Forbidden extends Error {}
export const forbidden = {
  message: 'You don’t have permission to do this. Ask the site owner to update your role.', forbidden: true,
};

const sessions = new WeakMap<FastifyRequest, AdminSession>();
export const sessionOf = (req: FastifyRequest) => sessions.get(req)!;
export function setSession(req: FastifyRequest, { id, owner, name, role, permissions }: AdminSession) {
  sessions.set(req, { id, owner, name, role, permissions });
}

function permits(session: AdminSession, need?: Needs) {
  if (need === 'member') return true;
  if (need === 'owner') return session.owner;
  if (!need) return false;
  if (typeof need === 'string') return can(session, need);
  return 'any' in need ? need.any.some(p => can(session, p)) : need.all.every(p => can(session, p));
}

/** The database enforces the same rules. This gives a clear answer before any work starts. */
export function requirePermissions(admin: FastifyInstance) {
  admin.addHook('preHandler', async (req: FastifyRequest, reply: FastifyReply) => {
    const { config } = req.routeOptions;
    if (config.publicAuth) return;
    const need = typeof config.needs === 'function' ? config.needs(req) : config.needs;
    if (!permits(sessionOf(req), need)) return reply.code(403).send(forbidden);
  });
}
