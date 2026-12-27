import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { EventPoster } from './EventPoster';
import { Icon } from './Icon';
import { EventInfo } from './EventDetails';
import { homepageEvents, regions, selectedLocations, locationQuery, type Feed, type Listing } from '../shared/events';
import site from '../content/site.json';

function eventState(location: string) {
  const parts = location.toLowerCase().split(',').map(part => part.trim().replace(/\s+\d{5}(-\d{4})?$/, ''));
  for (const part of parts.reverse()) {
    if (part === 'district of columbia' || part === 'd.c.') return 'DC';
    for (const [code, name] of Object.entries(regions)) {
      if (part === code.toLowerCase() || part === name.toLowerCase()) return code;
    }
  }
  return '';
}

export function EventCard(props: {
  event: Listing;
  poster?: boolean;
  past?: boolean;
  next?: boolean;
  query?: string;
}) {
  const event = props.event;
  const date = event.start ? new Date(event.start) : null;
  const localDate = (format: Intl.DateTimeFormatOptions) => date?.toLocaleDateString('en-US', { ...format, timeZone: event.timeZone });
  const detailUrl = () => '/events/' + (event.slug || event.id) + (props.query ?? '');
  const linkLabel = `View Details for ${event.title}`;
  return <a class="event-card" href={detailUrl()} aria-label={linkLabel}>
    <Show when={props.poster}><EventPoster event={event}/></Show>
    <div class="date-badge" aria-hidden="true">
      <span>{localDate({ month: 'short' })}</span>{localDate({ day: 'numeric' })}
    </div>
    <Show when={!props.poster}><div class="calendar-thumb"><EventPoster event={event}/></div></Show>
    <Show when={props.next}><span class="next-event-label">Up Next</span></Show>
    <div class="event-copy">
      <h3>{event.title}</h3>
      <EventInfo event={event} hideTime={props.past}/>
    </div>
    <div class="event-action">
      <Show when={props.poster} fallback={<span class="row-action" aria-hidden="true"><span class="link-label">View</span> <Icon name="arrow-right"/></span>}>
        <span class="button w-full">
          View Details <Icon name="arrow-right"/>
        </span>
      </Show>
    </div>
  </a>;
}

export function EventList(props: { preview?: boolean }) {
  const [feed, setFeed] = createSignal<Feed>();

  let timeout: number;
  function reset() {
    clearTimeout(timeout);
    document.documentElement.classList.remove('opening-event');
  }
  onMount(() => {
    window.addEventListener('pageshow', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('keydown', cancel);
    function cancel(e: KeyboardEvent) { if (e.key === 'Escape') reset(); }
    onCleanup(() => {
      reset();
      window.removeEventListener('pageshow', reset);
      window.removeEventListener('pagehide', reset);
      window.removeEventListener('keydown', cancel);
    });
  });

  function rememberRow(e: MouseEvent) {
    if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const row = e.target instanceof Element && e.target.closest<HTMLAnchorElement>('a.event-card');
    if (!row) return;
    document.documentElement.classList.add('opening-event');
    clearTimeout(timeout);
    timeout = window.setTimeout(reset, 12000);
    if (props.preview) return;
    const calendar = { path: row.pathname, top: row.getBoundingClientRect().top, y: scrollY, shown: shown() };
    history.replaceState({ ...history.state, calendar }, '');
  }

  async function loadEvents() {
    setFeed(undefined);
    try {
      const res = await fetch(props.preview ? '/api/events' : '/api/events?include=past', { signal: AbortSignal.timeout(9000) });
      if (!res.ok) throw new Error();
      const data: Feed = await res.json();
      if (!Array.isArray(data.events)) throw new Error();
      // Keep a visible FAQ deep link in place when the posters expand above it.
      const faq = props.preview && location.hash === '#faqs' && document.getElementById('faqs');
      const top = faq && faq.getBoundingClientRect().top;
      const position = !props.preview && history.state?.calendar;
      if (position) {
        // Newer events can push the clicked one past the rows that were open.
        const index = data.pastEvents?.filter(matches).findIndex(event => '/events/' + (event.slug || event.id) === position.path) ?? -1;
        setShown(Math.max(step, position.shown ?? 0, Math.ceil((index + 1) / step) * step));
      }
      setFeed(data);
      if (position && !data.unavailable) {
        // Wait for the rows to take their final height before restoring the clicked event.
        await document.fonts.ready;
        if (!history.state?.calendar) return;
        const row = Array.from(results.querySelectorAll<HTMLAnchorElement>('a.event-card')).find(a => a.pathname === position.path);
        window.scrollTo({ top: row ? scrollY + row.getBoundingClientRect().top - position.top : position.y, behavior: 'instant' });
        history.replaceState({ ...history.state, calendar: null }, '');
      }
      if (faq && typeof top === 'number' && top >= 0 && top < innerHeight) {
        window.scrollBy({ top: faq.getBoundingClientRect().top - top, behavior: 'instant' });
      }
    } catch { setFeed({ events: [], unavailable: true }); }
  }
  const [states, setStates] = createSignal<string[]>([]);
  onMount(() => {
    if (!props.preview) setStates(selectedLocations());
    void loadEvents();
  });
  const step = 3;
  const [shown, setShown] = createSignal(step);
  // While the archive closes, the rows stay until the animation ends.
  const [closing, setClosing] = createSignal(0);
  const expanded = () => shown() > step;
  let results!: HTMLDivElement;
  let extra!: HTMLDivElement;
  let anchor: ResizeObserver | undefined;
  onCleanup(() => anchor?.disconnect());
  function changeArchive(button: HTMLButtonElement) {
    anchor?.disconnect();
    setClosing(0);
    if (remaining()) return setShown(shown() + step);
    const top = button.getBoundingClientRect().top;
    setClosing(shown());
    setShown(step);
    // Keep the control under the pointer as the rows above it collapse.
    anchor = new ResizeObserver(() => {
      window.scrollBy({ top: button.getBoundingClientRect().top - top, behavior: 'instant' });
      if (!extra.offsetHeight) {
        anchor?.disconnect();
        setClosing(0);
      }
    });
    anchor.observe(extra);
  }
  let transition: Animation | undefined;
  function select(next: string[]) {
    anchor?.disconnect();
    setClosing(0);
    setShown(step);
    transition?.cancel();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      transition = results.animate({ opacity: [0.5, 1], transform: ['translateY(5px)', 'none'] }, 200);
    }
    setStates(next);
    history.replaceState({ ...history.state, calendar: null }, '', location.pathname + locationQuery(next) + location.hash);
  }
  const counts = createMemo(() => {
    const data = feed();
    if (!data || data.unavailable) return;
    const totals: Record<string, number> = { all: data.events.length };
    for (const event of data.events) {
      const state = eventState(event.location);
      totals[state] = (totals[state] ?? 0) + 1;
    }
    return totals;
  });
  const count = (key: string) => counts() ? ' (' + (counts()?.[key] ?? 0) + ')' : '';
  const matches = (event: Listing) => !states().length || states().includes(eventState(event.location));
  const events = () => props.preview ? feed() && homepageEvents(feed()!.events) : feed()?.events.filter(matches);
  const past = createMemo(() => props.preview ? [] : feed()?.pastEvents?.filter(matches) ?? []);
  const remaining = () => Math.max(0, past().length - shown());
  const pastCard = (event: Listing) => <EventCard event={event} query={locationQuery(states())} past/>;

  return <div aria-busy={!feed()}>
    <Show when={!props.preview}>
      <div class="location-filters" role="group" aria-label="Filter by location">
        <For each={Object.entries(regions)}>{([code, name]) =>
          <button aria-pressed={states().includes(code)} onClick={() => select(
            states().includes(code) ? states().filter(item => item !== code) : [...states(), code]
          )}>{name}{count(code)}</button>
        }</For>
        <button aria-pressed={!states().length} onClick={() => select([])}>All locations{count('all')}</button>
      </div>
    </Show>
    <div aria-live="polite" ref={results} onClick={rememberRow}>
      <Show when={!props.preview}><h2 class="mb-4">Upcoming Events</h2></Show>
      <Show when={events()?.length} fallback={
        <Show when={feed()} fallback={
          <>
            <span class="sr-only">Checking the Calendar…</span>
            <Show when={props.preview}>
              <div class="cards poster-skeleton calendar-skeleton" aria-hidden="true">
                <For each={[1,2,3]}>{() => <div><span/><span/><span/><span/><span/></div>}</For>
              </div>
            </Show>
            <Show when={!props.preview}>
            <div class="calendar calendar-skeleton" aria-hidden="true">
              <For each={[1, 2, 3, 4]}>{() => <div class="event-card">
                <span class="date-badge"/>
                <div class="event-copy"><span/><span/><span/></div>
                <span/>
              </div>}</For>
            </div>
            </Show>
          </>
        }>
          <div class="empty-calendar" classList={{ 'calendar-error': feed()?.unavailable }}>
            <div>
              <h3>{!feed() ? 'Checking the Calendar…' : feed()?.unavailable ? 'We Couldn’t Load the Calendar' : states().length ? 'No upcoming events in your selection.' : 'There are no upcoming events.'}</h3>
              <Show when={feed() && (!states().length || feed()?.unavailable)}>
                <p>{feed()?.unavailable ? 'Please try again shortly.' : 'Check back soon for the next gathering.'}</p>
              </Show>
            </div>
            <Show when={feed() && !feed()?.unavailable && states().length}>
              <button class="button" onClick={() => select([])}>Clear filters</button>
            </Show>
            <Show when={feed() && !feed()?.unavailable}>
              <a class="text-link" href="#newsletter"><span class="link-label">Get Event Updates</span> <Icon name="arrow-right"/></a>
            </Show>
            <Show when={feed()?.unavailable}>
              <button class="button" onClick={loadEvents}>Try Again</button>
            </Show>
            <Show when={site.calendarUrl}><a class="button" href={site.calendarUrl} target="_blank" rel="noopener noreferrer">Open Luma</a></Show>
          </div>
        </Show>
      }>
        <div class={props.preview ? 'cards' : 'calendar'}>
          <For each={events()}>{(event, index) =>
            <EventCard event={event} query={locationQuery(states())} poster={props.preview} next={props.preview && index() === 0}/>
          }</For>
          <For each={props.preview ? [1, 2, 3].slice(events()?.length) : []}>{() =>
            <div class="event-card coming-soon"><h3>Coming Soon</h3></div>
          }</For>
        </div>
      </Show>
      <Show when={past().length}>
        <section class="event-archive" aria-labelledby="past-heading">
          <h2 id="past-heading">Past Events</h2>
          <div class="calendar past-calendar">
            <For each={past().slice(0, step)}>{pastCard}</For>
            <Show when={past().length > step}>
              <div id="past-extra" ref={extra} aria-hidden={!expanded()} inert={!expanded()}>
                <div><For each={past().slice(step, closing() || shown())}>{pastCard}</For></div>
              </div>
              <button class="text-link calendar-link" aria-controls="past-extra" aria-expanded={!remaining()}
                onClick={e => changeArchive(e.currentTarget)}>
                {remaining() ? 'Show More (' + remaining() + ')' : 'Show Less'} <Icon name="chevron"/>
              </button>
            </Show>
          </div>
        </section>
      </Show>
    </div>
    <noscript>Enable JavaScript for the live calendar. <Show when={site.calendarUrl}><a href={site.calendarUrl} target="_blank" rel="noopener noreferrer">View Events on Luma.</a></Show></noscript>
  </div>;
}
