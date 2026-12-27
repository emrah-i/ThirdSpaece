import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import type { AdminEvent, Workspace } from '../shared/admin';
import {
  affiliationKinds, affiliationRoles, attended, countGuests, emptyProfile, expected, fullName, guestStatus, profileOf,
  type Attendee, type AttendeeProfile, type AttendanceRoster, type GuestCounts,
} from '../shared/attendance';
import { isLumaUrl } from '../shared/events';
import { can, type Permission } from '../shared/permissions';
import { Icon } from '../components/Icon';
import { AdminDialog, confirmAction } from './Dialog';
import { api, eventDates } from './editor';
import { LoadError } from './LoadError';
import { AttendanceBadge } from './AttendanceBadge';
import { exportAttendance } from './attendanceExport';
import { StatusTile, StatusWord } from './Status';
import './attendance.css';

type Organization = { kind: typeof affiliationKinds[number]; id: string; name: string; logo?: string; role: string };
const organizationKey = (org: { kind: string; id: string }) => org.kind + ':' + org.id;
const editable = [
  ['firstName', 'First Name', 180, 'Alex'], ['lastName', 'Last Name', 180, 'Rivera'],
  ['company', 'Company', 250, 'Company or organization'], ['jobTitle', 'Job Title', 250, 'Event Manager'],
  ['email', 'Email', 320, 'name@example.com'],
] as const;

function AttendeeForm(props: {
  row?: Attendee;
  organizations: Organization[];
  close: () => void;
  save: (id: string, create: boolean, edits: Partial<AttendeeProfile>) => Promise<void>;
}) {
  const initial = props.row ? profileOf(props.row) : emptyProfile;
  const id = props.row?.id ?? crypto.randomUUID();
  // Luma guests may have only an email.
  const fromLuma = !!props.row?.luma_guest_id;
  const [orgKey, setOrgKey] = createSignal(initial.affiliation ? organizationKey(initial.affiliation) : '');
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal('');
  const organization = () => props.organizations.find(org => organizationKey(org) === orgKey());

  async function save(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    if (saving()) return;
    const form = new FormData(event.currentTarget);
    const org = organization();
    const profile: AttendeeProfile = {
      ...initial,
      affiliation: org ? { kind: org.kind, id: org.id } : null,
    };
    for (const [key] of editable) profile[key] = String(form.get(key) ?? '').trim();
    if (!profile.firstName && !fromLuma) {
      setError('Enter a first name.');
      return;
    }
    const edits: Partial<AttendeeProfile> = {};
    for (const [key] of editable) {
      if (profile[key] !== initial[key]) edits[key] = profile[key];
    }
    if (profile.affiliation?.id !== initial.affiliation?.id || profile.affiliation?.kind !== initial.affiliation?.kind)
      edits.affiliation = profile.affiliation;
    setSaving(true);
    setError('');
    try {
      await props.save(id, !props.row, edits);
      props.close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return <AdminDialog title={props.row ? 'Edit Attendee' : 'Add Attendee'}
    close={props.close} busy={saving()}>
    <form onSubmit={save}>
      <div class="admin-grid">
        <For each={editable}>{([key, label, max, placeholder]) =>
          <label classList={{ 'attendance-wide': key === 'email' && !props.organizations.length }}>{label}<input name={key} type={key === 'email' ? 'email' : 'text'}
            required={key === 'firstName' && !fromLuma} placeholder={placeholder} value={initial[key]} maxLength={max}/></label>
        }</For>
        <Show when={props.organizations.length}>
          <label>Event Affiliation <select value={orgKey()} onChange={event => setOrgKey(event.currentTarget.value)}>
            <option value="">None</option>
            <For each={props.organizations}>{org =>
              <option value={organizationKey(org)}>{org.name} ({org.role})</option>
            }</For>
          </select></label>
        </Show>
      </div>
      <Show when={error()}><p role="alert">{error()}</p></Show>
      <div class="admin-dialog-actions">
        <button type="button" class="admin-secondary" disabled={saving()} onClick={props.close}>Cancel</button>
        <button class="button" type="submit" disabled={saving()}><Icon name="save" />{saving() ? 'Saving…' : 'Save Attendee'}</button>
      </div>
    </form>
  </AdminDialog>;
}

export function Attendance(props: { event: AdminEvent; workspace: Workspace; ended: boolean;
  /** Keeps the totals on the Events page in step with this roster. */
  counted: (counts: GuestCounts) => void;
}) {
  const path = 'events/' + props.event.id + '/attendance';
  const may = (permission: Permission) => can(props.workspace.session, permission);
  const syncing = () => may('attendees.create') && may('attendees.update');
  const [roster, setRoster] = createSignal<AttendanceRoster>();
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [editing, setEditing] = createSignal<Attendee | 'new'>();
  const [badge, setBadge] = createSignal<Attendee>();
  const [query, setQuery] = createSignal('');
  const [filter, setFilter] = createSignal<'all' | 'attended' | 'expected'>();
  const activeFilter = () => filter() ?? (props.ended ? 'attended' : 'expected');
  const lumaUrl = () => isLumaUrl(props.event.url) ? props.event.url : '';
  const lastSynced = () => {
    const synced = roster()?.settings?.guests_synced_at;
    return synced ? 'Synced from Luma ' + new Date(synced).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  };
  const organizations = createMemo(() => affiliationKinds.flatMap(kind =>
    (props.event[kind] ?? []).flatMap(id => {
      const record = props.workspace[kind]?.find(item => item.id === id);
      return record ? [{ kind, id, name: record.data.name, logo: record.data.logo, role: affiliationRoles[kind] }] : [];
    })
  ));

  function organization(row: Attendee) {
    const association = profileOf(row).affiliation;
    return association ? organizations().find(org => organizationKey(org) === organizationKey(association)) : undefined;
  }

  function details(row: Attendee) {
    const { jobTitle, company } = profileOf(row);
    const org = organization(row);
    return [jobTitle, company !== org?.name && company, org && org.name + ' (' + org.role + ')'].filter(Boolean).join(', ');
  }

  const visible = createMemo(() => {
    const find = query().trim().toLowerCase();
    const mode = activeFilter();
    return (roster()?.attendees ?? []).filter(row => {
      if (mode === 'attended' && !attended(row) || mode === 'expected' && !expected(row)) return false;
      const person = profileOf(row);
      return !find || [fullName(person), person.email, person.company, person.jobTitle, person.socials, organization(row)?.name]
        .some(value => value?.toLowerCase().includes(find));
    }).sort((a, b) => fullName(profileOf(a)).localeCompare(fullName(profileOf(b))) || a.id.localeCompare(b.id));
  });

  async function load() {
    const next = await api<AttendanceRoster>(path);
    setRoster(next);
    props.counted(countGuests(next.attendees));
  }

  async function run(action: () => Promise<void>) {
    setError('');
    setMessage('');
    setBusy(true);
    try { await action(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  onMount(() => void run(load));

  async function save(id: string, create: boolean, edits: Partial<AttendeeProfile>) {
    await api(path + '/attendee', { id, create, edits });
    setMessage('Attendee saved.');
    try { await load(); }
    catch { setError('Attendee saved. Refresh the roster to see the change.'); }
  }

  async function remove(row: Attendee) {
    const name = fullName(profileOf(row)) || 'this guest';
    if (!await confirmAction({ title: 'Delete Guest', action: 'Delete Permanently', destructive: true,
      message: 'Permanently delete ' + name + ' and their attendance record? This cannot be undone.' +
        (row.luma_guest_id ? ' If they’re still on the Luma guest list, they’ll return at the next sync.' : '') })) return;
    void run(async () => {
      await api(path + '/attendee/' + row.id, undefined, 'DELETE');
      await load();
      setMessage('Deleted ' + name + '.');
    });
  }

  /** Brings in guests and check-ins. Edits made here always stay. */
  function sync() {
    return run(async () => {
      await api(path + '/luma/sync', {});
      await load();
      setMessage('Guests and check-ins synced from Luma.');
    });
  }

  return <div class="attendance-page">
    <div class="admin-row">
      <div class="admin-main">
        <h1>Attendance</h1>
        <p>
          {props.event.title}{props.event.start ? ' (' + eventDates(props.event) + ')' : ''}{' '}
          <Show when={lumaUrl()}>{url =>
            <a class="admin-link attendance-luma" href={url()} target="_blank" rel="noopener noreferrer">
              {url().replace(/^https:\/\/(www\.)?/i, '')}<Icon name="external-link" />
            </a>
          }</Show>
        </p>
        <Show when={!lumaUrl() && syncing()}><p>To sync guests, add a Luma registration URL to this event.</p></Show>
      </div>
      <Show when={may('attendees.create')}>
        <button class="button" disabled={!roster() || busy()} onClick={() => setEditing('new')}>
          <Icon name="plus" />Add Attendee
        </button>
      </Show>
    </div>
    <Show when={message()}><p role="status">{message()}</p></Show>
    <Show when={roster() && error()}><p role="alert">{error()}</p></Show>
    <Show when={roster()} fallback={
      <Show when={busy()} fallback={<LoadError message={error()} retry={() => void run(load)} />}>
        <span class="sr-only" role="status">Loading attendance…</span>
        <div class="admin-list admin-list-skeleton calendar-skeleton" aria-hidden="true"><For each={[1, 2, 3, 4]}>{() => <span />}</For></div>
      </Show>
    }>
      <section class="admin-panel attendance-form" aria-label="Guest Roster">
        <div class="admin-row">
          <h2>Guest Roster</h2>
          <div class="admin-tools">
            <Show when={syncing() && lumaUrl()}>
              <button class="admin-secondary" disabled={busy()} onClick={() => void sync()}><Icon name="sync" />Sync from Luma</button>
            </Show>
            <For each={['csv', 'xlsx'] as const}>{format =>
              <button class="admin-secondary" disabled={busy() || !visible().length} onClick={() => void run(async () => {
                await exportAttendance(visible(), format, props.event.title, row => {
                  const org = organization(row);
                  return org ? org.name + ' (' + org.role + ')' : '';
                });
              })}><Icon name={format === 'csv' ? 'csv' : 'excel'} />Export {format === 'csv' ? 'CSV' : 'Excel'}</button>
            }</For>
          </div>
        </div>
        <div class="admin-tools attendance-filters">
          <label>Search Guests <input type="search" placeholder="Name, email or company" value={query()} onInput={event => setQuery(event.currentTarget.value)}/></label>
          <label>Show <select value={activeFilter()} onChange={event => setFilter(event.currentTarget.value as ReturnType<typeof filter>)}>
            <option value="expected">Expected Guests</option>
            <option value="attended">Confirmed Attendees</option>
            <option value="all">All Guests</option>
          </select></label>
        </div>
        <p>{visible().length} shown, {roster()!.attendees.filter(attended).length} attended</p>
        <Show when={lastSynced()}>{text => <p>{text()}</p>}</Show>
        <div class="admin-list">
          <For each={visible()} fallback={<p>No guests in this view.</p>}>
            {row => {
              const guest = () => fullName(profileOf(row)) || 'Unnamed Guest';
              return <div class="admin-line">
                <StatusTile status={guestStatus(row)} />
                <div class="admin-main">
                  <StatusWord status={guestStatus(row)} />
                  <h3>{guest()}</h3>
                  <Show when={details(row)}>{text => <p>{text()}</p>}</Show>
                </div>
                <div class="admin-tools">
                  <Show when={may('attendees.update') && !attended(row)}>
                    <button class="admin-secondary" disabled={busy()} onClick={() => void run(async () => {
                      await api(path + '/attendee', { id: row.id, attended: true });
                      await load();
                    })}><Icon name="check" />Mark Attended</button>
                  </Show>
                  <Show when={may('attendees.update')}>
                    <button class="admin-secondary" aria-label={'Edit ' + guest()} disabled={busy()} onClick={() => setEditing(row)}><Icon name="edit" />Edit</button>
                  </Show>
                  <button class="admin-secondary" aria-label={'Name Tag for ' + guest()} onClick={() => setBadge(row)}><Icon name="badge" />Name Tag</button>
                  <Show when={may('attendees.delete')}>
                    <button class="admin-secondary admin-remove" disabled={busy()} onClick={() => remove(row)}><Icon name="delete" />Delete</button>
                  </Show>
                </div>
              </div>;
            }}
          </For>
        </div>
      </section>
    </Show>
    <Show when={editing()} keyed>
      {row => <AttendeeForm row={row === 'new' ? undefined : row} organizations={organizations()}
        close={() => setEditing(undefined)} save={save}/>}
    </Show>
    <Show when={badge()} keyed>
      {row => <AttendanceBadge profile={profileOf(row)} organization={organization(row)} close={() => setBadge(undefined)}/>}
    </Show>
  </div>;
}
