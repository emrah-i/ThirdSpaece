export type EventDay = { start: string; end: string };
/** Drafts can also hold unfinished days, which have a separate date. */
export type StoredDay = EventDay & { date?: string };

/** Each day of a multi-day event, or nothing for a single day. */
export function eventDays(event: { days?: StoredDay[] | null }): EventDay[] {
  const days = event.days ?? [];
  return days.length > 1 && days.every(day => day.date === undefined) ? days : [];
}

/** “May 16 to May 17, 2027” for a multi-day event, otherwise nothing. */
export function dateRange(event: { days?: StoredDay[] | null; timeZone: string }) {
  const days = eventDays(event);
  if (!days.length) return '';
  const [first, last] = [days[0], days.at(-1)!].map(day => new Date(day.start));
  const format = (date: Date, year = true) => date.toLocaleDateString('en-US',
    { month: 'short', day: 'numeric', ...(year && { year: 'numeric' }), timeZone: event.timeZone });
  return format(first, format(first).slice(-4) !== format(last).slice(-4)) + ' to ' + format(last);
}

/** “Sat, May 16, 10:00 AM to 4:00 PM” */
export function dayTimes(day: EventDay, timeZone: string) {
  const time = (value: string) => new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone });
  return new Date(day.start).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone })
    + ', ' + time(day.start) + ' to ' + time(day.end);
}

/** The day an agenda activity belongs to: the last one that has started by then. */
export function dayOf(days: EventDay[], start: string, minutes: number) {
  const time = Date.parse(start) + minutes * 60000;
  return Math.max(0, days.filter(day => Date.parse(day.start) <= time).length - 1);
}
