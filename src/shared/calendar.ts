import { dayTimes, eventDays } from './days';
import { eventUrl, type Listing } from './events';

export function calendarFields(event: Listing, origin?: string) {
  const url = event.url || eventUrl(event.slug || event.id, origin);
  const description = [event.summary, event.description, url].filter(Boolean).join('\n\n');
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: event.timeZone });
  const date = (value: string) => event.allDay ? localDate.format(new Date(value)) : value;
  return { url, description, start: date(event.start), end: date(event.end || event.start) };
}

export function calendarLinks(event: Listing) {
  const { start, end, ...fields } = calendarFields(event);
  // These links can only add one entry, so the daily times go in its description.
  const schedule = eventDays(event).map(day => dayTimes(day, event.timeZone)).join('\n');
  const description = [schedule, fields.description].filter(Boolean).join('\n\n');
  const google = new URLSearchParams({
    action: 'TEMPLATE', text: event.title, location: event.location, details: description,
    dates: [start, end].map(value => value.replace(/[-:]|\.\d{3}/g, '')).join('/'), ctz: event.timeZone,
  });
  const outlook = new URLSearchParams({
    path: '/calendar/action/compose', rru: 'addevent', subject: event.title, location: event.location,
    body: description, startdt: start, enddt: end, allday: String(event.allDay),
  });
  return [
    { label: 'Google Calendar', href: 'https://calendar.google.com/calendar/render?' + google },
    { label: 'Outlook Calendar', href: 'https://outlook.live.com/calendar/0/deeplink/compose?' + outlook },
    { label: 'Apple Calendar / Download .ics', href: '/api/events/' + (event.slug || event.id) + '/calendar.ics', download: true },
  ];
}

export function mapLinks(location: string) {
  const destination = encodeURIComponent(location.trim());
  return [
    { label: 'Google Maps', href: 'https://www.google.com/maps/search/?api=1&query=' + destination },
    { label: 'Apple Maps', href: 'https://maps.apple.com/?q=' + destination },
  ];
}
