import { z } from 'zod';

export const affiliationKinds = ['hosts', 'vendors', 'collaborators'] as const;
/** The affiliation alone decides the role on a name tag. */
export const affiliationRoles = { hosts: 'Host', vendors: 'Vendor', collaborators: 'Contributor' } as const;
export const affiliationSchema = z.object({
  kind: z.enum(affiliationKinds),
  id: z.uuid(),
});

export const attendeeProfile = z.object({
  firstName: z.string().trim().max(180),
  lastName: z.string().trim().max(180),
  email: z.union([z.literal(''), z.email().max(320)]),
  company: z.string().trim().max(250),
  jobTitle: z.string().trim().max(250),
  socials: z.string().trim().max(1600),
  affiliation: affiliationSchema.nullable(),
});

export type AttendeeProfile = z.infer<typeof attendeeProfile>;
export const emptyProfile: AttendeeProfile = {
  firstName: '', lastName: '', email: '',
  company: '', jobTitle: '', socials: '', affiliation: null,
};

export type Attendee = {
  id: string;
  luma_guest_id: string | null;
  luma_status: string | null;
  luma_checked_in_at: string | null;
  manual_checked_in_at: string | null;
  manual_added: boolean;
  /** Luma always sends a full name, but not always its parts. */
  imported: Partial<AttendeeProfile> & { displayName?: string };
  edits: Partial<AttendeeProfile>;
};

export type AttendanceSettings = { guests_synced_at: string | null };
export type AttendanceRoster = { attendees: Attendee[]; settings: AttendanceSettings | null };

export function profileOf(row: Attendee): AttendeeProfile {
  const { displayName = '', ...imported } = row.imported;
  if (!imported.firstName && !imported.lastName) {
    const [first, ...rest] = displayName.trim().split(/\s+/);
    imported.firstName = first;
    imported.lastName = rest.join(' ');
  }
  return { ...emptyProfile, ...imported, ...row.edits };
}

export function fullName(profile: AttendeeProfile) {
  return [profile.firstName, profile.lastName].filter(Boolean).join(' ') || profile.email;
}

/** The columns that decide who counts. None of them identify a guest. */
export type GuestMarks = Pick<Attendee, 'luma_status' | 'luma_checked_in_at' | 'manual_checked_in_at' | 'manual_added'>;
export type GuestCounts = { expected: number; attended: number };

export const attended = (row: GuestMarks) => !!(row.manual_checked_in_at || row.luma_checked_in_at);
export const expected = (row: GuestMarks) => attended(row) || row.manual_added || row.luma_status === 'approved';

export const countGuests = (rows: GuestMarks[]): GuestCounts =>
  ({ expected: rows.filter(expected).length, attended: rows.filter(attended).length });

/** Signups until an event ends, then the guests who were checked in. */
export function guestSummary(counts: GuestCounts | undefined, ended: boolean) {
  const count = counts?.[ended ? 'attended' : 'expected'] ?? 0;
  return count.toLocaleString('en-US') + (ended ? ' attendee' : ' signup') + (count === 1 ? '' : 's');
}

/** Why someone on the roster isn't a confirmed guest, such as “Waitlisted”. Empty for everyone who is. */
export const registrationNote = (row: Attendee) => expected(row) ? '' : registrationLabel(row);

export function registrationLabel(row: Attendee) {
  switch (row.luma_status) {
    case 'approved': return 'Going';
    case 'pending_approval': return 'Pending approval';
    case 'waitlist': return 'Waitlisted';
    case 'declined': return 'Not going';
    case 'invited': return 'Invited';
    case 'session': return 'Session guest';
    case 'not_listed': return 'No longer on Luma roster';
    default: return 'Added manually';
  }
}
