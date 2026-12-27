import { createSignal, For, Show } from 'solid-js';
import type { AdminEvent, Workspace } from '../shared/admin';
import { AdminDialog } from './Dialog';
import { api, missingForPublication, publicationQuestion } from './editor';
import { EventFrame, previewListing } from './EventPreview';
import { Icon } from '../components/Icon';
import { EventDetails } from '../components/EventDetails';

export type EventAction = { event: AdminEvent; action: 'archive' | 'restore' | 'delete' | 'view' | 'publish' | 'unpublish' };

/** An archived event as visitors saw it. */
export function ArchivedEvent(props: { event: AdminEvent; workspace: Workspace; close: () => void }) {
  return (
    <AdminDialog title="Archived Event" class="admin-archived" close={props.close}>
      <EventFrame escape={props.close}><EventDetails preview={previewListing(props.event, props.workspace)} /></EventFrame>
    </AdminDialog>
  );
}

export function EventDialog(props: {
  selection: { event: AdminEvent; action: Exclude<EventAction['action'], 'view'>; scheduled: boolean };
  close: () => void;
  done: (text: string) => void;
}) {
  const { event: e, action, scheduled } = props.selection;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  // Repeating an uncertain save must not count as a second change.
  const write_id = crypto.randomUUID();
  const missing = action === 'publish' ? missingForPublication(e) : [];
  async function submit() {
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      const path = 'events/' + e.id;
      if (action === 'delete') await api(path, undefined, 'DELETE');
      else if (action === 'publish' || action === 'unpublish')
        await api('events', { ...e, published: action === 'publish', publish_at: null, from_schedule: scheduled, write_id });
      else await api(path + '/' + action, {});
      props.done({
        archive: 'Archived', restore: 'Restored', delete: 'Deleted', publish: 'Published',
        unpublish: scheduled ? 'Canceled the schedule for' : 'Unpublished',
      }[action] + ' “' + e.title + '”.');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const question: { title: string; action: string; cancel?: string; destructive?: boolean; message: string } = {
    archive: () => ({ title: 'Archive Event', action: 'Archive Event', message: e.published
      ? 'This event will disappear from the public calendar. You can restore it from the Archived tab.'
      : 'This draft will move to the Archived tab. You can restore it later.' }),
    restore: () => ({ title: 'Restore Event', action: 'Restore Event', message: e.was_published
      ? 'This event will be visible again in Past Events.'
      : 'This event will return to Drafts and stay private.' }),
    delete: () => ({ title: 'Delete Event', action: 'Delete Permanently', destructive: true,
      message: 'This will permanently delete the event. This action cannot be undone.' }),
    publish: () => publicationQuestion(true, scheduled),
    unpublish: () => publicationQuestion(false, scheduled),
  }[action]();
  return (
    <AdminDialog title={question.title} class="admin-confirm" describedby="action-detail" close={props.close} busy={busy()}>
      <div id="action-detail">
        <h3>{e.title}</h3>
        <Show when={missing.length} fallback={<p>{question.message}</p>}>
          <p>This event isn’t ready to publish yet.</p>
          <ul class="admin-needs"><For each={missing}>{item => <li>{item}</li>}</For></ul>
        </Show>
      </div>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <div class="admin-dialog-actions">
        <button class="admin-secondary" disabled={busy()} onClick={props.close}>{question.cancel ?? 'Cancel'}</button>
        <Show when={!missing.length} fallback={<a class="button" href={'/admin/events/' + e.id + '/edit'}><Icon name="edit" /> Edit Event</a>}>
          <button
            class="button"
            classList={{ 'admin-destructive': question.destructive }}
            disabled={busy()}
            onClick={submit}
          >
            {busy() ? 'Working…' : question.action}
          </button>
        </Show>
      </div>
    </AdminDialog>
  );
}
