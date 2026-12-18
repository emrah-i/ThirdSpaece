import type { PhotoName } from '../content/community';

export const regions = { PA: 'Pennsylvania', VA: 'Virginia', MD: 'Maryland', DC: 'DC' };

export function selectedLocations() {
  const codes = new URLSearchParams(location.search).get('location')?.toUpperCase().split(',');
  return Object.keys(regions).filter(code => codes?.includes(code));
}

export function locationQuery(states: string[]) {
  return states.length ? '?location=' + states.join(',') : '';
}

export type Organization = { name: string; logo?: string; socialUrl?: string };
type Speaker = {
  name: string;
  bio: string;
  portrait: string;
  focus?: string;
  zoom?: number;
};

export type Listing = {
  id: string;
  title: string;
  location: string;
  url: string;
  start: string;
  end?: string;
  timeZone: string;
  allDay: boolean;
  description?: string;
  summary?: string;
  photo?: PhotoName | `/api/media/${string}`;
  locationHidden?: boolean;
  reminders?: number[];
  hosts?: Organization[];
  vendors?: Organization[];
  speakers?: Speaker[];
  registrationClosed?: boolean;
  agenda?: [minutesAfterStart: number, activity: string, description?: string][];
  whatToExpect?: string | null;
  recap?: string;
};
export type EventPageData =
  | { status: 'ready'; event: Listing; past: boolean }
  | { status: 'missing' | 'unavailable' };

export type Feed = { events: Listing[]; pastEvents?: Listing[]; unavailable?: boolean };

export function eventPageFromFeed(feed: Feed, id: string): EventPageData {
  const upcoming = feed.events.find(event => event.id === id);
  const event = upcoming ?? feed.pastEvents?.find(item => item.id === id);
  if (event) return { status: 'ready', event, past: !upcoming };
  return { status: feed.unavailable ? 'unavailable' : 'missing' };
}
