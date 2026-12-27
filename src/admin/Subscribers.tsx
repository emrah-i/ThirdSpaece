import { createEffect, createSignal, For, on, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { Icon } from '../components/Icon';
import { paths } from '../shared/adminRoutes';
import { can, type AdminSession, type Permission } from '../shared/permissions';
import {
  canInvite, canUnsubscribe, filters, statuses, unsubscribedAt, type Counts, type Entry, type FieldValue,
  type Filter, type MergeField, type Note, type Subscriber, type SubscriberDetails, type SubscriberEdits, type SubscriberPage as Page,
} from '../shared/subscribers';
import { ActionMenu } from './ActionMenu';
import { AdminDialog, confirmAction } from './Dialog';
import { api, eventDate, reveal } from './editor';
import { LoadError } from './LoadError';
import { StatusPill, StatusTile, StatusWord } from './Status';

const isFilter = (value: string | null): value is Filter => (filters as readonly string[]).includes(value ?? '');
const listPath = (status?: Filter) => paths.subscribers + (status ? '?status=' + status : '');
const contactPath = (id: string) => paths.subscribers + '/' + id;
const label = (status: Subscriber['status']) => statuses[status] ?? status;
const when = (value: unknown) => value && !Number.isNaN(Date.parse(String(value))) ? eventDate(String(value)) : '';
const day = (value?: string) => value && !Number.isNaN(Date.parse(value)) ? eventDate(value, undefined, true) : '';

/** The one date that matters most for each status. Mailchimp's list doesn't say exactly when someone unsubscribed. */
function milestone(row: Subscriber) {
  const [text, value] = row.status === 'subscribed' ? ['Subscribed', row.timestamp_opt || row.timestamp_signup || row.date_added]
    : row.status === 'pending' ? ['Added', row.timestamp_signup || row.date_added]
      : row.status === 'unsubscribed' ? ['Unsubscribed by', row.last_changed]
        : ['Last changed', row.last_changed];
  return day(value) ? text + ' ' + day(value) : 'Date unavailable';
}

const changes = {
  invite: { done: 'Invited. They’ll stay pending until they confirm.', ask: (email: string) => ({ title: 'Invite Again', action: 'Send Invitation',
    message: 'Mailchimp will email ' + email + ' a link to confirm. Only invite someone who asked to rejoin.' }) },
  unsubscribe: { done: 'Unsubscribed.', ask: (email: string) => ({ title: 'Unsubscribe', action: 'Unsubscribe', destructive: true,
    message: 'Unsubscribe ' + email + ' from all marketing emails? They must opt in again to rejoin.' }) },
  archive: { done: 'Archived.', ask: (email: string) => ({ title: 'Archive Subscriber', action: 'Archive', destructive: true,
    message: 'Archive ' + email + '? They’ll stop receiving marketing emails. You can invite them again later.' }) },
  delete: { done: 'Deleted.', ask: (email: string) => ({ title: 'Delete Subscriber', action: 'Delete Permanently', destructive: true,
    message: 'Permanently delete ' + email + ' and their Mailchimp history? This cannot be undone. You won’t be able to add this address again. They can only rejoin through a Mailchimp sign-up form.' }) },
} as const;
type Change = keyof typeof changes;
/** Asks first. The list and the subscriber's own page share these questions. */
const agreed = (action: Change, row: Subscriber) => confirmAction(changes[action].ask(row.email_address));
const send = (action: Change, id: string) => api('subscribers/' + id + '/' + action, {});

function AddDialog(props: { close: () => void; added: (id: string, text: string) => void }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (busy()) return;
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    setBusy(true);
    setError('');
    try {
      const { id, existing } = await api<{ id: string; existing: boolean }>('subscribers', { email });
      props.added(id, existing ? 'This person is already in Mailchimp. Nothing was changed.'
        : 'Added as pending. Mailchimp will email them a link to confirm.');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <AdminDialog title="Add Subscriber" close={props.close} busy={busy()}>
      <form onSubmit={submit} aria-busy={busy()}>
        <label>Email Address<input type="email" name="email" placeholder="name@example.com" required maxlength="254" autocomplete="off" /></label>
        <p>Only add someone who asked to join. They stay pending until they confirm from Mailchimp’s email.</p>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={props.close}>Cancel</button>
          <button class="button" disabled={busy()}>{busy() ? 'Adding…' : 'Add Subscriber'}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function SubscribersPage(props: {
  status: string | null; session: AdminSession; open: (path: string, message?: string) => Promise<void>;
}) {
  const status = () => (isFilter(props.status) ? props.status : undefined);
  const [counts, setCounts] = createSignal<Counts>();
  const [page, setPage] = createSignal<Page>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [adding, setAdding] = createSignal(false);
  const may = (action: 'create' | 'update' | 'delete') => can(props.session, `subscribers.${action}`);
  // Kept in history instead of the address, because searches are often email addresses.
  const [search, setSearch] = createSignal<string>(history.state?.subscriberSearch ?? '');
  const term = () => search().trim();
  const searching = () => term().length > 1;
  let request = 0;
  let timer: number | undefined;

  async function load(more = false) {
    window.clearTimeout(timer);
    const current = ++request;
    const shown = more ? page()!.members : [];
    if (!more) setPage(undefined);
    setBusy(true);
    setError('');
    try {
      const next = searching() ? await api<Page>('subscribers/search', { query: term(), status: status() })
        : await api<Page>('subscribers?' + new URLSearchParams({ offset: String(shown.length), ...(status() && { status: status()! }) }));
      if (current !== request) return;
      // Someone may join or leave between pages.
      const known = new Set(shown.map((row) => row.id));
      const fresh = next.members.filter((row) => !known.has(row.id));
      setPage({ ...next, members: [...shown, ...fresh], total: fresh.length || !more ? next.total : shown.length });
    } catch (err) {
      if (current === request) setError((err as Error).message);
    } finally {
      if (current === request) setBusy(false);
    }
  }
  const total = (key: Filter) => {
    const known = counts()?.[key as keyof Counts];
    return known === undefined ? '' : ' (' + known.toLocaleString('en-US') + ')';
  };
  const remember = () => history.replaceState({ ...history.state, subscriberSearch: search() }, '');
  function type(value: string) {
    setSearch(value);
    remember();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void load(), 350);
  }
  createEffect(on(status, () => { remember(); void load(); }));
  // The list still works without the totals.
  const count = () => void api<Counts>('subscribers/counts').then(setCounts, () => {});
  onMount(count);
  /** Updates the row in place, so the list keeps its length and position. */
  async function change(row: Subscriber, action: Change) {
    if (busy() || !await agreed(action, row)) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await send(action, row.id);
      const next = action === 'delete' ? undefined : { ...row, last_changed: new Date().toISOString(),
        status: ({ invite: 'pending', unsubscribe: 'unsubscribed', archive: 'archived' } as const)[action] };
      const stays = next && (!status() || next.status === status());
      const shown = page();
      if (shown) setPage({ ...shown, total: shown.total - (stays ? 0 : 1),
        members: shown.members.flatMap((item) => item.id !== row.id ? item : stays ? next : []) });
      setMessage(action === 'delete' ? 'Deleted ' + row.email_address + '.' : row.email_address + ': ' + changes[action].done);
      count();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  onCleanup(() => { request++; window.clearTimeout(timer); });

  return (
    <>
      <Show when={error()}>
        <Show when={page()} fallback={<LoadError message={error()} retry={() => void load()} />}><p role="alert" ref={reveal}>{error()}</p></Show>
      </Show>
      <Show when={message()}><p role="status" ref={reveal}>{message()}</p></Show>
      <div class="admin-row">
        <h1>Subscribers</h1>
        <Show when={may('create')}>
          <button class="button" onClick={() => setAdding(true)}><Icon name="plus" />Add Subscriber</button>
        </Show>
      </div>
      <div class="admin-tools admin-filters">
        <input type="search" aria-label="Search" placeholder="Search subscribers" maxlength="100" value={search()}
          onInput={(e) => type(e.currentTarget.value)} />
        <select aria-label="Status" onChange={(e) => void props.open(listPath(e.currentTarget.value as Filter || undefined))}>
          <option value="" selected={!status()}>All</option>
          <For each={filters}>{(key) => <option value={key} selected={status() === key}>{statuses[key] + total(key)}</option>}</For>
        </select>
      </div>
      <Show when={page()} fallback={
        <Show when={busy()}>
          <span class="sr-only" role="status">Loading subscribers…</span>
          <div class="admin-list admin-list-skeleton calendar-skeleton" aria-hidden="true"><For each={[1, 2, 3, 4]}>{() => <span />}</For></div>
        </Show>
      }>
        {(result) => <>
          <div class="admin-list admin-events" aria-busy={busy()}>
            <For each={result().members} fallback={<p>{searching() ? 'No matching subscribers.' : 'No subscribers here yet.'}</p>}>
              {(row) => (
                <div class="admin-line">
                  <StatusTile status={label(row.status)} />
                  <div class="admin-main admin-row-target">
                    <StatusWord status={label(row.status)} />
                    <a class="admin-name admin-contact" href={contactPath(row.id)}>{row.email_address}</a>
                    <Show when={row.full_name?.trim() || row.vip}><p>{[row.full_name?.trim(), row.vip && (row.full_name?.trim() ? '(VIP)' : 'VIP')].filter(Boolean).join(' ')}</p></Show>
                    <p>{milestone(row)}</p>
                  </div>
                  <div class="admin-tools admin-event-actions">
                    <Show when={may('update')}><a class="admin-secondary" href={contactPath(row.id) + '?edit'} aria-label={'Edit ' + row.email_address}><Icon name="edit" />Edit</a></Show>
                    <Show when={may('delete') || (may('update') && (canInvite(row.status) || canUnsubscribe(row.status)))}>
                      <ActionMenu name={row.email_address}>
                        <div><Show when={may('update')}>
                          <Show when={canInvite(row.status)}><button onClick={() => void change(row, 'invite')}><Icon name="mail" />Invite Again</button></Show>
                          <Show when={canUnsubscribe(row.status)}><button onClick={() => void change(row, 'unsubscribe')}><Icon name="close" />Unsubscribe</button></Show>
                        </Show></div>
                        <div><Show when={may('delete')}>
                          <Show when={row.status !== 'archived'}><button class="admin-danger" onClick={() => void change(row, 'archive')}><Icon name="archive" />Archive</button></Show>
                          <button class="admin-danger" onClick={() => void change(row, 'delete')}><Icon name="delete" />Delete Permanently</button>
                        </Show></div>
                      </ActionMenu>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>
          <div class="admin-tools">
            <Show when={!searching() && result().members.length < result().total}>
              <button class="admin-secondary" disabled={busy()} onClick={() => void load(true)}><Icon name="arrow-down" />{busy() ? 'Loading…' : 'Load More'}</button>
            </Show>
            <p aria-live="polite">{searching()
              ? result().members.length + (result().members.length === 1 ? ' match' : ' matches')
                + (result().partial ? '. Mailchimp returned only some of the matches, so try a more specific search.' : '')
              : 'Showing ' + result().members.length.toLocaleString('en-US') + ' of ' + result().total.toLocaleString('en-US')}</p>
          </div>
        </>}
      </Show>
      <Show when={adding()}>
        <AddDialog close={() => setAdding(false)} added={(id, text) => { setAdding(false); void props.open(contactPath(id), text); }} />
      </Show>
    </>
  );
}

const humanize = (key: string) => {
  const text = key.replace(/_/g, ' ').trim();
  return text && text[0].toUpperCase() + text.slice(1);
};
const titled = (key: string) => humanize(key).replace(/ [a-z]/g, (letter) => letter.toUpperCase());
/** Shows any value Mailchimp returns, including ones added to its API later. */
function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(display).filter(Boolean).join('\n');
  if (typeof value === 'object')
    return Object.entries(value).map(([key, item]) => [humanize(key), display(item)]).filter(([, text]) => text).map((pair) => pair.join(': ')).join('\n');
  return /^\d{4}-\d\d-\d\dT/.test(String(value)) ? when(value) || String(value) : String(value);
}
const address = (value: FieldValue | undefined) => typeof value === 'object'
  ? ['addr1', 'addr2', 'city', 'state', 'zip', 'country'].map((key) => value[key]).filter(Boolean).join(', ') : display(value);
const percent = (value?: number) => value === undefined ? '' : Math.round(value * 1000) / 10 + '%';

// Fields with a place on the page. Everything else is listed under Technical Details.
const placed = new Set(['email_address', 'full_name', 'status', 'timestamp_signup', 'timestamp_opt', 'date_added', 'last_changed',
  'source', 'unsubscribe_reason', 'merge_fields', 'language', 'email_type', 'vip', 'interests', 'marketing_permissions', 'tags', 'tags_count',
  'last_note', 'member_rating', 'stats', 'email_client', 'sms_phone_number', 'sms_subscription_status', 'sms_subscription_last_updated',
  'consents_to_one_to_one_messaging', 'ip_signup', 'ip_opt', 'location', 'contact_id', 'unique_email_id', 'web_id', 'id', 'list_id']);

function Facts(props: { rows: [string, string | undefined][] }) {
  return <dl class="admin-facts"><For each={props.rows}>{([name, value]) =>
    <div><dt>{name}</dt><dd classList={{ 'admin-empty': !value }}>{value || 'Not provided'}</dd></div>}</For></dl>;
}
function Section(props: { title: string; action?: JSX.Element; children: JSX.Element }) {
  return <section aria-label={props.title}><div class="admin-row"><h2>{props.title}</h2>{props.action}</div>{props.children}</section>;
}
const Missing = () => <p class="admin-warning">Mailchimp couldn’t load this. Refresh the page to try again.</p>;

/** Activity, events and goals each name their title and date differently. */
function Entries(props: { title: string; rows: Entry[] | null; name: string; date: string; empty: string }) {
  const rest = (row: Entry) => Object.entries(row).filter(([key]) => key !== props.name && key !== props.date)
    .map(([key, value]) => [humanize(key), display(value)]).filter(([, text]) => text).map((pair) => pair.join(': ')).join('\n');
  return <div>
    <h3>{props.title}</h3>
    <Show when={props.rows} fallback={<Missing />}>
      {(rows) => <Show when={rows().length} fallback={<p>{props.empty}</p>}>
        <ul class="admin-entries"><For each={rows()}>{(row) => <li>
          <strong>{activityNames[String(row[props.name])] ?? humanize(String(row[props.name] ?? 'Activity'))}</strong>
          <p>{[when(row[props.date]), rest(row)].filter(Boolean).join('\n')}</p>
        </li>}</For></ul>
      </Show>}
    </Show>
  </div>;
}
const activityNames: Record<string, string> = {
  sent: 'Email sent', open: 'Opened an email', click: 'Clicked a link', bounce: 'Email bounced', unsub: 'Unsubscribed',
  signup: 'Signed up', note: 'Note added', order: 'Placed an order', event: 'Custom event', conversation: 'Replied',
  marketing_permission: 'Marketing permission changed', generic_signup: 'Signed up', ecommerce_signup: 'Signed up through a store',
  landing_page_signup: 'Signed up on a landing page', postcard_sent: 'Postcard sent', squatter_signup: 'Signed up on a landing page',
  website_signup: 'Signed up on a website', video_call: 'Video call',
};

const addressParts = [['addr1', 'Street Address', '123 Main St'], ['addr2', 'Address Line 2', 'Suite 200'], ['city', 'City', 'Arlington'],
  ['state', 'State', 'VA'], ['zip', 'ZIP code', '22201'], ['country', 'Country', 'US']] as const;
const examples: Record<string, string> = { number: '10', phone: '(555) 555-0123', date: '2026-12-31', birthday: '12/31', zip: '22201',
  url: 'https://example.com', imageurl: 'https://example.com/photo.jpg' };

function EditDialog(props: { details: SubscriberDetails; close: () => void; saved: () => void }) {
  const { member, fields, groups } = props.details;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const stored = (tag: string) => member.merge_fields?.[tag] ?? '';
  const part = (tag: string, key: string) => { const value = stored(tag); return typeof value === 'object' ? value[key] ?? '' : ''; };

  /** Sends only what changed, so a newer edit to another field is never overwritten. */
  function changes(form: FormData) {
    const edits: SubscriberEdits = {};
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const merge: Record<string, FieldValue> = {};
    for (const field of fields ?? []) {
      if (field.type === 'address') {
        const next = Object.fromEntries(addressParts.map(([key]) => [key, text(field.tag + '.' + key)]));
        if (addressParts.some(([key]) => next[key] !== part(field.tag, key)))
          merge[field.tag] = addressParts.some(([key]) => key !== 'country' && next[key]) ? next : '';
      } else if (text(field.tag) !== String(stored(field.tag))) {
        merge[field.tag] = field.type === 'number' && text(field.tag) ? Number(text(field.tag)) : text(field.tag);
      }
    }
    if (Object.keys(merge).length) edits.merge_fields = merge;
    const interests: Record<string, boolean> = {};
    for (const { id } of (groups ?? []).flatMap((group) => group.options)) {
      const on = form.has('group.' + id);
      if (on !== !!member.interests?.[id]) interests[id] = on;
    }
    if (Object.keys(interests).length) edits.interests = interests;
    if (text('contact.language') !== (member.language ?? '')) edits.language = text('contact.language');
    const format = text('contact.format');
    if (format !== (member.email_type ?? '') && (format === 'html' || format === 'text')) edits.email_type = format;
    if (form.has('contact.vip') !== !!member.vip) edits.vip = form.has('contact.vip');
    return edits;
  }
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (busy()) return;
    const edits = changes(new FormData(event.currentTarget));
    if (!Object.keys(edits).length) return props.close();
    setBusy(true);
    setError('');
    try {
      await api('subscribers/' + member.id, edits, 'PATCH');
      props.saved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  function Field({ field }: { field: MergeField }) {
    const name = field.name + (field.required ? '' : ' (Optional)');
    const choices = field.options?.choices;
    if (field.type === 'address') return <fieldset><legend>{name}</legend><div class="admin-grid">
      <For each={addressParts}>{([key, text, example]) =>
        <label>{text}<input name={field.tag + '.' + key} placeholder={example} maxlength="255" value={part(field.tag, key)} /></label>}</For>
    </div></fieldset>;
    if (choices?.length) return <label>{name}<select name={field.tag} required={field.required}>
      <option value="">None</option>
      <For each={choices}>{(choice) => <option value={choice} selected={choice === stored(field.tag)}>{choice}</option>}</For>
    </select></label>;
    return <label>{name}<input name={field.tag} type={field.type === 'number' ? 'number' : 'text'} step="any" required={field.required}
      placeholder={examples[field.type] ?? field.name} maxlength={field.options?.size ?? 255} value={String(stored(field.tag))} /></label>;
  }
  return (
    <AdminDialog title="Edit Subscriber" close={props.close} busy={busy()}>
      <form onSubmit={submit} aria-busy={busy()}>
        <p>{member.email_address}</p>
        <Show when={fields} fallback={<p class="admin-warning">Mailchimp couldn’t load this audience’s fields, so they can’t be edited right now.</p>}>
          <For each={fields}>{(field) => <Field field={field} />}</For>
        </Show>
        <div class="admin-grid">
          <label>Language<input name="contact.language" placeholder="en" maxlength="10" value={member.language ?? ''} /></label>
          <label>Email Format<select name="contact.format">
            <Show when={!member.email_type}><option value="">Not Provided</option></Show>
            <option value="html" selected={member.email_type === 'html'}>HTML</option>
            <option value="text" selected={member.email_type === 'text'}>Plain Text</option>
          </select></label>
        </div>
        <label class="admin-check"><input type="checkbox" name="contact.vip" checked={member.vip} />VIP</label>
        <For each={groups}>{(group) => <fieldset><legend>{group.title}</legend>
          <For each={group.options}>{(option) =>
            <label class="admin-check"><input type="checkbox" name={'group.' + option.id} checked={member.interests?.[option.id]} />{option.name}</label>}</For>
        </fieldset>}</For>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={props.close}>Cancel</button>
          <button class="button" disabled={busy()}><Icon name="save" />{busy() ? 'Saving…' : 'Save Changes'}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Adds a tag, or adds or edits a note. */
function TextDialog(props: { title: string; label: string; long?: boolean; value?: string; close: () => void; save: (text: string) => Promise<void> }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get('text')).trim();
    if (busy()) return;
    if (!text) return setError('Enter a ' + props.label.toLowerCase() + '.');
    setBusy(true);
    setError('');
    try {
      await props.save(text);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <AdminDialog title={props.title} close={props.close} busy={busy()}>
      <form onSubmit={submit} aria-busy={busy()}>
        <label>{props.label}
          <Show when={props.long} fallback={<input name="text" required maxlength="100" placeholder="Volunteer" value={props.value ?? ''} />}>
            <textarea name="text" required rows="5" maxlength="1000" placeholder="Met at the spring coffee meetup" value={props.value ?? ''} />
          </Show>
        </label>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={props.close}>Cancel</button>
          <button class="button" disabled={busy()}><Icon name="save" />{busy() ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function SubscriberPage(props: { id: string; session: AdminSession; close: (message?: string) => void }) {
  const path = 'subscribers/' + props.id;
  const may = (permission: Permission) => can(props.session, permission);
  const [details, setDetails] = createSignal<SubscriberDetails>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [refused, setRefused] = createSignal(false);
  const [dialog, setDialog] = createSignal<'edit' | 'tag' | 'note' | Note>();
  const member = () => details()!.member;
  const editing = () => { const open = dialog(); return typeof open === 'object' ? open : undefined; };
  const load = async () => { setDetails(await api<SubscriberDetails>(path)); };

  async function run(action: () => Promise<string | void>) {
    if (busy()) return;
    setBusy(true);
    setError('');
    setMessage('');
    setRefused(false);
    try {
      const done = await action();
      if (done) setMessage(done);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  onMount(async () => {
    // Edit in the list leads straight to the dialog. Refreshing the page shouldn't open it again.
    const edit = new URLSearchParams(location.search).has('edit');
    if (edit) history.replaceState(history.state, '', location.pathname);
    await run(load);
    if (edit && details() && may('subscribers.update')) setDialog('edit');
  });
  /** The change is already saved, so a failed refresh must not look like a failed change. */
  const refresh = async (text: string) => {
    await load().catch(() => { throw new Error('The change was saved. Refresh the page to see it.'); });
    return text;
  };
  const saved = (text: string) => { setDialog(undefined); void run(() => refresh(text)); };

  async function change(action: Change) {
    if (busy() || !await agreed(action, member())) return;
    void run(async () => {
      try {
        await send(action, props.id);
      } catch (err) {
        setRefused(action === 'invite' && (err as { status?: number }).status === 409);
        throw err;
      }
      if (action === 'delete') props.close('Deleted ' + member().email_address + '.');
      else return refresh(changes[action].done);
    });
  }
  async function removeTag(name: string) {
    if (!await confirmAction({ title: 'Remove Tag', action: 'Remove', message: 'Remove the tag “' + name + '”? They may stop receiving emails sent to this tag.' })) return;
    void run(async () => { await api(path + '/tags', { name, active: false }); return refresh('Tag removed.'); });
  }
  async function removeNote(note: Note) {
    if (!await confirmAction({ title: 'Delete Note', action: 'Delete Permanently', destructive: true, message: 'Delete this note? This cannot be undone.' })) return;
    void run(async () => { await api(path + '/notes/' + note.id, undefined, 'DELETE'); return refresh('Note deleted.'); });
  }

  const subscription = (): [string, string | undefined][] => {
    const row = member();
    return [
      ['Status', label(row.status)], ['Signed Up', when(row.timestamp_signup)], ['Confirmed', when(row.timestamp_opt)],
      ['Added to Audience', when(row.date_added)],
      ...(row.status === 'unsubscribed' || row.unsubscribe_reason ? [
        ['Unsubscribed', when(unsubscribedAt(details()!)) || (row.last_changed ? 'On or before ' + when(row.last_changed) : '')],
        ['Unsubscribe Reason', row.unsubscribe_reason],
      ] as [string, string | undefined][] : []),
      ['Last Changed', when(row.last_changed)], ['Source', display(row.source)],
    ];
  };
  const profile = (): [string, string | undefined][] => {
    const row = member();
    const names = new Map(details()!.fields?.map((field) => [field.tag, field.name]));
    // Fields the audience defines come first, then any value whose field could not be loaded.
    const tags = [...new Set([...names.keys(), ...Object.keys(row.merge_fields ?? {})])];
    return [
      ['Email', row.email_address], ['Full Name', row.full_name],
      ...tags.map((tag): [string, string] => [names.get(tag) ?? tag, address(row.merge_fields?.[tag])]),
      ['Language', row.language], ['Email Format', row.email_type === 'html' ? 'HTML' : row.email_type === 'text' ? 'Plain Text' : row.email_type],
      ['VIP', display(row.vip)],
      ...(details()!.groups?.map((group): [string, string] =>
        [group.title, group.options.filter((option) => row.interests?.[option.id]).map((option) => option.name).join(', ')])
        ?? [['Groups', 'Unavailable right now']] as [string, string][]),
      ...(row.marketing_permissions ?? []).map((item): [string, string] => [item.text, item.enabled ? 'Allowed' : 'Not allowed']),
    ];
  };
  const engagement = (): [string, string | undefined][] => {
    const row = member();
    const store = row.stats?.ecommerce_data;
    return [
      ['Rating', row.member_rating ? row.member_rating + ' of 5' : ''], ['Email Client', display(row.email_client)],
      ['Average Open Rate', percent(row.stats?.avg_open_rate)], ['Average Click Rate', percent(row.stats?.avg_click_rate)],
      ['Store Orders', display(store?.number_of_orders)],
      ['Store Revenue', store?.total_revenue === undefined ? '' : [store.total_revenue, store.currency_code].filter((part) => part !== undefined && part !== '').join(' ')],
    ];
  };
  const technical = (): [string, string | undefined][] => {
    const row = member();
    return [
      ['Sign-Up IP Address', display(row.ip_signup)], ['Confirmation IP Address', display(row.ip_opt)], ['Location', display(row.location)],
      ['Contact ID', display(row.contact_id)], ['Unique Email ID', display(row.unique_email_id)], ['Web ID', display(row.web_id)],
      ['Member ID', row.id], ['Audience ID', display(row.list_id)],
      ...Object.entries(row).filter(([key]) => !placed.has(key)).map(([key, value]): [string, string] => [titled(key), display(value)]),
    ];
  };

  return (
    <div class="admin-editor">
      <div class="admin-topbar">
        <h1 class="admin-contact">{details() ? member().email_address : 'Subscriber'}</h1>
        <Show when={details()}><StatusPill status={label(member().status)} /></Show>
        <button type="button" class="admin-secondary" onClick={() => props.close()}><Icon name="arrow-left" /> Exit</button>
      </div>
      <Show when={details()} fallback={
        <Show when={busy()} fallback={<LoadError message={error()} retry={() => void run(load)} />}>
          <span class="sr-only" role="status">Loading subscriber…</span>
          <div class="admin-list admin-list-skeleton calendar-skeleton" aria-hidden="true"><For each={[1, 2, 3, 4, 5]}>{() => <span />}</For></div>
        </Show>
      }>
        <Show when={member().status === 'pending'}>
          <p class="admin-warning">Waiting for this person to confirm from Mailchimp’s email. To send it again, open the contact in Mailchimp.</p>
        </Show>
        <Section title="Subscription"><Facts rows={subscription()} /></Section>
        <Section title="Profile"><Facts rows={profile()} /></Section>
        <Section title="Tags" action={<Show when={may('subscribers.update')}>
          <button class="admin-secondary" disabled={busy()} onClick={() => setDialog('tag')}><Icon name="plus" />Add Tag</button></Show>}>
          <Show when={details()!.tags} fallback={<Missing />}>
            <div class="admin-tools"><For each={details()!.tags} fallback={<p>No tags yet.</p>}>{(tag) =>
              <span class="admin-tag">{tag.name}<Show when={may('subscribers.update')}>
                <button class="admin-icon" aria-label={'Remove tag ' + tag.name} disabled={busy()} onClick={() => removeTag(tag.name)}><Icon name="close" /></button>
              </Show></span>}</For></div>
          </Show>
        </Section>
        <Section title="Notes" action={<Show when={may('subscribers.update')}>
          <button class="admin-secondary" disabled={busy()} onClick={() => setDialog('note')}><Icon name="plus" />Add Note</button></Show>}>
          <Show when={details()!.notes} fallback={<Missing />}>
            <Show when={details()!.notes!.length} fallback={<p>No notes yet. Notes are only visible to your team.</p>}>
              <ul class="admin-entries"><For each={details()!.notes}>{(note) => <li>
                <span style={{ 'white-space': 'pre-line' }}>{note.note}</span>
                <p>{[note.created_by, when(note.created_at), note.updated_at && note.updated_at !== note.created_at && 'edited ' + when(note.updated_at)].filter(Boolean).join(', ')}</p>
                <Show when={may('subscribers.update')}><div class="admin-tools">
                  <button class="admin-secondary" disabled={busy()} onClick={() => setDialog(note)}><Icon name="edit" />Edit Note</button>
                  <button class="admin-secondary admin-remove" disabled={busy()} onClick={() => removeNote(note)}><Icon name="delete" />Delete Note</button>
                </div></Show>
              </li>}</For></ul>
            </Show>
          </Show>
        </Section>
        <Section title="Engagement"><Facts rows={engagement()} /></Section>
        <Section title="Activity">
          <Entries title="Recent Activity" rows={details()!.activity} name="activity_type" date="created_at_timestamp" empty="No activity yet." />
          <Entries title="Custom Events" rows={details()!.events} name="name" date="occurred_at" empty="No custom events." />
          <Entries title="Goals" rows={details()!.goals} name="event" date="last_visited_at" empty="No goals." />
        </Section>
        <Section title="SMS and Messaging"><Facts rows={[
          ['Phone Number', display(member().sms_phone_number)], ['SMS Status', humanize(display(member().sms_subscription_status))],
          ['SMS Status Updated', when(member().sms_subscription_last_updated)],
          ['Allows One-to-One Messages', display(member().consents_to_one_to_one_messaging)],
        ]} /></Section>
        <Section title="Technical Details"><Facts rows={technical()} /></Section>
        <div class="admin-save">
          <Show when={error()}><p role="alert">{error()}</p></Show>
          <Show when={refused() && details()!.signupUrl}>{(url) =>
            <p><a class="admin-link" href={url()} target="_blank" rel="noreferrer">Open the Audience’s Sign-Up Form</a></p>}</Show>
          <Show when={message()}><p role="status">{message()}</p></Show>
          <div class="admin-group" role="group" aria-label="Subscriber actions">
            <Show when={may('subscribers.update')}>
              <Show when={canInvite(member().status)}><button class="admin-secondary" disabled={busy()} onClick={() => void change('invite')}><Icon name="mail" /> Invite Again</button></Show>
              <Show when={canUnsubscribe(member().status)}><button class="admin-secondary" disabled={busy()} onClick={() => void change('unsubscribe')}><Icon name="close" /> Unsubscribe</button></Show>
            </Show>
            <Show when={details()!.mailchimpUrl}>{(url) =>
              <a class="admin-secondary" href={url()} target="_blank" rel="noreferrer"><Icon name="external-link" /> Open in Mailchimp</a>}</Show>
            <Show when={may('subscribers.delete')}>
              <Show when={member().status !== 'archived'}>
                <button class="admin-secondary" disabled={busy()} onClick={() => void change('archive')}><Icon name="archive" /> Archive</button>
              </Show>
              <button class="admin-secondary admin-remove" disabled={busy()} onClick={() => void change('delete')}><Icon name="delete" /> Delete Permanently</button>
            </Show>
          </div>
          <Show when={may('subscribers.update')}>
            <button class="button" disabled={busy()} onClick={() => setDialog('edit')}><Icon name="edit" /> Edit Details</button>
          </Show>
        </div>
      </Show>
      <Show when={dialog() === 'edit'}>
        <EditDialog details={details()!} close={() => setDialog(undefined)} saved={() => saved('Changes saved.')} />
      </Show>
      <Show when={dialog() === 'tag'}>
        <TextDialog title="Add Tag" label="Tag" close={() => setDialog(undefined)}
          save={async (name) => { await api(path + '/tags', { name, active: true }); saved('Tag added.'); }} />
      </Show>
      <Show when={dialog() === 'note' || editing()}>
        <TextDialog title={editing() ? 'Edit Note' : 'Add Note'} label="Note" long value={editing()?.note} close={() => setDialog(undefined)}
          save={async (note) => {
            const open = editing();
            await api(path + '/notes' + (open ? '/' + open.id : ''), { note }, open ? 'PATCH' : 'POST');
            saved(open ? 'Note updated.' : 'Note added.');
          }} />
      </Show>
    </div>
  );
}
