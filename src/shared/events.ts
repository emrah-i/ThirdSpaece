import type { PhotoName } from '../content/community';
import site from '../content/site.json';
import type { StoredDay } from './days';
import type { Platform, SocialLink } from './socials';

export function eventUrl(slug: string, origin?: string) {
  const local = typeof location !== 'undefined' &&
    (import.meta.env?.DEV || import.meta.env?.MODE === 'local-preview') &&
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  return (origin ?? (local ? location.origin : site.url)) + '/events/' + slug;
}

export const isLumaUrl = (url: string | null | undefined) =>
  /^https:\/\/(www\.)?(luma\.com|lu\.ma)(?:[/?#]|$)/i.test(url ?? '');

export const regions = { PA: 'Pennsylvania', VA: 'Virginia', MD: 'Maryland', DC: 'DC' };

export function selectedLocations() {
  const codes = new URLSearchParams(location.search).get('location')?.toUpperCase().split(',');
  return Object.keys(regions).filter(code => codes?.includes(code));
}

export function locationQuery(states: string[]) {
  return states.length ? '?location=' + states.join(',') : '';
}

export type Profile = { name: string; bio?: string; socialUrl?: string; socialLinks?: SocialLink[] };
/** How an image sits in its round frame. It fills the frame unless `fit` shows the whole image. */
export type Framing = { focus?: string; zoom?: number; fit?: 'contain' };
export type Organization = Profile & Framing & { logo?: string };
/** Third Spæce hosts every event, so it always comes first, whether or not it is attached. */
export const isMainHost = (host: { name: string }) => host.name === site.name;
export function withMainHost(hosts?: Organization[] | null, profile?: Organization): Organization[] {
  const main = hosts?.find(isMainHost) ?? profile ?? {
    name: site.name,
    socialLinks: Object.entries(site.socials).map(([platform, { url }]) => ({ platform: platform as Platform, url })),
  };
  return [main, ...(hosts ?? []).filter(host => !isMainHost(host))];
}
type Speaker = Profile & Framing & {
  bio: string;
  portrait: string;
};

export type EventPhoto = { src: string; caption: string; alt: string; home?: boolean };
export type Crop = { fill: boolean; x: number; y: number; zoom: number };
export type Listing = {
  slug?: string | null;
  legacy_slug?: string | null;
  crop?: Crop | null;
  gallery?: EventPhoto[];
  featured?: { position: number } | null;
  id: string;
  title: string;
  location: string;
  /** Set only while the full address is public. */
  venue?: Organization | null;
  url: string;
  start: string;
  end?: string;
  timeZone: string;
  allDay: boolean;
  /** Every day of a multi-day event. Drafts can hold unfinished days, which `eventDays` leaves out. */
  days?: StoredDay[] | null;
  description?: string;
  summary?: string;
  photo?: PhotoName | `/api/media/${string}`;
  locationHidden?: boolean;
  reminders?: number[];
  hosts?: Organization[];
  vendors?: Organization[];
  collaborators?: (Organization & { role?: string | null })[];
  speakers?: Speaker[];
  registrationClosed?: boolean;
  agenda?: [minutesAfterStart: number, activity: string, description?: string][];
  whatToExpect?: string | null;
  recap?: string;
};
export type EventPageData =
  | { status: 'ready'; event: Listing; past: boolean }
  | { status: 'missing' | 'unavailable' };

/** Past, published events that credit one name in any role. `count` covers all of them and `events` only the latest. */
export type PersonEvents = {
  count: number;
  events: Pick<Listing, 'id' | 'slug' | 'title' | 'start' | 'end' | 'timeZone' | 'allDay' | 'days'>[];
};

export type Feed = { events: Listing[]; pastEvents?: Listing[]; unavailable?: boolean };

export function eventPageFromFeed(feed: Feed, id: string): EventPageData {
  const matches = (event: Listing) => event.id === id || event.slug === id || event.legacy_slug === id;
  const upcoming = feed.events.find(matches);
  const event = upcoming ?? feed.pastEvents?.find(matches);
  if (event) return { status: 'ready', event, past: !upcoming };
  return { status: feed.unavailable ? 'unavailable' : 'missing' };
}

export function homepageSlots(events: Listing[]) {
  const unpinned = events.filter(e => !e.featured);
  return [1,2,3].map(slot => events.find(e => e.featured?.position === slot) ?? unpinned.shift());
}

export function homepageEvents(events: Listing[]) {
  return homepageSlots(events).filter((e): e is Listing => !!e);
}
