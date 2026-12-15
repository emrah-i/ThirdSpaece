import { createSignal, For, onMount, Show } from 'solid-js';
import site from '../content/site.json';
import type { EventPageData, Listing } from '../shared/events';
import { Icon } from './Icon';
import { Photo } from './Media';

export function eventPhoto(title: string) {
  if (/coffee|caf[eé]|brunch/i.test(title)) return 'cafe-friends';
  if (/hack|cod(e|ing)/i.test(title)) return 'hackathon';
  if (/workshop|class/i.test(title)) return 'workshop';
  if (/career|fair|mentor/i.test(title)) return 'career-chat';
  if (/chat|talk|speaker|panel/i.test(title)) return 'fireside-chat';
  if (/social|outdoor|sunset/i.test(title)) return 'string-lights';
  return 'networking-night';
}

export function EventInfo(props: { event: Listing; hideTime?: boolean }) {
  const date = () => new Date(props.event.start);
  const day = () => date().toLocaleDateString('en-US', {
    weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZone: props.event.timeZone,
  });
  const time = () => props.event.allDay || props.hideTime ? '' : date().toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', timeZone: props.event.timeZone, timeZoneName: 'short',
  });
  return <div class="event-info">
    <p><Icon name="time"/><time datetime={props.event.start}>{day()}{time() && ' · ' + time()}</time></p>
    <Show when={props.event.location}><p><Icon name="location"/>{props.event.location}</p></Show>
  </div>;
}

export function EventDetails() {
  const [data, setData] = createSignal<EventPageData>();
  onMount(() => {
    const value = document.getElementById('event-page-data')?.textContent;
    setData(value ? JSON.parse(value) as EventPageData : { status: 'missing' });
  });
  const detail = () => {
    const page = data();
    return page?.status === 'ready' ? page : undefined;
  };
  return <section class="inner atmosphere atmosphere-subtle">
    <div class="shell">
      <a href="/events" class="text-link event-back"><Icon name="arrow-left"/><span class="link-label">Back to Events</span></a>
      <Show when={detail()} keyed fallback={
        <div class="event-detail-state" role="status">
          <h1>{data()?.status === 'unavailable' ? 'Event Unavailable' : data() ? 'Event Not Found' : 'Event Details'}</h1>
          <Show when={data()?.status === 'unavailable'}>
            <p class="lead">The calendar is temporarily unavailable. Please try again shortly.</p>
          </Show>
          <Show when={data()?.status === 'missing'}>
            <p class="lead">This event is no longer listed. Browse the calendar to find another gathering.</p>
          </Show>
          <noscript>Enable JavaScript to see the event details, or go back to the calendar.</noscript>
        </div>
      }>
        {page => {
          const event = page.event;
          const sample = page.sample ? event.sampleDetails : undefined;
          const date = new Date(event.start);
          const day = new Intl.DateTimeFormat('en-US', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: event.timeZone,
          });
          const clock = new Intl.DateTimeFormat('en-US', {
            hour: 'numeric', minute: '2-digit', timeZone: event.timeZone, timeZoneName: 'short',
          });
          const lumaUrl = page.sample ? '' : event.url || (!page.past && site.calendarUrl) || '';
          const lumaLabel = page.past ? 'View on Luma' : event.url ? 'Register on Luma' : 'Open Luma Calendar';

          return <article class="event-detail">
            <div class="event-detail-body">
              <header class="event-detail-heading">
                <p class="eyebrow">
                  <span>{page.past ? 'Past Event' : 'Upcoming Event'}</span>
                  <Show when={page.sample}><span aria-hidden="true">·</span><span class="event-sample-label">Sample Event</span></Show>
                </p>
                <h1>{event.title}</h1>
                <Show when={event.description}><p class="event-description">{event.description}</p></Show>
              </header>
              <div class="event-detail-facts">
                <section class="event-fact">
                  <h2>Date and Time</h2>
                  <time datetime={event.start}>
                    <span>{day.format(date)}</span>
                    <Show when={!event.allDay}><span class="event-fact-time">{clock.format(date)}</span></Show>
                  </time>
                </section>
                <Show when={event.location}>
                  <section class="event-fact">
                    <h2>Location</h2>
                    <p>{event.location}</p>
                  </section>
                </Show>
                <Show when={page.past || lumaUrl}>
                  <section class="event-detail-panel event-registration">
                    <h2>{page.past ? 'This Event Has Ended' : 'Registration'}</h2>
                    <Show when={lumaUrl}>
                      <a class="button" href={lumaUrl}>{lumaLabel} <Icon name="external-link"/></a>
                    </Show>
                  </section>
                </Show>
              </div>
              <Show when={sample}>{example => <>
                <section class="event-detail-panel">
                  <h2>Agenda</h2>
                  <ol class="event-agenda">
                    <For each={example().agenda}>{([minutes, activity]) => {
                      const starts = new Date(date.getTime() + minutes * 60000);
                      return <li><time datetime={starts.toISOString()}>{clock.format(starts)}</time><span>{activity}</span></li>;
                    }}</For>
                  </ol>
                </section>
                <section class="event-recap">
                  <h2>Event Recap</h2>
                  <p>{example().recap}</p>
                </section>
              </>}</Show>
            </div>
            <div class="event-detail-media">
              <Photo name={sample?.photo ?? eventPhoto(event.title)} class="event-detail-photo"
                sizes="(min-width: 1184px) 420px, (min-width: 768px) 37vw, (min-width: 480px) 440px, 90vw" eager decorative/>
              <Show when={sample}>{example =>
                <section class="event-detail-panel event-host">
                  <h2>Hosted By</h2>
                  <p>{example().host}</p>
                </section>
              }</Show>
            </div>
            <Show when={sample}>{example =>
              <section class="event-detail-panel event-partners">
                <h2>Event Partners</h2>
                <p>{example().partner} · Venue Partner</p>
              </section>
            }</Show>
          </article>;
        }}
      </Show>
    </div>
  </section>;
}
