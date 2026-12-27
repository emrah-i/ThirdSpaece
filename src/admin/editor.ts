import { Temporal } from '@js-temporal/polyfill';
import { eventSchema, maxDays, type AdminEvent, type Directory, type TypedDay } from '../shared/admin';
import { dateRange, dayOf } from '../shared/days';

export const labels = { hosts: 'Host', vendors: 'Vendor', collaborators: 'Collaborator', venues: 'Venue', speakers: 'Speaker' };
/** The questions asked before an event goes live or comes down, in the editor and in the events list. */
export function publicationQuestion(published: boolean, scheduled: boolean) {
  if (published) return scheduled
    ? { title: 'Publish Now', action: 'Publish Now', message: 'This event will appear on the public calendar now instead of at its scheduled time.' }
    : { title: 'Publish Event', action: 'Publish', message: 'This event will appear on the public calendar now.' };
  return scheduled
    ? { title: 'Cancel Schedule', action: 'Cancel Schedule', cancel: 'Keep Schedule', destructive: true, message: 'This event will return to drafts and won’t be published.' }
    : { title: 'Unpublish Event', action: 'Unpublish', destructive: true, message: 'This event will leave the public calendar and return to drafts.' };
}
/** What an event still needs before it can go live, by the same rules as the server. */
export function missingForPublication(event: AdminEvent) {
  const result = eventSchema.safeParse({ ...event, title: event.title.trim() || 'Untitled event', published: true, publish_at: null });
  return result.success ? [] : result.error.issues.map(({ path, message }) => [path.join(' '), message].filter(Boolean).join(': '));
}
export function linked(event: AdminEvent, kind: Directory, id: string) {
  return kind === 'venues' ? event.venue_id === id : event[kind]?.includes(id);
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

export type AgendaRow = NonNullable<AdminEvent['agenda']>[number];
/** What the editor works on: typed dates and times, with each day's agenda in minutes from that day's start. */
export type Schedule = { days: TypedDay[]; agenda: AgendaRow[][] };
const daily = 1440;
export const addDays = (date: string, days: number) => date && Temporal.PlainDate.from(date).add({ days }).toString();
/** An end earlier than the start is on the next day. */
export const endsNextDay = (day: TypedDay) => !!day.start && !!day.end && day.end < day.start;
export const isTimed = (day: TypedDay) => !!day.start && !!day.end && day.end !== day.start;
const dayStart = (day: TypedDay, zone: string) => instant(day.date && day.start && day.date + 'T' + day.start, zone, false);
const dayEnd = (day: TypedDay, zone: string) =>
  instant(day.date && isTimed(day) ? addDays(day.date, endsNextDay(day) ? 1 : 0) + 'T' + day.end : '', zone, false);
const between = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60000;

export function readSchedule(event: AdminEvent): Schedule {
  const zone = event.timeZone;
  const rows = (event.agenda ?? []).map(row => [...row] as AgendaRow);
  const typed = event.days?.flatMap(day => 'date' in day ? { ...day } : []) ?? [];
  const exact = event.days?.flatMap(day => 'date' in day ? [] : day) ?? [];
  const split = (value: string | null) => localTime(value, zone, false).split('T');
  let days = typed;
  let place = (minutes: number) => [Math.floor(minutes / daily), minutes % daily];
  if (exact.length) {
    days = exact.map(day => ({ date: split(day.start)[0], start: split(day.start)[1], end: split(day.end)[1] }));
    place = minutes => {
      const day = dayOf(exact, event.start!, minutes);
      return [day, minutes - between(event.start!, exact[day].start)];
    };
  } else if (!days.length) {
    const [date, start = ''] = split(event.start);
    const [, end = ''] = split(event.end);
    // Events saved before multi-day support could run past a day, or last all day without times.
    const count = event.start && event.end ? Math.min(maxDays, Math[event.allDay ? 'round' : 'ceil'](between(event.start, event.end) / daily)) || 1 : 1;
    days = Array.from({ length: count }, (_, i) => ({ date: addDays(date, i), ...(event.allDay ? { start: '', end: '' } : { start, end }) }));
    if (count === 1) place = minutes => [0, minutes];
  }
  const agenda = days.map((): AgendaRow[] => []);
  for (const [minutes, ...rest] of rows) {
    const [day, offset] = place(minutes);
    const last = Math.min(day, days.length - 1);
    agenda[last].push([offset + (day - last) * daily, ...rest]);
  }
  return { days, agenda };
}

/** The stored form. Dates and times that aren't complete yet are kept as typed, so a draft never loses them. */
export function writeSchedule({ days, agenda }: Schedule, zone: string): Pick<AdminEvent, 'start' | 'end' | 'days' | 'agenda' | 'allDay'> {
  const start = dayStart(days[0], zone);
  if (days.every(day => day.date && isTimed(day))) {
    const exact = days.map(day => ({ start: dayStart(day, zone)!, end: dayEnd(day, zone)! }));
    return { allDay: false, start, end: exact.at(-1)!.end, days: exact.length > 1 ? exact : null,
      agenda: agenda.flatMap((rows, i) => rows.map(([minutes, ...rest]): AgendaRow => [minutes + between(start!, exact[i].start), ...rest])) };
  }
  const blank = days.length === 1 && !Object.values(days[0]).some(Boolean);
  return { allDay: false, start, end: null, days: blank ? null : days.map(day => ({ ...day })), agenda: typedAgenda(agenda) };
}
const typedAgenda = (agenda: AgendaRow[][]) =>
  agenda.flatMap((rows, i) => rows.map(([minutes, ...rest]): AgendaRow => [minutes + i * daily, ...rest]));
/** Times without dates, for templates. */
export const templateSchedule = ({ days, agenda }: Schedule) =>
  ({ allDay: false, start: null, end: null, days: days.map(day => ({ ...day, date: '' })), agenda: typedAgenda(agenda) });

const clockMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clockGap = (from: string, to: string) => (clockMinutes(to) - clockMinutes(from) + daily) % daily;
/** Uses the real date when there is one. Templates have none, and a date can fall in a skipped or repeated hour. */
function dated<T>(day: TypedDay, exact: () => T, clock: () => T) {
  if (!day.date) return clock();
  try { return exact(); } catch { return clock(); }
}
/** Minutes from the day's start to its end. */
export const dayLength = (day: TypedDay, zone: string) => !isTimed(day) ? 0
  : dated(day, () => between(dayStart(day, zone)!, dayEnd(day, zone)!), () => clockGap(day.start, day.end));
/** The clock time of an activity, and back. Times before the day's start belong to the following morning. */
export const agendaTime = (day: TypedDay, minutes: number, zone: string) => !day.start ? '' : dated(day,
  () => localTime(Temporal.Instant.from(dayStart(day, zone)!).add({ minutes }).toString(), zone, false).split('T')[1],
  () => {
    const total = (clockMinutes(day.start) + minutes) % daily;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  });
export const agendaMinutes = (day: TypedDay, time: string, zone: string) => dated(day,
  () => between(dayStart(day, zone)!, instant(addDays(day.date, time < day.start ? 1 : 0) + 'T' + time, zone, false)!),
  () => clockGap(day.start, time));
export const clockLabel = (time: string) => new Date('2000-01-01T' + time + 'Z').toLocaleTimeString('en-US', { timeStyle: 'short', timeZone: 'UTC' });
export const dayLabel = (date: string) => new Date(date + 'T00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function savedTime(value: string, now = new Date()) {
  const saved = new Date(value);
  const day = saved.toDateString() === now.toDateString() ? '' : saved.toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: saved.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }) + ' ';
  return 'Saved ' + day + 'at ' + saved.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function eventDate(value: string, timeZone?: string, allDay = false) {
  const date = new Date(value);
  const day = date.toLocaleDateString('en-US', { dateStyle: 'medium', timeZone });
  return allDay ? day : day + ' @ ' + date.toLocaleTimeString('en-US', { timeStyle: 'short', timeZone });
}

/** The date shown for an event in lists: a range when it lasts several days. */
export const eventDates = (event: Pick<AdminEvent, 'start' | 'days' | 'timeZone' | 'allDay'>) =>
  dateRange(event) || (event.start ? eventDate(event.start, event.timeZone, event.allDay) : '');

export function publicationTime(value: string, zone: string) {
  return eventDate(value, zone) + ' (' + zone + ')';
}

export function newEvent(): AdminEvent {
  return {
    title: '',
    summary: '',
    description: '',
    whatToExpect: '',
    recap: '',
    photo: null, crop: null, gallery: [], area: false,
    url: '',
    registrationClosed: false,
    start: null,
    end: null,
    timeZone: 'America/New_York',
    allDay: false,
    days: null,
    published: false,
    reminders: [],
    agenda: [],
    hosts: [],
    vendors: [],
    collaborators: [],
    collaboratorRoles: {},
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
  const result = (await response.json()) as T & { message?: string; opened?: boolean; forbidden?: boolean };
  if (!response.ok) {
    if (response.status === 401 && path !== 'login' && !/^(mfa|invite)\//.test(path)) window.dispatchEvent(new Event('admin-expired'));
    if (result.forbidden) window.dispatchEvent(new Event('admin-forbidden'));
    throw Object.assign(new Error(result.message || 'Could not complete the request.'), { status: response.status, opened: result.opened });
  }
  return result;
}

/** A `ref` for messages above a long list, which would otherwise appear out of sight. */
export const reveal = (message: HTMLElement) => queueMicrotask(() => message.scrollIntoView({ block: 'nearest' }));
