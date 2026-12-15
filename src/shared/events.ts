import type { PhotoName } from '../content/community';

type SampleEventDetails = {
  photo: PhotoName;
  host: string;
  partner: string;
  agenda: [minutesAfterStart: number, activity: string][];
  recap: string;
};

export const defaultZone = 'America/New_York';
export type Listing = {
  id: string;
  title: string;
  location: string;
  url: string;
  start: string;
  timeZone: string;
  allDay: boolean;
  description?: string;
  sampleDetails?: SampleEventDetails;
};
export type EventPageData =
  | { status: 'ready'; event: Listing; past: boolean; sample: boolean }
  | { status: 'missing' | 'unavailable' };

export type Feed = { events: Listing[]; pastEvents?: Listing[]; preview?: boolean; unavailable?: boolean };
