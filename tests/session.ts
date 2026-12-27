import { permissions, type AdminSession } from '../src/shared/permissions';

export const ownerSession: AdminSession = {
  id: '00000000-0000-4000-8000-000000000001', owner: true, name: 'Owner', role: 'Owner', permissions: [...permissions],
};
/** The admin_session response for a signed-in person, or for someone who has only entered a password. */
export const membership = (session: Partial<AdminSession> | 'aal1' = {}) => Response.json(
  session === 'aal1' ? { assurance: 'aal1' } : { assurance: 'aal2', ...ownerSession, ...session });
