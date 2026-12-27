import { createSignal, Show } from 'solid-js';
import { EventLink } from '../components/EventLink';
import { Icon } from '../components/Icon';
import type { AdminEvent } from '../shared/admin';
import { can, canDeleteEvent, canEditEvent, type AdminSession } from '../shared/permissions';
import { ActionMenu } from './ActionMenu';
import type { EventAction } from './EventDialog';
import { QRCode } from './Promotion';

export function EventActions(props: {
  event: AdminEvent;
  session: AdminSession;
  ended: boolean;
  scheduled: boolean;
  template: (event: AdminEvent) => void;
  action: (trigger: HTMLButtonElement, event: AdminEvent, action: EventAction['action']) => void;
}) {
  const e = props.event;
  // Restoring an event that was live makes it public again.
  const editable = () => canEditEvent(props.session, { ...e, published: e.published || !!e.was_published });
  const removable = () => canDeleteEvent(props.session, e);
  const publishable = () => can(props.session, 'events.publish') && canEditEvent(props.session, e);
  const archivable = () => props.ended;
  let trigger!: HTMLButtonElement;
  const [qr, setQR] = createSignal(false);
  const [feedback, setFeedback] = createSignal('');
  const readable = () => can(props.session, 'attendees.read');
  const linked = () => e.published && (!props.scheduled || !!e.slug);
  const savable = () => can(props.session, 'templates.create');
  const available = () => linked() || savable() || publishable() || (archivable() ? editable() : removable());
  const attendance = () => (
    <Show when={readable()}>
      <a class="admin-secondary" href={'/admin/events/' + e.id + '/attendance'} aria-label={'Attendance for ' + e.title}><Icon name="attendance" />Attendance</a>
    </Show>
  );
  // The title of an archived event opens its page, so it needs no Preview.
  if (e.archived_at) return (
    <>
      {attendance()}
      <Show when={editable() || removable()}>
        <ActionMenu name={e.title} ref={(el) => { trigger = el; }}>
          <div>
            <Show when={editable()}>
              <button onClick={() => props.action(trigger, e, 'restore')}><Icon name="restore" />Restore</button>
            </Show>
          </div>
          <div>
            <Show when={removable()}>
              <button class="admin-danger" onClick={() => props.action(trigger, e, 'delete')}><Icon name="delete" />Delete</button>
            </Show>
          </div>
        </ActionMenu>
      </Show>
    </>
  );
  // The most used actions have buttons, and the title opens the editor. Menu groups run from sharing to templates, visibility and removing.
  return (
    <>
      <a class="admin-secondary" href={'/admin/events/' + e.id + '/preview'} aria-label={'Preview ' + e.title}><Icon name="preview" />Preview</a>
      {attendance()}
      <div class="relative">
        <Show when={available()}><ActionMenu name={e.title} ref={(el) => { trigger = el; }}>
          <div>
            <Show when={linked()}>
              <Show when={!props.scheduled}>
                <EventLink id={e.slug || e.id!} onFeedback={setFeedback} />
              </Show>
              <Show when={e.slug}>
                <button onClick={() => setQR(true)}><Icon name="qr" />QR Code</button>
              </Show>
              <Show when={!props.scheduled && can(props.session, 'social.create')}>
                <a href={'/admin/social/new?event=' + e.id}><Icon name="share" />Create Social Post</a>
              </Show>
            </Show>
          </div>
          <div>
            <Show when={savable()}>
              <button onClick={() => props.template(e)}><Icon name="save" />Save as Template</button>
            </Show>
          </div>
          <div>
            <Show when={publishable()}>
              <Show when={!e.published || props.scheduled}>
                <button class="admin-publish" onClick={() => props.action(trigger, e, 'publish')}>
                  <Icon name="globe" />{props.scheduled ? 'Publish Now' : 'Publish'}
                </button>
              </Show>
              <Show when={e.published}>
                <button class="admin-takedown" onClick={() => props.action(trigger, e, 'unpublish')}>
                  <Icon name={props.scheduled ? 'close' : 'unpublish'} />{props.scheduled ? 'Cancel Schedule' : 'Unpublish'}
                </button>
              </Show>
            </Show>
          </div>
          <div>
            <Show when={archivable() && editable()}>
              <button onClick={() => props.action(trigger, e, 'archive')}><Icon name="archive" />Archive</button>
            </Show>
            <Show when={!archivable() && removable()}>
              <button class="admin-danger" onClick={() => props.action(trigger, e, 'delete')}>
                <Icon name="delete" />Delete
              </button>
            </Show>
          </div>
        </ActionMenu></Show>
      <Show when={feedback()}>
        <span role="status" class="copy-feedback">
          {feedback()}
        </span>
      </Show>
      <Show when={qr()}>
        <QRCode event={e} scheduled={props.scheduled} close={() => setQR(false)} />
      </Show>
      </div>
    </>
  );
}
