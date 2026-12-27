import { z } from 'zod';
import { photos } from '../content/community';
import type { GuestCounts } from './attendance';
import type { AdminSession } from './permissions';
import { dayOf } from './days';
import { maxSocialLinks, platformNames } from './socials';

// Workers allow schema construction at startup but forbid runtime code generation.
z.config({ jitless: true });

export const directories = ['hosts', 'vendors', 'collaborators', 'venues', 'speakers'] as const;
export type Directory = (typeof directories)[number];
const name = z.string().trim().min(1, 'Enter a name.').max(180);
const short = z.string().trim().max(250);
const link = z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(2000)]);
const media = z.string().refine((s) => /^\/api\/media\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(s));
const image = z.union([media, z.string().refine((s) => /^\/images\/[a-z0-9-]+-(560|1200)\.webp$/.test(s))]);
const socials = {
  socialUrl: link.optional(),
  socialLinks: z.array(z.object({
    platform: z.enum(platformNames, 'Choose a platform.'),
    url: z.url({ protocol: /^https$/, error: 'Enter a link that starts with https://.' }).max(2000),
  })).max(maxSocialLinks, `Add up to ${maxSocialLinks} links.`).optional(),
};
// An emptied description is left out, so the public profile has nothing to show.
const summary = z.string().trim().max(600, 'Keep the description under 600 characters.').transform((text) => text || undefined);
const framing = {
  focus: z
    .string()
    .regex(/^(100|\d{1,2})% (100|\d{1,2})%$/)
    .optional(),
  zoom: z.number().min(1).max(5).optional(),
  fit: z.literal('contain').optional(),
};
const organization = z.object({ name, ...socials, bio: summary.optional(), logo: image.optional(), ...framing });
const address = z
  .object({ name: short, region: short, street: short, suite: short, city: short, state: short, zip: short, country: short })
  .partial();
export const profiles = {
  hosts: organization,
  vendors: organization,
  collaborators: organization,
  venues: address.extend(organization.shape),
  speakers: z.object({
    name,
    ...socials,
    bio: z.string().trim().min(1).max(4000),
    portrait: image,
    ...framing,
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
const clock = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/);
const moment = z.iso.datetime({ offset: true });
export const maxDays = 31;
// Exact times once every day is complete. Until then, and in templates, the fields as typed.
const eventDay = z.object({ start: moment, end: moment });
const typedDay = z.object({ date: z.union([z.literal(''), z.iso.date()]), start: clock, end: clock });
export type TypedDay = z.infer<typeof typedDay>;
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
    days: z.union([z.array(eventDay).min(2).max(maxDays), z.array(typedDay).min(1).max(maxDays)]).nullish(),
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
    area: z.boolean().optional(),
    gallery: z.array(z.object({ src: image, alt: short, caption: z.string().trim().max(500), home: z.boolean() })).max(20).optional(),
    crop: z.object({ fill: z.boolean(), x: z.number().min(0).max(100), y: z.number().min(0).max(100),
      zoom: z.number().min(1).max(5) }).nullish(),
    label: short,
    address,
    venue_id: z.uuid().nullable(),
    hosts: ids,
    vendors: ids,
    collaborators: ids,
    collaboratorRoles: z.record(z.uuid(), short.optional()),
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
    const absent = [['description', e.description], ['start', e.start], ['end', e.end]].flatMap(([name, value]) => value ? [] : name!);
    if (e.published && absent.length)
      issue('Enter ' + (absent[0] === 'end' ? 'an ' : 'a ') + absent.join(', ').replace(/, (?!.*, )/, ' and ') + ' before publishing.');
    if (e.published && e.days?.some(day => 'date' in day)) issue('Finish every date and time before publishing.');
    if (e.area && !e.locationHidden) issue('Area-only locations must hide the address.');
    if (e.published && e.area && !e.venue_id && !areaLabel(e.address)) issue('Enter region, city and state.');
    if (e.published && !e.venue_id && !Object.entries(e.address).some(([k,v]) => k !== 'region' && v))
      issue('Choose a venue or enter a location.');
    if (e.start && e.end) {
      const minutes = (Date.parse(e.end) - Date.parse(e.start)) / 60000;
      const days = e.days?.filter((day): day is z.infer<typeof eventDay> => !('date' in day)) ?? [];
      const at = Date.parse;
      if (minutes <= 0) issue('End time must be after start time.');
      else if (days.length) {
        if (at(days[0].start) !== at(e.start) || at(days.at(-1)!.end) !== at(e.end) || days.some((day, i) =>
          at(day.end) <= at(day.start) || at(day.end) - at(day.start) > 864e5 || (i && at(day.start) < at(days[i - 1].end))))
          issue('Put the days in order, without overlaps.');
        else if (e.agenda?.some(([offset]) => at(e.start!) + offset * 60000 >= at(days[dayOf(days, e.start!, offset)].end)))
          issue('Each agenda activity must start during its day.');
      } else if (e.agenda?.some(([offset]) => offset >= minutes))
        issue('Each agenda activity must start before the event ends.');
    }
  });
export type AdminEvent = z.infer<typeof eventSchema> & {
  slug?: string | null;
  archived_at?: string | null;
  was_published?: boolean | null;
  seed_key?: string | null;
  created_by?: string | null;
  /** The public location as last saved. */
  location?: string;
};
export type Template = { id: string; data: {name: string; /** A note for the team, never copied into events. */ summary?: string; event: AdminEvent} };
export type Workspace = Record<Directory, RecordItem[]> & {
  session: AdminSession; events: AdminEvent[]; templates: Template[]; featured: {position: number; event_id: string}[];
  /** Totals by event ID, for people who can read attendees. Events without guests are left out. */
  guests?: Record<string, GuestCounts>;
};

export function areaLabel(place?: AdminEvent['address']) {
  return place?.region?.trim() && place.city?.trim() && place.state?.trim()
    ? place.region.trim() + ', ' + place.city.trim() + ', ' + place.state.trim() : '';
}

/** Images and dates belong to one event, so templates never keep them. Pass times as typed days. */
export function asTemplate(event: AdminEvent): AdminEvent {
  const { title, summary, description, whatToExpect, timeZone, allDay, agenda, reminders,
    locationHidden, area, label, address, venue_id, hosts, vendors, collaborators, collaboratorRoles, speakers } = event;
  const days = event.days?.flatMap(day => 'date' in day ? { ...day, date: '' } : []);
  return { title, summary, description, whatToExpect, photo:null, crop:null, timeZone, allDay, days:days?.length ? days : null, agenda, reminders,
    locationHidden, area, label, address:venue_id ? {} : address, venue_id, hosts, vendors, collaborators, collaboratorRoles, speakers, start:null, end:null,
    url:'', registrationClosed:false, published:false, recap:'', gallery:[] };
}
