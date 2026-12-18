import { createSignal, onMount, Show, For } from 'solid-js';
import type { AdminEvent, Workspace } from '../shared/admin';
import { api, labels, localTime } from './editor';

export type EventAction = { event: AdminEvent; action: 'archive' | 'restore' | 'delete' | 'view' };

export function EventDialog(props: {
  selection: EventAction;
  workspace: Workspace;
  close: () => void;
  done: (text: string) => void;
}) {
  const { event: e, action } = props.selection;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  let dialog!: HTMLDialogElement;
  onMount(() => dialog.showModal());
  function close() {
    if (busy()) return;
    dialog.close();
    props.close();
  }
  async function submit() {
    if (busy() || action === 'view') return;
    setBusy(true);
    setError('');
    try {
      const path = 'events/' + e.id;
      if (action === 'delete') await api(path, undefined, 'DELETE');
      else await api(path + '/' + action, {});
      dialog.close();
      props.done({ archive: 'Archived', restore: 'Restored', delete: 'Deleted' }[action] + ' “' + e.title + '”.');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const heading = {
    archive: 'Archive Event',
    restore: 'Restore Event',
    delete: 'Delete Event',
    view: 'Archived Event',
  }[action];
  const description = {
    archive: e.published
      ? 'This event will disappear from the public calendar. You can restore it from Archived Events.'
      : 'This draft will move to Archived Events. You can restore it later.',
    restore: e.was_published
      ? 'This event will be visible again in Past Events.'
      : 'This event will return to Drafts and stay private.',
    delete: 'This will permanently delete the event. This action cannot be undone.',
    view: e.was_published ? 'Previously published' : 'Previously a draft',
  }[action];
  const venue = e.venue_id ? props.workspace.venues.find((v) => v.id === e.venue_id)?.data : e.address;
  return (
    <dialog
      class="admin-dialog admin-confirm"
      ref={dialog}
      aria-labelledby="action-heading"
      aria-describedby="action-detail"
      onCancel={(ev) => {
        ev.preventDefault();
        close();
      }}
    >
      <h2 id="action-heading">{heading}</h2>
      <div id="action-detail">
        <h3>{e.title}</h3>
        <p>{description}</p>
      </div>
      <Show when={action === 'view'}>
        <Show when={e.photo}>
          {(photo) => (
            <img
              class="admin-thumb"
              alt="Event cover"
              src={photo().startsWith('/') ? photo() : '/images/' + photo() + '-560.webp'}
            />
          )}
        </Show>
        <p>
          {localTime(e.start, e.timeZone, e.allDay).replace('T', ' ')} –{' '}
          {localTime(e.end, e.timeZone, e.allDay, true).replace('T', ' ')} · {e.timeZone}
        </p>
        <p>
          {Object.values(venue ?? {})
            .filter(Boolean)
            .join(', ')}{' '}
          {e.locationHidden ? '(hidden)' : ''}
        </p>
        <For each={['hosts', 'vendors', 'speakers'] as const}>
          {(kind) => (
            <Show when={e[kind].length}>
              <p>
                {labels[kind]}s ·{' '}
                {e[kind].map((id) => props.workspace[kind].find((r) => r.id === id)?.data.name).join(', ')}
              </p>
            </Show>
          )}
        </For>
        <p>{e.summary}</p>
        <p>{e.description}</p>
        <p>{e.whatToExpect}</p>
        <p>{e.recap}</p>
        <For each={e.agenda}>
          {(row) => (
            <p>
              +{row[0]} min · {row.slice(1).join(' · ')}
            </p>
          )}
        </For>
        <Show when={e.reminders.length}>
          <p>Alerts · {e.reminders.join(', ')} minutes before</p>
        </Show>
        <p>{e.url}</p>
        <Show when={e.registrationClosed}>
          <p>Registration closed</p>
        </Show>
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <div class="admin-tools">
        <button class="admin-secondary" disabled={busy()} onClick={close}>
          {action === 'view' ? 'Close' : 'Cancel'}
        </button>
        <Show when={action !== 'view'}>
          <button
            class="button"
            classList={{ 'admin-destructive': action === 'delete' }}
            disabled={busy()}
            onClick={submit}
          >
            {busy() ? 'Working…' : action === 'delete' ? 'Delete Permanently' : heading}
          </button>
        </Show>
      </div>
    </dialog>
  );
}
