import { createSignal, For, onMount, Show } from 'solid-js';
import { locationQuery, selectedLocations, eventPageFromFeed, type EventPageData, type Feed, type Listing, type Organization } from '../shared/events';
import { calendarLinks, mapLinks } from '../shared/calendar';
import { EventMenu } from './EventMenu';
import { Icon } from './Icon';
import { EventLink } from './EventLink';
import { EventPoster } from './EventPoster';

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

function Organizations(props: { items: Organization[] }) {
  return <ul class="event-organizations">
    <For each={props.items}>{(company, index) => {
      const initials = company.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
      return <li>
        <a href={company.socialUrl?.startsWith('https://') ? company.socialUrl : undefined}
          target="_blank" rel="noopener noreferrer">
          <Show when={company.logo} fallback={<span class="monogram" aria-hidden="true">{initials}</span>}>
            <img src={company.logo} width="32" height="32" alt="" loading="lazy"/>
          </Show>
          <span>{company.name}</span>
        </a>
        <Show when={index() < props.items.length - 1}>
          <span class="org-separator" aria-hidden="true">,</span>
        </Show>
      </li>;
    }}</For>
  </ul>;
}

export function EventDetails(props: { preview?: Listing }) {
  const [back, setBack] = createSignal('/events');
  function returnToCalendar(e: MouseEvent) {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !document.referrer || history.length < 2) return;
    const previous = new URL(document.referrer);
    if (previous.origin === location.origin && previous.pathname === '/events') {
      e.preventDefault();
      history.back();
    }
  }
  const preview = props.preview;
  const [data, setData] = createSignal<EventPageData | undefined>(preview && {
    status: 'ready', event: preview, past: !!preview.end && Date.parse(preview.end) <= Date.now(),
  });
  onMount(async () => {
    if (preview) return;
    setBack('/events' + locationQuery(selectedLocations()));
    const value = document.getElementById('event-page-data')?.textContent;
    if (value) {
      setData(JSON.parse(value) as EventPageData);
      return;
    }
    const id = location.pathname.split('/')[2];
    if (!import.meta.env.DEV || !id) {
      setData({ status: 'missing' });
      return;
    }

    try {
      const response = await fetch('/api/events?include=past', { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error();
      const page = eventPageFromFeed(await response.json() as Feed, id);
      setData(page);
      if (page.status === 'ready') document.title = page.event.title + ' | Third Spæce';
    } catch {
      setData({ status: 'unavailable' });
    }
  });
  const detail = () => {
    const page = data();
    return page?.status === 'ready' ? page : undefined;
  };
  return <section class="inner">
    <div class="shell">
      <div class="event-actions">
        <a href={back()} onClick={returnToCalendar} class="text-link event-back"><Icon name="arrow-left"/><span class="link-label">Back to Events</span></a>
        <Show when={detail()} keyed>{page => {
          const href = page.event.url;
          const luma = /^https:\/\/(www\.)?(luma\.com|lu\.ma)(?:[/?#]|$)/i.test(href);
          const share = <EventLink id={page.event.id} title={page.event.title} disabled={!!preview}/>;
          return <Show when={!page.past && !page.event.registrationClosed && href} fallback={share}>
            <div class="registration-bar">
              {share}
              <a class="button luma-action" href={href} target={luma ? '_blank' : undefined} rel={luma ? 'noopener noreferrer' : undefined}>
                {luma ? 'Register on Luma' : 'Register'} <Icon name="external-link"/>
              </a>
            </div>
          </Show>;
        }}</Show>
      </div>
      <Show when={detail()} keyed fallback={
        <div class="event-detail-state title-glow" role="status">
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
          const closed = page.past || event.registrationClosed;
          const summary = event.summary || event.description;
          const story = page.past && event.recap ? event.recap : event.summary && event.description;
          const date = new Date(event.start);
          const day = new Intl.DateTimeFormat('en-US', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: event.timeZone,
          });
          const clock = new Intl.DateTimeFormat('en-US', {
            hour: 'numeric', minute: '2-digit', timeZone: event.timeZone, timeZoneName: 'short',
          });
          const physical = !event.locationHidden && event.location?.trim() && !/^(https?:|online\b|virtual\b|zoom\b|tbd\b|to be announced|location hidden)/i.test(event.location.trim());

          return <article class="event-detail">
            <div class="event-detail-body">
              <header class="event-detail-heading title-glow">
                <h1>{event.title}</h1>
                <Show when={summary}><p class="event-description">{summary}</p></Show>
              </header>
              <section class="event-detail-panel event-detail-facts">
                <header class="event-facts-header">
                  <h2>Event Details</h2>
                  <Show when={closed}><p>Registration has ended</p></Show>
                </header>
                <section class="event-fact">
                  <header>
                    <h3>Date and Time</h3>
                    <Show when={!page.past && event.start}>
                      <EventMenu label="Add to Calendar" links={calendarLinks(event)}/>
                    </Show>
                  </header>
                  <Show when={event.start} fallback={<p>Date to be announced</p>}>
                    <time datetime={event.start}>
                      <span>{day.format(date)}</span>
                      <Show when={!event.allDay}><span class="event-fact-time">{clock.format(date)}</span></Show>
                    </time>
                  </Show>
                </section>
                <Show when={event.location}>
                  <section class="event-fact">
                    <header>
                      <h3>Location</h3>
                      <Show when={physical}>
                        <EventMenu label="View on Map" links={mapLinks(event.location)}/>
                      </Show>
                    </header>
                    <p>{event.location}</p>
                  </section>
                </Show>
                <Show when={event.vendors?.length}>
                  <section class="event-fact">
                    <h3>Vendors</h3>
                    <Organizations items={event.vendors!}/>
                  </section>
                </Show>
              </section>
              <Show when={!page.past && event.whatToExpect?.trim()}>
                <section class="event-detail-panel">
                  <h2>What to Expect</h2>
                  <p class="whitespace-pre-wrap wrap-anywhere">{event.whatToExpect}</p>
                </section>
              </Show>
              <Show when={event.start && event.agenda?.length}>
                <section class="event-detail-panel">
                  <h2>Agenda</h2>
                  <ol class="event-agenda">
                    <For each={event.agenda}>{([minutes, activity, notes]) => {
                      const starts = new Date(date.getTime() + minutes * 60000);
                      return <li>
                        <time datetime={starts.toISOString()}>{clock.format(starts)}</time>
                        <div>{activity}<Show when={notes}><p>{notes}</p></Show></div>
                      </li>;
                    }}</For>
                  </ol>
                </section>
              </Show>
              <Show when={story}>
                <section class="event-detail-panel event-recap">
                  <h2>{page.past ? 'Event Recap' : 'Event Description'}</h2>
                  <p>{story}</p>
                </section>
              </Show>
            </div>
            <div class="event-detail-media">
              <EventPoster event={event} detail/>
              <Show when={event.hosts?.length}>
                <section class="event-detail-panel event-host">
                  <h2>Hosted By</h2>
                  <Organizations items={event.hosts!}/>
                </section>
              </Show>
              <Show when={event.speakers?.length}>
                <section class="event-detail-panel event-speakers">
                  <h2>Speakers</h2>
                  <ul>
                    <For each={event.speakers}>{speaker => <li>
                      <div class="speaker-portrait">
                        <img src={speaker.portrait} alt="" width="52" height="52" loading="lazy"
                          style={{ "object-position": speaker.focus, "transform-origin": speaker.focus, scale: speaker.zoom }}/>
                      </div>
                      <div><h3>{speaker.name}</h3><p>{speaker.bio}</p></div>
                    </li>}</For>
                  </ul>
                </section>
              </Show>
            </div>
          </article>;
        }}
      </Show>
    </div>
  </section>;
}
