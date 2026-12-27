import { Icon } from '../components/Icon';
import { EventCard } from '../components/EventList';
import { areaLabel } from '../shared/admin';
import { socialLinksOf } from '../shared/socials';
import { For, createSignal, onMount, onCleanup, Show, type JSX } from 'solid-js';
import { Portal, render } from 'solid-js/web';
import { EventDetails } from '../components/EventDetails';
import type { AdminEvent, Workspace } from '../shared/admin';
import { isMainHost, withMainHost, type Listing } from '../shared/events';

export function previewListing(e: AdminEvent, workspace: Workspace): Listing {
  const place = e.venue_id ? workspace.venues.find((v) => v.id === e.venue_id)?.data : e.address;
  const address =
    place &&
    [
      place.name,
      place.street,
      place.suite,
      place.city,
      [place.state, place.zip].filter(Boolean).join(' '),
      place.country,
    ]
      .filter(Boolean)
      .join(', ');
  const profiles = (kind: 'hosts' | 'vendors' | 'speakers') =>
    e[kind].flatMap((id) => workspace[kind].find((row) => row.id === id)?.data ?? []);
  const venue = !e.area && !e.locationHidden && workspace.venues.find((v) => v.id === e.venue_id)?.data;
  return {
    id: e.id ?? 'preview',
    venue: venue ? {
      name: venue.name, bio: venue.bio, logo: venue.logo, focus: venue.focus, zoom: venue.zoom, fit: venue.fit, socialLinks: socialLinksOf(venue),
    } : null,
    title: e.title || 'Untitled event',
    start: e.start ?? '',
    end: e.end ?? undefined,
    allDay: e.allDay,
    days: e.days,
    timeZone: e.timeZone,
    url: /^https:\/\//i.test(e.url) ? e.url : '',
    registrationClosed: e.registrationClosed,
    locationHidden: e.locationHidden,
    slug: e.slug,
    crop: e.crop,
    gallery: e.gallery,
    location: e.area
      ? areaLabel(place) || (e.venue_id && !place && e.location) || 'Location hidden'
      : e.locationHidden
        ? e.label || 'Location hidden'
        // People without access to the venue still see the location as last saved.
        : address || (e.venue_id && e.location) || '',
    whatToExpect: e.whatToExpect,
    description: e.description,
    summary: e.summary ?? undefined,
    recap: e.recap ?? undefined,
    photo: (e.photo ?? undefined) as Listing['photo'],
    agenda: e.agenda?.map(([minutes, title, notes]) => [minutes, title, notes]),
    hosts: withMainHost(profiles('hosts'), workspace.hosts.find((row) => isMainHost(row.data))?.data),
    vendors: profiles('vendors'),
    collaborators: (e.collaborators ?? []).flatMap((id) => {
      const person = workspace.collaborators.find((row) => row.id === id);
      return person ? [{ ...person.data, role: e.collaboratorRoles[id]?.trim() }] : [];
    }),
    speakers: profiles('speakers') as Listing['speakers'],
  };
}

export function PreviewLink(props: { href: string }) {
  return <a class="admin-secondary" href={props.href}><Icon name="preview" /> Preview</a>;
}

/** Draws public components in their own page, with the site's styles. Links to other sites open in a new tab, and the rest are off. */
export function EventFrame(props: { ref?: (frame: HTMLIFrameElement) => void; escape: () => void; style?: JSX.CSSProperties; children: JSX.Element }) {
  let frame!: HTMLIFrameElement;
  onMount(() => {
    const doc = frame.contentDocument!;
    doc.documentElement.lang = 'en';
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      doc.head.appendChild(style.cloneNode(true));
    }
    const dispose = render(() => <main class="atmosphere full-grain">{props.children}</main>, doc.body);
    const external = (link: Element) => /^https:\/\//i.test(link.getAttribute('href') ?? '');
    const limitLinks = () => {
      for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        if (external(link)) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        } else {
          link.removeAttribute('href');
          // Links keep the pointer they have on the real page.
          link.style.cursor = 'pointer';
        }
      }
    };
    limitLinks();
    const links = new MutationObserver(limitLinks);
    links.observe(doc.body, { subtree: true, childList: true });
    doc.addEventListener('click', (e) => {
      const link = (e.target as Element).closest('a');
      if (link && !external(link)) e.preventDefault();
    });
    doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') props.escape();
    });
    onCleanup(() => {
      links.disconnect();
      dispose();
    });
  });
  return <iframe ref={(el) => { frame = el; props.ref?.(el); }} title="Event layout" style={props.style} />;
}

const views = ['Event Page', 'Homepage', 'Calendar'];

export function EventPreview(props: { event: Listing; close: () => void }) {
  return <Portal><PreviewDialog event={props.event} close={props.close}/></Portal>;
}

function PreviewDialog(props: { event: Listing; close: () => void }) {
  const params = new URLSearchParams(location.search);
  const [view, setView] = createSignal(views.find(name => name.toLowerCase() === params.get('view')) ?? views[0]);
  const [mobile, setMobile] = createSignal(params.has('device') ? params.get('device') === 'mobile' : matchMedia('(max-width: 767px)').matches);
  function remember() {
    params.set('view', view().toLowerCase());
    params.set('device', mobile() ? 'mobile' : 'desktop');
    history.replaceState(history.state, '', location.pathname + '?' + params);
  }
  const width = () => (mobile() ? 390 : 1440);
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const scale = () => Math.min(1, size().width / width()) || 1;
  let dialog!: HTMLDialogElement;
  let stage!: HTMLDivElement;
  let frame!: HTMLIFrameElement;
  onMount(() => {
    dialog.showModal();
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(stage);
    onCleanup(() => observer.disconnect());
  });
  return (
    <dialog class="event-preview" aria-label="Event preview" ref={dialog} onClose={props.close}>
      <div class="preview-tools">
        <div class="admin-switch" role="group" aria-label="Preview type">
          <For each={views}>
            {(name) => (
              <button
                aria-pressed={view() === name}
                onClick={() => {
                  setView(name);
                  remember();
                  frame.contentWindow?.scrollTo(0, 0);
                }}
              >
                {name}
              </button>
            )}
          </For>
        </div>
        <div class="admin-switch" role="group" aria-label="Preview size">
          <button aria-pressed={!mobile()} onClick={() => { setMobile(false); remember(); }}>
            Desktop
          </button>
          <button aria-pressed={mobile()} onClick={() => { setMobile(true); remember(); }}>
            Mobile
          </button>
        </div>
        <button class="admin-icon preview-close" aria-label="Close preview" onClick={() => dialog.close()}>
          <Icon name="close" />
        </button>
      </div>
      <div ref={stage} class="preview-stage">
        <EventFrame
          ref={(el) => { frame = el; }}
          escape={() => dialog.close()}
          style={{
            width: width() + 'px',
            height: size().height / scale() + 'px',
            transform: 'scale(' + scale() + ')',
          }}
        >
          <Show when={view() !== 'Event Page'} fallback={<EventDetails preview={props.event} />}>
            <div class="shell inner" inert>
              <div class={view() === 'Homepage' ? 'cards' : 'calendar'}>
                <Show
                  when={view() === 'Homepage'}
                  fallback={
                    <EventCard
                      event={props.event}
                      past={!!props.event.end && Date.parse(props.event.end) <= Date.now()}
                    />
                  }
                >
                  <EventCard event={props.event} poster next />
                </Show>
              </div>
            </div>
          </Show>
        </EventFrame>
      </div>
    </dialog>
  );
}
