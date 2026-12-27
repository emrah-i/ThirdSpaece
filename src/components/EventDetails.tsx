import { createSignal, For, onMount, Show, type JSX } from 'solid-js';
import { dateRange, dayOf, eventDays } from '../shared/days';
import { isLumaUrl, locationQuery, selectedLocations, eventPageFromFeed, withMainHost, type EventPageData, type Feed, type Listing, type Organization } from '../shared/events';
import { calendarLinks, mapLinks } from '../shared/calendar';
import { EventMenu } from './EventMenu';
import { Icon } from './Icon';
import { EventLink } from './EventLink';
import { PosterDownload } from './PosterDownload';
import { PhotoMosaic } from './PhotoMosaic';
import { EventPoster } from './EventPoster';
import { Portrait } from './Portrait';
import { initials, ProfileModal, socialMenu, type Person } from './ProfileModal';

export function EventInfo(props: { event: Listing; hideTime?: boolean }) {
  const date = () => new Date(props.event.start);
  const day = () => !props.event.start ? 'Date pending' : dateRange(props.event) || date().toLocaleDateString('en-US', {
    weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZone: props.event.timeZone,
  });
  const time = () => !props.event.start || props.event.allDay || props.hideTime || eventDays(props.event).length ? '' : date().toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', timeZone: props.event.timeZone, timeZoneName: 'short',
  });
  return <div class="event-info">
    <p><Icon name="time"/><time datetime={props.event.start}>{day()}{time() && ' @ ' + time()}</time></p>
    <Show when={props.event.location}><p><Icon name="location"/>{props.event.location}</p></Show>
  </div>;
}

type OpenProfile = (person: Person, trigger: HTMLButtonElement) => void;

/** Opens the profile on click. Hovering previews the social links, if there are any. */
function PersonTarget(props: { person: Person; open: OpenProfile; heading?: boolean; children: JSX.Element }) {
  const open = (trigger: HTMLButtonElement) => props.open(props.person, trigger);
  const links = socialMenu(props.person);
  if (links.length) return <EventMenu heading={props.heading} links={links} select={open}>{props.children}</EventMenu>;
  const target = <button type="button" class="social-target" aria-haspopup="dialog" on:click={event => open(event.currentTarget)}>{props.children}</button>;
  return props.heading ? <h3>{target}</h3> : target;
}

function Organizations(props: { items: (Organization & { role?: string | null })[]; open: OpenProfile }) {
  return <ul class="event-organizations">
    <For each={props.items}>{(company, index) => <li>
      <PersonTarget person={company} open={props.open}>
        <Show when={company.logo} fallback={<span class="monogram" aria-hidden="true">{initials(company.name)}</span>}>
          <Portrait src={company.logo!} framing={company} size={32} lazy/>
        </Show>
        {/* The comma is part of the name's text, so it follows the last word when a long name wraps. */}
        <span>{company.name}{company.role && ` (${company.role})`}<Show when={index() < props.items.length - 1}>
          <span class="org-separator" aria-hidden="true">,</span>
        </Show></span>
      </PersonTarget>
    </li>}</For>
  </ul>;
}

/** The page's own layout classes with shapes inside, so widths, gaps and phone order always match the real page. */
function EventSkeleton() {
  const lines = (count: number) => <For each={Array.from({ length: count })}>{() => <span/>}</For>;
  return <div class="event-detail event-skeleton calendar-skeleton" aria-hidden="true">
    <div class="event-detail-body">
      <div class="event-detail-heading"><span class="skeleton-title"/>{lines(2)}</div>
      <div class="event-detail-panel event-detail-facts">
        <span class="skeleton-heading"/>
        {/* Date and time, location, vendors, collaborators. */}
        <For each={[3, 2, 2, 2]}>{count => <div class="event-fact">{lines(count)}</div>}</For>
      </div>
      <div class="event-detail-panel"><span class="skeleton-heading"/>{lines(2)}</div>
      <div class="event-detail-panel">
        <span class="skeleton-heading"/>
        <For each={[1, 2, 3]}>{() => <div class="skeleton-agenda">{lines(2)}</div>}</For>
      </div>
      <div class="event-detail-panel"><span class="skeleton-heading"/>{lines(4)}</div>
    </div>
    <div class="event-detail-media">
      <div class="event-poster-frame"><span class="skeleton-poster"/></div>
      <div class="event-detail-panel"><span class="skeleton-heading"/><div class="skeleton-person"><span/><div>{lines(1)}</div></div></div>
      <div class="event-detail-panel">
        <span class="skeleton-heading"/>
        <For each={[1, 2]}>{() => <div class="skeleton-person skeleton-speaker"><span/><div>{lines(2)}</div></div>}</For>
      </div>
    </div>
  </div>;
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
  const [profile, setProfile] = createSignal<{ person: Person }>();
  const openProfile: OpenProfile = (person, trigger) => {
    // Closing returns focus here. WebKit does not focus a clicked button by itself.
    trigger.focus({ preventScroll: true });
    setProfile({ person });
  };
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
      const response = await fetch('/api/events/' + encodeURIComponent(id), { signal: AbortSignal.timeout(9000) });
      if (!response.ok) throw new Error();
      const page = eventPageFromFeed(await response.json() as Feed, id);
      setData(page);
      if (page.status === 'ready') {
        document.title = page.event.title + ' | Third Spæce';
        // Vite serves the app shell directly, without the Worker's canonical redirect.
        if (page.event.slug && id !== page.event.slug)
          history.replaceState(history.state, '', '/events/' + page.event.slug + location.search + location.hash);
      }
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
        <Show when={!data()}><div class="registration-bar calendar-skeleton" aria-hidden="true"><span/><span/></div></Show>
        <Show when={detail()} keyed>{page => {
          const href = page.event.url;
          const luma = isLumaUrl(href);
          const share = <EventLink id={page.event.slug || page.event.id} event={page.event} past={page.past} disabled={!!preview}/>;
          const closed = page.past || page.event.registrationClosed;
          const label = luma || !href ? 'Register on Luma' : 'Register';
          return <Show when={closed || href} fallback={share}>
            <div class="registration-bar">
              {share}
              {closed ? (
                <button type="button" class="button luma-action" disabled title="Registration has ended">
                  {label} <Icon name="external-link"/>
                </button>
              ) : (
                <a class="button luma-action" href={href} target={luma ? '_blank' : undefined} rel={luma ? 'noopener noreferrer' : undefined}>
                  {label} <Icon name="external-link"/>
                </a>
              )}
            </div>
          </Show>;
        }}</Show>
      </div>
      <Show when={detail()} keyed fallback={
        <Show when={data()} fallback={<>
          <h1 class="sr-only">Event Details</h1>
          <p class="sr-only" role="status">Loading event…</p>
          {/* Shown by CSS, because Solid leaves the contents of noscript out of the built page. */}
          <p class="lead event-no-script">Enable JavaScript to see the event details, or go back to the calendar.</p>
          <EventSkeleton/>
        </>}>
          <div class="event-detail-state title-glow" role="status">
            <h1>{data()?.status === 'unavailable' ? 'Event Unavailable' : 'Event Not Found'}</h1>
            <p class="lead">{data()?.status === 'unavailable' ? 'The calendar is temporarily unavailable. Please try again shortly.'
              : 'This event is no longer listed. Browse the calendar to find another gathering.'}</p>
          </div>
        </Show>
      }>
        {page => {
          const event = page.event;
          const summary = event.summary || event.description;
          const story = page.past && event.recap ? event.recap : event.summary && event.description;
          const date = new Date(event.start);
          const day = new Intl.DateTimeFormat('en-US', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: event.timeZone,
          });
          const clock = new Intl.DateTimeFormat('en-US', {
            hour: 'numeric', minute: '2-digit', timeZone: event.timeZone, timeZoneName: 'short',
          });
          const hour = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: event.timeZone });
          const days = eventDays(event);
          const agenda = (items: Listing['agenda'] = []) => <ol class="event-agenda">
            <For each={items}>{([minutes, activity, notes]) => {
              const starts = new Date(date.getTime() + minutes * 60000);
              return <li>
                <time datetime={starts.toISOString()}>{clock.format(starts)}</time>
                <div>{activity}<Show when={notes}><p>{notes}</p></Show></div>
              </li>;
            }}</For>
          </ol>;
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
                </header>
                <section class="event-fact">
                  <header>
                    <h3>Date and Time</h3>
                    <Show when={!page.past && event.start}>
                      <EventMenu label="Add to Calendar" links={calendarLinks(event)}/>
                    </Show>
                  </header>
                  <Show when={event.start} fallback={<p>Date to be announced</p>}>
                    <Show when={days.length} fallback={
                      <time datetime={event.start}>
                        <span>{day.format(date)}</span>
                        <Show when={!event.allDay}><span class="event-fact-time">{clock.format(date)}</span></Show>
                      </time>
                    }>
                      <ol class="event-days">
                        <For each={days}>{item => <li>
                          <time datetime={item.start}>
                            <span>{day.format(new Date(item.start))}</span>
                            <span class="event-fact-time">{hour.format(new Date(item.start))} to {clock.format(new Date(item.end))}</span>
                          </time>
                        </li>}</For>
                      </ol>
                    </Show>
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
                    <Show when={event.venue && event.location.startsWith(event.venue.name) && event.venue}
                      fallback={<p>{event.location}</p>} keyed>
                      {venue => <div class="event-venue">
                        <PersonTarget person={venue} open={openProfile}>{venue.name}</PersonTarget>{event.location.slice(venue.name.length)}
                      </div>}
                    </Show>
                  </section>
                </Show>
                <section class="event-fact">
                  <h3>Vendors</h3>
                  <Show when={event.vendors?.length} fallback={<p>No vendors for this event</p>}>
                    <Organizations items={event.vendors!} open={openProfile}/>
                  </Show>
                </section>
                <section class="event-fact">
                  <h3>Collaborators</h3>
                  <Show when={event.collaborators?.length} fallback={<p>No collaborators for this event</p>}>
                    <Organizations items={event.collaborators!} open={openProfile}/>
                  </Show>
                </section>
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
                  <Show when={days.length} fallback={agenda(event.agenda)}>
                    <For each={days}>{(item, i) => {
                      const items = event.agenda!.filter(([minutes]) => dayOf(days, event.start, minutes) === i());
                      return <Show when={items.length}>
                        <h3 class="event-agenda-day">Day {i() + 1}: {day.format(new Date(item.start))}</h3>
                        {agenda(items)}
                      </Show>;
                    }}</For>
                  </Show>
                </section>
              </Show>
              <Show when={story}>
                <section class="event-detail-panel event-recap">
                  <h2>{page.past ? 'Event Recap' : 'Event Description'}</h2>
                  <p>{story}</p>
                </section>
              </Show>
              <Show when={(page.past || preview) && event.gallery?.length}>
                <section class="event-detail-panel"><h2>Event Photos</h2><PhotoMosaic photos={event.gallery!}/></section>
              </Show>
            </div>
            <div class="event-detail-media">
              <div class="event-poster-frame">
                <EventPoster event={event} detail/>
                <PosterDownload event={event}/>
              </div>
              <section class="event-detail-panel event-host">
                <h2>Hosted By</h2>
                <Organizations items={withMainHost(event.hosts)} open={openProfile}/>
              </section>
              <Show when={event.speakers?.length}>
                <section class="event-detail-panel event-speakers">
                  <h2>Speakers</h2>
                  <ul>
                    <For each={event.speakers}>{speaker => <li>
                      <Portrait src={speaker.portrait} framing={speaker} size={52} lazy/>
                      <div><PersonTarget person={speaker} open={openProfile} heading>{speaker.name}</PersonTarget><p>{speaker.bio}</p></div>
                    </li>}</For>
                  </ul>
                </section>
              </Show>
            </div>
          </article>;
        }}
      </Show>
    </div>
    <Show when={profile()} keyed>{current => <ProfileModal person={current.person}
      // The close event arrives late, when another profile may already be open.
      close={() => setProfile(open => open === current ? undefined : open)}/>}</Show>
  </section>;
}
