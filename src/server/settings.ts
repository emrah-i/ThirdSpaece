import type { FastifyInstance, FastifyRequest } from 'fastify';
import { nameTagDefaults, nameTagDefaultsSchema } from '../shared/nameTag';
import { needs } from './access';

type Store = (req: FastifyRequest, path: string, method?: string, body?: unknown) => Promise<Response>;

/** Defaults for the whole portal. The Owner changes them, and everyone who can see guests uses them. */
export function settingsRoutes(admin: FastifyInstance, store: Store) {
  admin.get('/settings/name-tag', needs('attendees.read'), async (req) => {
    const response = await store(req, '/rest/v1/admin_settings?select=name_tag');
    if (!response.ok) throw new Error('Settings unavailable');
    const [row] = await response.json<{ name_tag: unknown }[]>();
    return nameTagDefaultsSchema.safeParse(row?.name_tag).data ?? nameTagDefaults;
  });

  admin.post('/settings/name-tag', needs('owner'), async (req) => {
    const name_tag = nameTagDefaultsSchema.parse(req.body);
    const response = await store(req, '/rest/v1/admin_settings?id=eq.true&select=name_tag', 'PATCH', { name_tag });
    if (!response.ok || !(await response.json<unknown[]>()).length) throw new Error('Settings update failed');
    return { ok: true };
  });
}
