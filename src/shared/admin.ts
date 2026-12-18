import { z } from 'zod';
import { photos } from '../content/community';

// Workers allow schema construction at startup but forbid runtime code generation.
z.config({ jitless: true });

export const directories = ['hosts', 'vendors', 'venues', 'speakers'] as const;
export type Directory = (typeof directories)[number];
const name = z.string().trim().min(1, 'Enter a name.').max(180);
const short = z.string().trim().max(250);
const link = z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(2000)]);
const media = z.string().refine((s) => /^\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(s));
const image = z.union([media, z.string().refine((s) => /^\/images\/[a-z0-9-]+-(560|1200)\.webp$/.test(s))]);
const organization = z.object({ name, socialUrl: link.optional(), logo: image.optional() });
const address = z
  .object({ name: short, street: short, suite: short, city: short, state: short, zip: short, country: short })
  .partial();
export const profiles = {
  hosts: organization,
  vendors: organization,
  venues: address.extend({ name, socialUrl: link.optional() }),
  speakers: z.object({
    name,
    bio: z.string().trim().min(1).max(4000),
    portrait: image,
    focus: z
      .string()
      .regex(/^(100|\d{1,2})% (100|\d{1,2})%$/)
      .optional(),
    zoom: z.number().min(1).max(5).optional(),
  }),
};
export type Profile = z.infer<typeof profiles.venues> &
  Partial<z.infer<typeof profiles.speakers> & z.infer<typeof organization>>;
export type RecordItem = { id: string; data: Profile };
const ids = z
  .array(z.uuid())
  .max(100)
  .refine((a) => new Set(a).size === a.length);
const instant = z.iso.datetime({ offset: true }).nullable();
export const eventSchema = z
  .object({
    id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .optional(),
    updated_at: instant.optional(),
    publish_at: instant.optional(),
    title: name,
    url: link,
    registrationClosed: z.boolean(),
    published: z.boolean(),
    start: instant,
    end: instant,
    allDay: z.boolean(),
    timeZone: z
      .string()
      .max(100)
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: zone });
          return true;
        } catch {
          return false;
        }
      }, 'Choose a valid time zone.'),
    summary: z.string().trim().max(1000).nullable(),
    description: z.string().trim().max(30000),
    whatToExpect: z.string().trim().max(5000).nullish(),
    recap: z.string().trim().max(30000).nullable(),
    photo: z.union([media, z.enum(Object.keys(photos))]).nullable(),
    agenda: z
      .array(z.tuple([z.int().nonnegative(), z.string().trim().max(180)], z.string().trim().max(2000)).refine((a) => a.length <= 3))
      .max(100)
      .nullable(),
    reminders: z
      .array(z.int().positive().max(525600))
      .max(20)
      .refine((a) => new Set(a).size === a.length),
    locationHidden: z.boolean(),
    label: short,
    address,
    venue_id: z.uuid().nullable(),
    hosts: ids,
    vendors: ids,
    speakers: ids,
  })
  .superRefine((e, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (e.publish_at && (!e.published || Date.parse(e.publish_at) <= Date.now()))
      issue('Choose a future publication time.');
    if (e.publish_at && e.start && Date.parse(e.publish_at) >= Date.parse(e.start))
      issue('Schedule publication before the event starts.');
    if (e.published && e.title.toLowerCase() === 'untitled event') issue('Enter an event title before publishing.');
    if (e.published && e.agenda?.some(([, title]) => !title)) issue('Enter a title for each agenda activity.');
    if (e.published && (!e.description || !e.start || !e.end))
      issue('Enter a description, start and end before publishing.');
    if (e.published && !e.venue_id && !Object.values(e.address).some(Boolean))
      issue('Choose a venue or enter a location.');
    if (e.start && e.end) {
      const minutes = (Date.parse(e.end) - Date.parse(e.start)) / 60000;
      if (minutes <= 0) issue('End time must be after start time.');
      else if (e.agenda?.some(([offset]) => offset >= minutes))
        issue('Each agenda item must start before the event ends.');
    }
  });
export type AdminEvent = z.infer<typeof eventSchema> & {
  archived_at?: string | null;
  was_published?: boolean | null;
  seed_key?: string | null;
};
export type Workspace = Record<Directory, RecordItem[]> & { events: AdminEvent[] };
