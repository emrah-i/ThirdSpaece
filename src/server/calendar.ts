import { calendarFields } from '../shared/calendar';
import ICAL from 'ical.js';
import { eventDays } from '../shared/days';
import type { Listing } from '../shared/events';

export function calendarFile(event: Listing, origin?: string) {
  const { start, end, description, url } = calendarFields(event, origin);
  const date = (value: string) => event.allDay
    ? ICAL.Time.fromDateString(value)
    : ICAL.Time.fromJSDate(new Date(value), true);
  const calendar = new ICAL.Component('vcalendar');
  calendar.addPropertyWithValue('version', '2.0');
  calendar.addPropertyWithValue('prodid', '-//Third Spaece//Events//EN');
  // One entry per day. The first keeps the event's own ID, so a day added later doesn't duplicate it.
  const listed = eventDays(event);
  const days = listed.length ? listed : [{ start, end }];
  days.forEach(({ start, end }, i) => {
    const entry = new ICAL.Component('vevent');
    calendar.addSubcomponent(entry);
    entry.addPropertyWithValue('uid', event.id + (i ? '-day-' + (i + 1) : '') + '@thirdspaece.com');
    entry.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true));
    entry.addPropertyWithValue('dtstart', date(start));
    if (end !== start) entry.addPropertyWithValue('dtend', date(end));
    entry.addPropertyWithValue('summary', event.title + (days.length > 1 ? ` (Day ${i + 1} of ${days.length})` : ''));
    entry.addPropertyWithValue('location', event.location);
    entry.addPropertyWithValue('description', description);
    entry.addPropertyWithValue('url', url);
    for (const minutes of event.reminders ?? []) {
      const alarm = new ICAL.Component('valarm');
      alarm.addPropertyWithValue('action', 'DISPLAY');
      alarm.addPropertyWithValue('description', event.title);
      const trigger = new ICAL.Property('trigger');
      trigger.resetType('duration');
      trigger.setValue(ICAL.Duration.fromSeconds(-minutes * 60));
      alarm.addProperty(trigger);
      entry.addSubcomponent(alarm);
    }
  });
  return calendar.toString() + '\r\n';
}
