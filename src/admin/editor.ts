import { Temporal } from '@js-temporal/polyfill';
import type { AdminEvent, Directory } from '../shared/admin';

export const labels = { hosts: 'Host', vendors: 'Vendor', venues: 'Venue', speakers: 'Speaker' };
export function linked(event: AdminEvent, kind: Directory, id: string) {
  return kind === 'venues' ? event.venue_id === id : event[kind].includes(id);
}
export function localTime(value: string | null, zone: string, allDay: boolean, end = false) {
  if (!value) return '';
  const time = Temporal.Instant.from(value).toZonedDateTimeISO(zone);
  return allDay
    ? time
        .toPlainDate()
        .subtract({ days: end ? 1 : 0 })
        .toString()
    : time.toPlainDateTime().toString({ smallestUnit: 'minute' });
}

export function instant(input: string, zone: string, allDay: boolean, end = false) {
  if (!input) return null;
  try {
    const local = allDay
      ? Temporal.PlainDate.from(input)
          .add({ days: end ? 1 : 0 })
          .toPlainDateTime()
      : Temporal.PlainDateTime.from(input);
    return local.toZonedDateTime(zone, { disambiguation: 'reject' }).toInstant().toString();
  } catch {
    throw new Error(
      'Check the date and time zone. Choose a time outside the repeated or skipped daylight-saving hour.'
    );
  }
}

export function savedTime(value: string, now = new Date()) {
  const saved = new Date(value);
  const day = saved.toDateString() === now.toDateString() ? '' : saved.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: saved.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }) + ' ';
  return 'Saved ' + day + 'at ' + saved.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function publicationTime(value: string, zone: string) {
  return new Date(value).toLocaleString('en-US', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: zone,
  }) + ' (' + zone + ')';
}

export function newEvent(): AdminEvent {
  return {
    title: '',
    summary: '',
    description: '',
    whatToExpect: '',
    recap: '',
    photo: null,
    url: '',
    registrationClosed: false,
    start: null,
    end: null,
    timeZone: 'America/New_York',
    allDay: false,
    published: false,
    reminders: [],
    agenda: [],
    hosts: [],
    vendors: [],
    speakers: [],
    venue_id: null,
    address: {},
    label: '',
    locationHidden: false,
  };
}

export async function api<T = unknown>(path: string, data?: unknown, method = data ? 'POST' : 'GET'): Promise<T> {
  const file = data instanceof File;
  const response = await fetch('/api/admin/' + path, {
    method,
    headers: data === undefined ? undefined : { 'Content-Type': file ? data.type : 'application/json' },
    body: file ? data : JSON.stringify(data),
  });
  const result = (await response.json()) as T & { message?: string };
  if (!response.ok) {
    if (response.status === 401 && path !== 'login' && !path.startsWith('mfa/')) window.dispatchEvent(new Event('admin-expired'));
    throw Object.assign(new Error(result.message || 'Could not complete the request.'), { status: response.status });
  }
  return result;
}
