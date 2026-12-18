import { createSignal, onMount, onCleanup, Show } from 'solid-js';
import { Portal, render } from 'solid-js/web';
import { EventDetails } from '../components/EventDetails';
import type { AdminEvent, Workspace } from '../shared/admin';
import type { Listing } from '../shared/events';

function previewListing(e: AdminEvent, workspace: Workspace): Listing {
  const place = e.venue_id ? workspace.venues.find(v => v.id === e.venue_id)?.data : e.address;
  const address = place && [place.name, place.street, place.suite, place.city,
    [place.state, place.zip].filter(Boolean).join(' '), place.country].filter(Boolean).join(', ');
  const profiles = (kind: 'hosts' | 'vendors' | 'speakers') =>
    e[kind].flatMap(id => workspace[kind].find(row => row.id === id)?.data ?? []);
  return {
    id: e.id ?? 'preview', title: e.title || 'Untitled event', start: e.start ?? '', end: e.end ?? undefined,
    allDay: e.allDay, timeZone: e.timeZone, url: /^https:\/\//i.test(e.url) ? e.url : '',
    registrationClosed: e.registrationClosed, locationHidden: e.locationHidden,
    location: e.locationHidden ? e.label || 'Location hidden' : address || '',
    whatToExpect: e.whatToExpect,
    description: e.description, summary: e.summary ?? undefined, recap: e.recap ?? undefined,
    photo: (e.photo ?? undefined) as Listing['photo'],
    agenda: e.agenda?.map(([minutes, title, notes]) => [minutes, title, notes]),
    hosts: profiles('hosts'), vendors: profiles('vendors'),
    speakers: profiles('speakers') as Listing['speakers'],
  };
}

export function EventPreview(props: { event: () => AdminEvent; workspace: Workspace }) {
  const [listing, setListing] = createSignal<Listing>();
  const [error, setError] = createSignal('');
  function open() {
    setError('');
    try {
      setListing(previewListing(props.event(), props.workspace));
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return <>
    <button type="button" class="admin-secondary" onClick={open}>Preview</button>
    <Show when={error()}><p role="alert">{error()}</p></Show>
    <Show when={listing()} keyed>{event => <Portal>
      <PreviewDialog event={event} close={() => setListing(undefined)} />
    </Portal>}</Show>
  </>;
}

function PreviewDialog(props: { event: Listing; close: () => void }) {
  const [mobile, setMobile] = createSignal(matchMedia('(max-width: 767px)').matches);
  const width = () => mobile() ? 390 : 1440;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  const scale = () => Math.min(1, size().width / width()) || 1;
  let dialog!: HTMLDialogElement;
  let stage!: HTMLDivElement;
  let frame!: HTMLIFrameElement;
  onMount(() => {
    dialog.showModal();
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(stage);
    const doc = frame.contentDocument!;
    doc.documentElement.lang = 'en';
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      doc.head.appendChild(style.cloneNode(true));
    }
    const dispose = render(() => <main class="atmosphere full-grain">
      <EventDetails preview={props.event}/>
    </main>, doc.body);
    for (const link of doc.querySelectorAll('a')) link.removeAttribute('href');
    doc.addEventListener('keydown', e => {
      if (e.key === 'Escape') dialog.close();
    });
    onCleanup(() => {
      observer.disconnect();
      dispose();
    });
  });
  return <dialog class="event-preview" aria-label="Event preview" ref={dialog} onClose={props.close}>
    <div class="preview-tools">
      <strong>Preview · Links disabled</strong>
      <div role="group" aria-label="Preview size">
        <button aria-pressed={!mobile()} onClick={() => setMobile(false)}>Desktop</button>
        <button aria-pressed={mobile()} onClick={() => setMobile(true)}>Mobile</button>
      </div>
      <button class="button" onClick={() => dialog.close()}>Close preview</button>
    </div>
    <div ref={stage} class="preview-stage">
      <iframe ref={frame} title="Event layout" style={{
        width: width() + 'px', height: size().height / scale() + 'px', transform: 'scale(' + scale() + ')',
      }}/>
    </div>
  </dialog>;
}
