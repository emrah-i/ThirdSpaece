import { expect, it } from 'vitest';
import { calendarLinks } from '../src/shared/calendar';
import { calendarFile } from '../src/server/calendar';

it('keeps local all-day dates and exclusive ends across daylight saving changes', () => {
  const event = {
    id: 'spring', title: 'Art, music & coffee', location: 'DC', url: 'https://lu.ma/spring',
    start: '2026-03-08T05:00:00.000Z', end: '2026-03-09T04:00:00.000Z', timeZone: 'America/New_York', allDay: true,
  };
  const [google, outlook] = calendarLinks(event).map(link => new URL(link.href, event.url).searchParams);
  expect(google.get('dates')).toBe('20260308/20260309');
  expect(outlook.get('startdt')).toBe('2026-03-08');
  expect(outlook.get('allday')).toBe('true');
  const file = calendarFile(event);
  expect(file).toContain('DTSTART;VALUE=DATE:20260308');
  expect(file).toContain('DTEND;VALUE=DATE:20260309');
  expect(file).toContain('SUMMARY:Art\\, music & coffee');
});

it('adds one display alarm per reminder and none by default',()=>{
  const event = {id:'test',title:'Meetup',location:'DC',url:'',start:'2027-01-01T16:00:00Z',timeZone:'America/New_York',allDay:false};
  expect(calendarFile(event)).not.toContain('VALARM');
  const file = calendarFile({...event,reminders:[15,1440]});
  expect(file.match(/BEGIN:VALARM/g)).toHaveLength(2);
  expect(file).toContain('ACTION:DISPLAY');
  expect(file).toContain('TRIGGER:-PT15M');
  expect(file).toContain('TRIGGER:-P1D');
});

it('uses the reserved link for downloads and keeps the calendar UID stable', () => {
  const event = {id:'original', slug:'meetup-fa3902', title:'Meetup', location:'DC', url:'',
    start:'2027-01-01T16:00:00Z', timeZone:'America/New_York', allDay:false};
  expect(calendarLinks(event)[2].href).toBe('/api/events/meetup-fa3902/calendar.ics');
  const file = calendarFile(event);
  expect(file).toContain('URL:https://thirdspaece.com/events/meetup-fa3902');
  expect(file).toContain('UID:original@thirdspaece.com');
});

it('adds an entry for each day of a multi-day event', () => {
  const days = [{ start: '2027-05-16T14:00:00Z', end: '2027-05-16T20:00:00Z' }, { start: '2027-05-22T13:30:00Z', end: '2027-05-22T16:00:00Z' }];
  const event = { id: 'weekend', title: 'Weekend', location: 'DC', url: '', start: days[0].start, end: days[1].end, days, timeZone: 'America/New_York',
    allDay: false, reminders: [60], description: 'Join us' };
  const file = calendarFile(event);
  expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(file.match(/BEGIN:VALARM/g)).toHaveLength(2);
  for (const line of ['UID:weekend@', 'UID:weekend-day-2@', 'SUMMARY:Weekend (Day 1 of 2)', 'SUMMARY:Weekend (Day 2 of 2)',
    'DTSTART:20270516T140000Z', 'DTEND:20270516T200000Z', 'DTSTART:20270522T133000Z', 'DTEND:20270522T160000Z']) expect(file).toContain(line);
  const google = new URL(calendarLinks(event)[0].href).searchParams;
  expect(google.get('dates')).toBe('20270516T140000Z/20270522T160000Z');
  expect(google.get('details')).toMatch(/^Sun, May 16, 10:00 AM to 4:00 PM\nSat, May 22, 9:30 AM to 12:00 PM\n\nJoin us/);
});
