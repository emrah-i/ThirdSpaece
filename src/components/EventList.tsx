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
  openSample?: (event: Listing, trigger: HTMLButtonElement) => void;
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
      <Photo name={eventPhoto(event.title)} sizes="(min-width: 768px) 33vw, 90vw" decorative/>
    </Show>
    <div class="event-copy">
      <h3>{event.title}</h3>
      <EventInfo event={event} hideTime={props.past}/>
    </div>
    <div class="event-action">
      <Show when={props.poster} fallback={<span class="row-action" aria-hidden="true">View</span>}>
        <Show when={props.openSample} fallback={
          <a class="button w-full" aria-label={linkLabel} href={event.url || detailUrl}>
            View Details <Icon name={event.url ? 'external-link' : 'arrow-right'}/>
          </a>
        }>
          {open => <button type="button" class="button w-full" aria-label={linkLabel}
            aria-haspopup="dialog" onClick={e => open()(event, e.currentTarget)}>
            View Details <Icon name="arrow-right"/>
          </button>}
        </Show>
      </Show>
    </div>
  </Dynamic>;
}

export function EventList(props: { preview?: boolean }) {
  const [feed, setFeed] = createSignal<Feed>();
  const [sample, setSample] = createSignal<Listing>();
  let sampleDialog!: HTMLDialogElement;
  let returnFocus: HTMLButtonElement | undefined;

  function openSample(event: Listing, trigger: HTMLButtonElement) {
    returnFocus = trigger;
    setSample(event);
    sampleDialog.showModal();
  }

  onMount(async () => {
    try {
      const res = await fetch(props.preview ? '/api/events' : '/api/events?include=past', { signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error();
      const data: Feed = await res.json();
      if (!Array.isArray(data.events)) throw new Error();
      setFeed(data);
    } catch { setFeed({ events: [], unavailable: true }); }
  });
  const events = () => feed()?.events.slice(0, props.preview ? 3 : undefined);
  const past = () => props.preview ? [] : feed()?.pastEvents ?? [];
  const samplePreview = () => import.meta.env.MODE === 'local-preview' && props.preview && feed()?.preview;

  return <div aria-busy={!feed()}>
    <div aria-live="polite">
      <Show when={!props.preview}><h2 class="mb-4">Upcoming Events</h2></Show>
      <Show when={events()?.length} fallback={
        <div class="empty-calendar">
          <div>
            <h3>{!feed() ? 'Checking the Calendar…' : feed()?.unavailable ? 'We Couldn’t Load the Calendar.' : 'New Dates Are on the Way.'}</h3>
            <p>Join the email list to hear when the next gathering is announced.</p>
          </div>
          <div class="actions">
            <Show when={site.calendarUrl}><a class="button" href={site.calendarUrl}>Open Luma</a></Show>
            <a class="button" href={props.preview ? '#join' : '/#join'}>Get Event Updates</a>
          </div>
        </div>
      }>
        <div class={props.preview ? 'cards' : 'calendar'}>
          <For each={events()}>{event =>
            <EventCard event={event} poster={props.preview} openSample={samplePreview() ? openSample : undefined}/>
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
    {import.meta.env.MODE === 'local-preview' && <Show when={samplePreview()}>
      <dialog class="sample-dialog" ref={sampleDialog} aria-labelledby="sample-event-title"
        onClose={() => { setSample(undefined); returnFocus?.focus(); }}>
        <Show when={sample()} keyed>{event => <>
          <p class="eyebrow">{import.meta.env.MODE === 'local-preview' && 'Sample Event'}</p>
          <h2 id="sample-event-title">{event.title}</h2>
          <EventInfo event={event}/>
          <p class="mt-4">{import.meta.env.MODE === 'local-preview' && 'This example is for local preview only.'}</p>
        </>}</Show>
        <form method="dialog" class="mt-5"><button class="button" autofocus>Close</button></form>
      </dialog>
    </Show>}
    <noscript>Enable JavaScript for the live calendar. <Show when={site.calendarUrl}><a href={site.calendarUrl}>View Events on Luma.</a></Show></noscript>
  </div>;
}
