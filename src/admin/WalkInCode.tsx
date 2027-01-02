import { createSignal, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { Icon } from '../components/Icon';
import type { AdminEvent } from '../shared/admin';
import { AdminDialog } from './Dialog';
import { api } from './editor';

/**
 * The QR code for guests without a ticket, as a page to print. Only the live website creates it. Everywhere else, the
 * Check-In app included, it can only be viewed and printed.
 */
export function WalkInCode(props: { event: AdminEvent; mayCreate: boolean; close: () => void }) {
  const path = 'events/' + props.event.id + '/attendance/walk-in-code';
  const [saved, setSaved] = createSignal<{ link: string | null; create: boolean }>();
  const [image, setImage] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  async function load(create: boolean) {
    setBusy(true);
    setError('');
    try {
      const next = await api<{ link: string | null; create: boolean }>(path, create ? {} : undefined);
      if (next.link) setImage(await (await import('qrcode')).toDataURL(next.link, { width: 1200, margin: 0 }));
      setSaved(next);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  onMount(() => void load(false));

  const Poster = () => <div class="walk-in-poster">
    <img src="/brand/wide.svg" alt="Third Spæce" />
    <strong>No Ticket? Check In Here</strong>
    <span>{props.event.title}</span>
    <img class="walk-in-code" src={image()} alt="QR code for this event’s walk-in page" />
    <ol><li>Scan this code with your phone</li><li>Find your name, or sign up</li><li>Pick up your name tag</li></ol>
  </div>;

  return <>
    <AdminDialog title="Walk-In QR Code" class="walk-in-dialog" close={props.close} busy={busy() && !!saved()}>
      <Show when={saved()} fallback={<p role="status">{error() ? '' : 'Loading…'}</p>}>{now =>
        <Show when={now().link} fallback={<p>{!now().create ? 'This event has no walk-in QR code yet. Create it in the portal on thirdspaece.com, on this event’s Attendance page.'
          : props.mayCreate ? 'Guests without a ticket scan this code, then find their name or sign up. It works while the Check-In app is running.'
          : 'This event has no walk-in QR code yet. Your role can’t create one.'}</p>}>
          <p>Put this up at the door. It stays the same for this event, and works while the Check-In app is running.</p>
          <Poster />
        </Show>}
      </Show>
      <Show when={error()}><p role="alert">{error()}</p></Show>
      <div class="admin-dialog-actions">
        <Show when={error() && !saved()}><button type="button" class="admin-secondary" onClick={() => void load(false)}><Icon name="retry" />Retry</button></Show>
        <Show when={saved()?.link} fallback={<Show when={saved()?.create && props.mayCreate}>
          <button type="button" class="button" disabled={busy()} onClick={() => void load(true)}><Icon name="qr" />{busy() ? 'Creating…' : 'Create QR Code'}</button>
        </Show>}>
          <button type="button" class="button" onClick={() => window.print()}><Icon name="print" />Print</button>
        </Show>
      </div>
    </AdminDialog>
    <Show when={saved()?.link}><Portal><div class="attendance-print" aria-hidden="true"><Poster /></div></Portal></Show>
  </>;
}
