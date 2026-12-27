import { directories } from './admin';

export const areas = ['events', 'attendees', ...directories, 'templates', 'subscribers', 'social'] as const;
export const actions = ['create', 'read', 'update', 'delete'] as const;
export type Area = (typeof areas)[number];
export type Action = (typeof actions)[number];
/** Areas whose items go live, which needs a permission of its own. */
export const publishing = ['events', 'social'] as const;
export type Permission = `${Area}.${Action}` | `${(typeof publishing)[number]}.publish`;

// Keep this list and expandPermissions() in step with the latest all_permissions() migration, which enforces them.
export const permissions: readonly Permission[] = areas.flatMap(area => [
  ...actions.map(action => `${area}.${action}` as const),
  ...(area === 'events' || area === 'social' ? [`${area}.publish` as const] : []),
]);

/** Adds the read access each permission depends on. */
export function expandPermissions(chosen: readonly Permission[]): Permission[] {
  const all = new Set<string>(chosen);
  for (const permission of chosen) {
    all.add(permission.split('.')[0] + '.read');
    if (permission.startsWith('attendees.')) all.add('events.read');
    if (/^(events|templates)\.(create|update)$/.test(permission))
      for (const kind of directories) all.add(kind + '.read');
  }
  return permissions.filter(permission => all.has(permission));
}

/** Read access that the other chosen permissions already include. */
export const implied = (chosen: readonly Permission[], permission: Permission) =>
  expandPermissions(chosen.filter(p => p !== permission)).includes(permission);

export type AdminSession = { id: string; owner: boolean; name: string; role: string; permissions: Permission[] };

export const can = (session: AdminSession | undefined, permission: Permission) =>
  !!session?.permissions.includes(permission);

type EventAccess = { id?: string; created_by?: string | null; published: boolean };
/** Creators keep working on their own events. Published events also need events.publish. */
export const canEditEvent = (session: AdminSession | undefined, event: EventAccess) =>
  !!session &&
  (can(session, 'events.update') || (can(session, 'events.create') && (!event.id || event.created_by === session.id))) &&
  (!event.published || can(session, 'events.publish'));
export const canDeleteEvent = (session: AdminSession | undefined, event: EventAccess) =>
  can(session, 'events.delete') && (!event.published || can(session, 'events.publish'));

export type StaffRole = { id: string; name: string; description: string; permissions: Permission[] };
export type StaffMember = { id: string; name: string; email: string; role_id: string; active: boolean; ready: boolean };
export type Access = { people: StaffMember[]; roles: StaffRole[] };
