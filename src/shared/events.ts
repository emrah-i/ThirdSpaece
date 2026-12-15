import type { PhotoName } from '../content/community';

export type Organization = { name: string; logo?: string; socialUrl?: string };
type Speaker = {
  name: string;
  bio: string;
  portrait: string;
  focus?: string;
  zoom?: number;
};

export const defaultZone = 'America/New_York';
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
  photo?: PhotoName;
  hosts?: Organization[];
  vendors?: Organization[];
  speakers?: Speaker[];
  registrationClosed?: boolean;
  agenda?: [minutesAfterStart: number, activity: string, description?: string][];
  recap?: string;
};
export type EventPageData =
  | { status: 'ready'; event: Listing; past: boolean; sample: boolean }
  | { status: 'missing' | 'unavailable' };

export type Feed = { events: Listing[]; pastEvents?: Listing[]; preview?: boolean; unavailable?: boolean };

export function eventPageFromFeed(feed: Feed, id: string): EventPageData {
  const upcoming = feed.events.find(event => event.id === id);
  const event = upcoming ?? feed.pastEvents?.find(item => item.id === id);
  if (event) return { status: 'ready', event, past: !upcoming, sample: !!feed.preview };
  return { status: feed.unavailable ? 'unavailable' : 'missing' };
}
