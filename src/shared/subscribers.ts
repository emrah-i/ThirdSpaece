/** Mailchimp's member statuses, with the names the portal uses. */
export const statuses = {
  subscribed: 'Confirmed',
  pending: 'Pending',
  unsubscribed: 'Unsubscribed',
  cleaned: 'Bounced',
  archived: 'Archived',
  transactional: 'Not Subscribed',
} as const;
export type Status = keyof typeof statuses;
export const statusKeys = Object.keys(statuses) as Status[];
/** Statuses the list can be narrowed to. */
export const filters = ['subscribed', 'pending', 'unsubscribed', 'cleaned', 'archived'] as const;
export type Filter = (typeof filters)[number];
/** Statuses shown with a count. */
export const counted = ['subscribed', 'pending', 'unsubscribed', 'cleaned'] as const;
export type Counts = Record<(typeof counted)[number], number>;

export const canUnsubscribe = (status: Status) => status === 'subscribed' || status === 'pending';
export const canInvite = (status: Status) => ['unsubscribed', 'archived', 'transactional'].includes(status);

export type Subscriber = {
  id: string;
  email_address: string;
  full_name?: string;
  status: Status;
  timestamp_signup?: string;
  timestamp_opt?: string;
  date_added?: string;
  last_changed?: string;
  vip?: boolean;
};
export type SubscriberPage = { members: Subscriber[]; total: number; partial?: boolean };

export type FieldValue = string | number | Record<string, string>;
export type Member = Subscriber & {
  web_id?: number;
  unsubscribe_reason?: string;
  email_type?: string;
  language?: string;
  merge_fields?: Record<string, FieldValue>;
  interests?: Record<string, boolean>;
  tags?: Tag[];
  marketing_permissions?: { text: string; enabled: boolean }[];
  stats?: {
    avg_open_rate?: number; avg_click_rate?: number;
    ecommerce_data?: { total_revenue?: number; number_of_orders?: number; currency_code?: string };
  };
  [key: string]: unknown;
};
export type Tag = { id: number; name: string };
export type Note = { id: number; note: string; created_at?: string; created_by?: string; updated_at?: string };
export type MergeField = {
  tag: string; name: string; type: string; required?: boolean; options?: { choices?: string[]; size?: number };
};
export type Group = { id: string; title: string; options: { id: string; name: string }[] };
export type Entry = Record<string, unknown>;

/** Null means Mailchimp could not supply that section. */
export type SubscriberDetails = {
  member: Member;
  tags: Tag[] | null;
  notes: Note[] | null;
  activity: Entry[] | null;
  events: Entry[] | null;
  goals: Entry[] | null;
  fields: MergeField[] | null;
  groups: Group[] | null;
  signupUrl?: string;
  mailchimpUrl?: string;
};

export type SubscriberEdits = {
  merge_fields?: Record<string, FieldValue>;
  interests?: Record<string, boolean>;
  language?: string;
  email_type?: 'html' | 'text';
  vip?: boolean;
};

/** The most recent unsubscribe in the activity feed. The member record itself has no such date. */
export const unsubscribedAt = (details: Pick<SubscriberDetails, 'activity'>) =>
  details.activity?.filter(item => item.activity_type === 'unsub' && item.created_at_timestamp)
    .map(item => String(item.created_at_timestamp)).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
