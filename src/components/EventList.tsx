import { createSignal, For, onMount, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { Photo } from './Media';
import { Icon } from './Icon';
import { EventInfo, eventPhoto } from './EventDetails';
import type { Feed, Listing } from '../shared/events';
import site from '../content/site.json';

function EventCard(props: {
  event: Listing;
  poster?: boolean;
  past?: boolean;
}) {
  const event = props.event;
  const date = new Date(event.start);
  const localDate = (format: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-US', { ...format, timeZone: event.timeZone });
  const detailUrl = '/events/' + event.id;
  const linkLabel = `View Details for ${event.title}`;
  return <Dynamic component={props.poster ? 'article' : 'a'} class="event-card"
    href={props.poster ? undefined : detailUrl} aria-label={props.poster ? undefined : linkLabel}>
    <div class="date-badge" aria-hidden="true">
      <span>{localDate({ month: 'short' })}</span>{localDate({ day: 'numeric' })}
    </div>
    <Show when={props.poster}>
      <Photo name={event.photo ?? eventPhoto(event.title)} sizes="(min-width: 768px) 33vw, 90vw" decorative/>
    </Show>
    <div class="event-copy">
      <h3>{event.title}</h3>
      <EventInfo event={event} hideTime={props.past}/>
    </div>
    <div class="event-action">
      <Show when={props.poster} fallback={<span class="row-action" aria-hidden="true">View <Icon name="arrow-right"/></span>}>
        <a class="button w-full" aria-label={linkLabel} href={detailUrl}>
          View Details <Icon name="arrow-right"/>
        </a>
      </Show>
    </div>
  </Dynamic>;
}

export function EventList(props: { preview?: boolean }) {
  const [feed, setFeed] = createSignal<Feed>();

  onMount(async () => {
    try {
      const res = await fetch(props.preview ? '/api/events' : '/api/events?include=past', { signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error();
      const data: Feed = await res.json();
      if (!Array.isArray(data.events)) throw new Error();
      // Keep a visible FAQ deep link in place when the posters expand above it.
      const faq = props.preview && location.hash === '#faqs' && document.getElementById('faqs');
      const top = faq && faq.getBoundingClientRect().top;
      setFeed(data);
      if (faq && typeof top === 'number' && top >= 0 && top < innerHeight) {
        window.scrollBy({ top: faq.getBoundingClientRect().top - top, behavior: 'instant' });
      }
    } catch { setFeed({ events: [], unavailable: true }); }
  });
  const events = () => feed()?.events.slice(0, props.preview ? 3 : undefined);
  const past = () => props.preview ? [] : feed()?.pastEvents ?? [];

  return <div aria-busy={!feed()}>
    <div aria-live="polite">
      <Show when={!props.preview}><h2 class="mb-4">Upcoming Events</h2></Show>
      <Show when={events()?.length} fallback={
        <Show when={props.preview || feed()} fallback={
          <>
            <span class="sr-only">Checking the Calendar…</span>
            <div class="calendar calendar-skeleton" aria-hidden="true">
              <For each={[1, 2, 3, 4]}>{() => <div class="event-card">
                <span class="date-badge"/>
                <div class="event-copy"><span/><span/><span/></div>
                <span/>
              </div>}</For>
            </div>
          </>
        }>
          <div class="empty-calendar">
            <div>
              <h3>{!feed() ? 'Checking the Calendar…' : feed()?.unavailable ? 'We Couldn’t Load the Calendar' : 'There are no upcoming events.'}</h3>
              <Show when={feed()}>
                <p>{feed()?.unavailable ? 'Please try again shortly.' : 'Check back soon for the next gathering.'}</p>
              </Show>
            </div>
            <Show when={site.calendarUrl}><a class="button" href={site.calendarUrl}>Open Luma</a></Show>
          </div>
        </Show>
      }>
        <div class={props.preview ? 'cards' : 'calendar'}>
          <For each={events()}>{event =>
            <EventCard event={event} poster={props.preview}/>
          }</For>
          <For each={props.preview ? [1, 2, 3].slice(events()?.length) : []}>{() =>
            <div class="event-card coming-soon"><h3>Coming Soon</h3></div>
          }</For>
        </div>
      </Show>
    </div>
    <Show when={past().length}>
      <section class="event-archive" aria-labelledby="past-heading">
        <h2 id="past-heading">Past Events</h2>
        <div class="calendar past-calendar">
          <For each={past()}>{event => <EventCard event={event} past/>}</For>
        </div>
      </section>
    </Show>
    <noscript>Enable JavaScript for the live calendar. <Show when={site.calendarUrl}><a href={site.calendarUrl}>View Events on Luma.</a></Show></noscript>
  </div>;
}
