import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { Icon } from '../components/Icon';
import { EventPoster } from '../components/EventPoster';
import type { AdminEvent, Workspace } from '../shared/admin';
import { dateRange, type StoredDay } from '../shared/days';
import { eventUrl, homepageSlots } from '../shared/events';
import { previewListing } from './EventPreview';
import { AdminDialog } from './Dialog';
import { SearchSelect } from './Fields';
import { api, eventDate } from './editor';
import { Message } from './Messages';

export function QRCode(props: { event: AdminEvent; scheduled: boolean; close: () => void }) {
  const [image, setImage] = createSignal('');
  const [svg, setSvg] = createSignal('');
  const [error, setError] = createSignal('');
  onMount(async () => {
    try {
      const qr = await import('qrcode');
      const url = eventUrl(props.event.slug!);
      const options = { width: 1200, margin: 4 };
      setImage(await qr.toDataURL(url, options));
      setSvg(
        'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(await qr.toString(url, { ...options, type: 'svg' }))
      );
    } catch {
      setError('Could not create QR code. Close and try again.');
    }
  });
  return (
    <AdminDialog title="Event QR Code" class="admin-qr-dialog" close={props.close}>
      <h3>{props.event.title}</h3>
      <Show when={props.scheduled}>
        <p>
          Link available after publication on {eventDate(props.event.publish_at!)} (your time).
        </p>
      </Show>
      <Show when={image() && svg()} fallback={<p>{error() || 'Creating QR code…'}</p>}>
        <img width="300" src={image()} alt="Event QR code" />
        <div class="admin-tools">
          <a class="admin-secondary" href={image()} download={props.event.slug + '.png'}>
            <Icon name="download" /> Download PNG
          </a>
          <a class="admin-secondary" href={svg()} download={props.event.slug + '.svg'}>
            <Icon name="download" /> Download SVG
          </a>
        </div>
      </Show>
    </AdminDialog>
  );
}

export function Featured(props: {
  workspace: Workspace;
  events: AdminEvent[];
  upcoming: (e: AdminEvent) => boolean;
  saved: (featured: Workspace['featured']) => void;
}) {
  const positions = [1, 2, 3];
  const [pending, setPending] = createSignal<(string | null)[]>();
  const [message, setMessage] = createSignal('');
  const [error, setError] = createSignal('');
  const pins = createMemo(
    () =>
      pending() ??
      positions.map((position) => {
        const pin = props.workspace.featured.find((p) => p.position === position);
        return props.events.find((e) => e.id === pin?.event_id)?.id ?? null;
      })
  );
  const live = createMemo(() =>
    homepageSlots(
      props.events.filter(props.upcoming).map((e) => {
        const position = pins().indexOf(e.id!) + 1;
        return { ...previewListing(e, props.workspace), featured: position ? { position } : null };
      })
    )
  );
  async function choose(index: number, id: string | null) {
    if (pending()) return;
    const next = [...pins()];
    const other = id ? next.indexOf(id) : -1;
    if (other !== -1) next[other] = next[index];
    next[index] = id;
    setPending(next);
    setError('');
    setMessage('Saving…');
    try {
      await api('featured', next);
      props.saved(next.flatMap((event_id, i) => (event_id ? [{ position: i + 1, event_id }] : [])));
      setMessage('Saved');
    } catch (err) {
      setMessage('');
      setError((err as Error).message);
    } finally {
      setPending(undefined);
    }
  }
  const date = (event: { start: string | null; timeZone: string; days?: StoredDay[] | null }) =>
    dateRange(event) || new Date(event.start!).toLocaleDateString('en-US', { timeZone: event.timeZone, dateStyle: 'medium' });

  const options = createMemo(() => [
    { value: '', label: 'Automatic' },
    ...props.events.map((event) => ({
      value: event.id!,
      label: `${event.title} (${date(event)}${props.upcoming(event) ? '' : ', scheduled'})`,
    })),
  ]);

  return (
    <section class="feature-editor" aria-labelledby="featured-heading">
      <div class="admin-row">
        <h2 id="featured-heading">Featured Events</h2>
        <span role="status" class="feature-save">
          {message()}
        </span>
      </div>
      <Message tone="error" text={error()} close={() => setError('')} />
      <div class="admin-list">
        <For each={positions}>
          {(position) => {
            const i = position - 1;
            const scheduled = () => props.events.find((e) => e.id === pins()[i] && !props.upcoming(e));
            const item = createMemo(() => {
              const reserved = scheduled();
              return reserved ? previewListing(reserved, props.workspace) : live()[i];
            });
            return (
              <div class="admin-line feature-row">
                <span class="feature-position">{position}</span>
                <div class="calendar-thumb" aria-hidden="true">
                  <Show when={item()} keyed fallback={<Icon name="date" />}>
                    {(event) => <EventPoster event={event} />}
                  </Show>
                </div>
                <div class="admin-main">
                  <Show when={item()} keyed fallback={<p>No upcoming event</p>}>
                    {(event) => (
                      <>
                        <h3>{event.title}</h3>
                        <p>
                          {date(event)}
                          {scheduled() ? ' (scheduled)' : ''}
                        </p>
                        <Show when={scheduled()}>
                          <p>Until publication: {live()[i]?.title || 'Empty'}</p>
                        </Show>
                      </>
                    )}
                  </Show>
                </div>
                <SearchSelect
                  label={'Position ' + position}
                  listLabel="Events"
                  placeholder="Search upcoming events"
                  empty="No matching events."
                  options={options()}
                  value={pins()[i] || ''}
                  busy={!!pending()}
                  change={(id) => choose(i, id || null)}
                />
              </div>
            );
          }}
        </For>
      </div>
    </section>
  );
}
