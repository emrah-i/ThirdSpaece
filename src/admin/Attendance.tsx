import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js';
import type { AdminEvent, Workspace } from '../shared/admin';
import {
  affiliationKinds, affiliationRoles, attended, countGuests, emptyProfile, expected, fullName, profileOf, registrationNote,
  type Attendee, type AttendeeProfile, type AttendanceRoster, type GuestCounts,
} from '../shared/attendance';
import { isLumaUrl } from '../shared/events';
import { nameTagDefaults, type NameTagDefaults } from '../shared/nameTag';
import { can, type Permission } from '../shared/permissions';
import { Icon } from '../components/Icon';
import { ActionMenu } from './ActionMenu';
import { AdminDialog, confirmAction } from './Dialog';
import { api, eventDates } from './editor';
import { AttendanceSkeleton } from './Skeleton';
import { LoadError } from './LoadError';
import { Message } from './Messages';
import { StatusWord } from './Status';
import { AttendanceBadge } from './AttendanceBadge';
import { exportAttendance } from './attendanceExport';
import { WalkInCode } from './WalkInCode';
import './attendance.css';

type Organization = { kind: typeof affiliationKinds[number]; id: string; name: string; role: string };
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

/** How to take back a change to who is checked in, and what to say afterwards. */
type Undo = { ids: string[]; attended: boolean; done: string };
export function Attendance(props: { event: AdminEvent; workspace: Workspace; ended: boolean;
  /** Keeps the totals on the Events page in step with this roster. */
  counted: (counts: GuestCounts) => void;
}) {
  const path = 'events/' + props.event.id + '/attendance';
  const [walkIns, setWalkIns] = createSignal(false);
  const may = (permission: Permission) => can(props.workspace.session, permission);
  const syncing = () => may('attendees.create') && may('attendees.update');
  const [roster, setRoster] = createSignal<AttendanceRoster>();
  const [error, setError] = createSignal('');
  const [tagError, setTagError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [editing, setEditing] = createSignal<Attendee | 'new'>();
  /** The guests whose name tags are being printed. */
  const [badge, setBadge] = createSignal<Attendee[]>();
  /** Guests whose name tags were sent to print and who may be checked in next. */
  const [printed, setPrinted] = createSignal<Attendee[]>();
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set());
  /** Guests the last print checked in, for Undo. */
  const [undo, setUndo] = createSignal<Undo>();
  /** Guests whose tags printed but who could not be checked in. */
  const [missed, setMissed] = createSignal<string[]>([]);
  const [tag, setTag] = createSignal<NameTagDefaults>();
  const [query, setQuery] = createSignal('');
  const [filter, setFilter] = createSignal<'all' | 'attended' | 'waiting'>();
  const activeFilter = () => filter() ?? (props.ended ? 'attended' : 'waiting');
  const lumaUrl = () => isLumaUrl(props.event.url) ? props.event.url : '';
  const lastSynced = () => {
    const synced = roster()?.settings?.guests_synced_at;
    return synced ? 'Synced from Luma ' + new Date(synced).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  };
  const organizations = createMemo(() => affiliationKinds.flatMap(kind =>
    (props.event[kind] ?? []).flatMap(id => {
      const record = props.workspace[kind]?.find(item => item.id === id);
      return record ? [{ kind, id, name: record.data.name, role: affiliationRoles[kind] }] : [];
    })
  ));

  function organization(row: Attendee) {
    const association = profileOf(row).affiliation;
    return association ? organizations().find(org => organizationKey(org) === organizationKey(association)) : undefined;
  }

  function details(row: Attendee) {
    const { jobTitle, company } = profileOf(row);
    const org = organization(row);
    return [registrationNote(row), jobTitle, company !== org?.name && company, org && org.name + ' (' + org.role + ')'].filter(Boolean).join(', ');
  }

  const sorted = createMemo(() => [...roster()?.attendees ?? []].sort((a, b) =>
    fullName(profileOf(a)).localeCompare(fullName(profileOf(b))) || a.id.localeCompare(b.id)));
  const visible = createMemo(() => {
    const find = query().trim().toLowerCase();
    const mode = activeFilter();
    return sorted().filter(row => {
      if (mode === 'attended' && !attended(row) || mode === 'waiting' && (attended(row) || !expected(row))) return false;
      const person = profileOf(row);
      return !find || [fullName(person), person.email, person.company, person.jobTitle, person.socials, organization(row)?.name]
        .some(value => value?.toLowerCase().includes(find));
    });
  });
  // Someone found by searching stays selected through the next search, so the count covers everyone chosen.
  const chosen = createMemo(() => sorted().filter(row => selected().has(row.id)));
  const allSelected = () => visible().length > 0 && visible().every(row => selected().has(row.id));
  function select(rows: Attendee[], on: boolean) {
    const next = new Set(selected());
    for (const { id } of rows) if (on) next.add(id); else next.delete(id);
    setSelected(next);
  }

  async function load() {
    const next = await api<AttendanceRoster>(path);
    setRoster(next);
    props.counted(countGuests(next.attendees));
  }

  async function run(action: () => Promise<void>) {
    setError('');
    setMessage('');
    setUndo(undefined);
    setMissed([]);
    setBusy(true);
    try { await action(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  onMount(() => {
    void run(load);
    // Name tags still print without the saved defaults, so the roster doesn't wait for them.
    void api<NameTagDefaults>('settings/name-tag').then(setTag, () => {
      setTag(nameTagDefaults);
      setTagError('Your name tag defaults could not load. Name tags use the standard sizes until you reload the page.');
    });
  });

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

  /** Marks guests as attended or not, and returns the ones that changed. */
  async function mark(ids: string[], attended: boolean) {
    const changed: string[] = [];
    for (let i = 0; i < ids.length; i += 500)
      changed.push(...await api<string[]>(path + '/check-in', { ids: ids.slice(i, i + 500), attended }));
    return changed;
  }
  /** One guest by name, several by number. */
  function people(ids: string[]) {
    if (ids.length !== 1) return ids.length + ' people';
    const row = roster()?.attendees.find(row => row.id === ids[0]);
    return row && fullName(profileOf(row)) || '1 person';
  }
  /** Browsers don't say whether anything printed, so a person decides who is checked in. */
  function checkIn(ids: string[]) {
    return run(async () => {
      let changed: string[];
      try { changed = await mark(ids, true); }
      catch (err) { setMissed(ids); throw err; }
      setSelected(new Set<string>());
      await load();
      // One message each. The newest goes on top, so the last guest comes first.
      for (const id of changed.reverse()) {
        setUndo({ ids: [id], attended: false, done: people([id]) + '’s check-in undone.' });
        setMessage(people([id]) + ' checked in.');
      }
    });
  }
  /** Keeps its own change, so each message in a stack undoes the right one. */
  const undoAction = (change: Undo) => ({ label: 'Undo', icon: 'restore' as const, run: () => undoChange(change) });
  const undoChange = (change: Undo) => void run(async () => {
    await mark(change.ids, change.attended);
    await load();
    setMessage(change.done);
  });
  async function toggleAttended(row: Attendee) {
    const name = fullName(profileOf(row)) || 'this guest';
    const here = attended(row);
    if (here && !await confirmAction({ title: 'Mark Unattended', action: 'Mark Unattended', destructive: true,
      message: 'Mark ' + name + ' as not attended?' +
        (row.luma_checked_in_at ? ' They were checked in on Luma, so the next sync will mark them as attended again.' : '') })) return;
    void run(async () => {
      const changed = await mark([row.id], !here);
      await load();
      const marked = (here: boolean) => 'Marked ' + name + (here ? ' as attended.' : ' as not attended.');
      if (changed.length) setUndo({ ids: changed, attended: here, done: marked(here) });
      setMessage(marked(!here));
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
      <div class="admin-tools">
        <Show when={lumaUrl()}>
          <button class="admin-secondary" onClick={() => setWalkIns(true)}><Icon name="qr" />Walk-In QR Code</button>
        </Show>
        <Show when={may('attendees.create')}>
          <button class="button" disabled={!roster() || busy()} onClick={() => setEditing('new')}>
            <Icon name="plus" />Add Attendee
          </button>
        </Show>
      </div>
    </div>
    <Show when={walkIns()}><WalkInCode event={props.event} mayCreate={may('attendees.create')} close={() => setWalkIns(false)} /></Show>
    <Message tone="success" text={message()} close={() => setMessage('')}
      action={undo() && undoAction(undo()!)} />
    <Message tone="error" text={roster() && error() ? (missed().length ? people(missed()) + (missed().length === 1 ? ' isn’t' : ' aren’t') + ' checked in yet. ' : '') + error() : ''} close={() => setError('')}
      action={missed().length ? { label: 'Retry', icon: 'retry', run: () => void checkIn(missed()) } : undefined} />
    <Message tone="warning" text={roster() ? tagError() : ''} close={() => setTagError('')} />
    <Show when={roster()} fallback={
      <Show when={busy()} fallback={<LoadError message={error()} retry={() => void run(load)} />}>
        <span class="sr-only" role="status">Loading attendance…</span>
        <AttendanceSkeleton sync={syncing() && !!lumaUrl()} edit={may('attendees.update')} menu={may('attendees.update') || may('attendees.delete')} />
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
          <label>Show <select value={activeFilter()} onChange={event => {
            setFilter(event.currentTarget.value as ReturnType<typeof filter>);
            setSelected(new Set<string>());
          }}>
            <option value="waiting">Not Checked In</option>
            <option value="attended">Checked In</option>
            <option value="all">All Guests</option>
          </select></label>
        </div>
        <p>{visible().length} shown, {roster()!.attendees.filter(attended).length} checked in</p>
        <Show when={lastSynced()}>{text => <p>{text()}</p>}</Show>
        <div class="attendance-selection" role="group" aria-label="Selected Guests">
          <label class="admin-check"><input type="checkbox" checked={allSelected()} disabled={!visible().length}
            ref={box => createEffect(() => { box.indeterminate = !allSelected() && visible().some(row => selected().has(row.id)); })}
            onChange={event => select(visible(), event.currentTarget.checked)}/>Select All</label>
          <span aria-live="polite">{chosen().length} selected</span>
          <Show when={chosen().length}>
            <button class="admin-link" onClick={() => setSelected(new Set<string>())}>Clear</button>
          </Show>
          <button class="button" disabled={busy() || !tag() || !chosen().length} onClick={() => setBadge(chosen())}>
            <Icon name="print" />Print Name Tags
          </button>
        </div>
        <div class="admin-list attendance-roster">
          <For each={visible()} fallback={<p>No guests in this view.</p>}>
            {row => {
              const guest = () => fullName(profileOf(row)) || 'Unnamed Guest';
              const checkbox = 'guest-' + row.id;
              return <div class="admin-line">
                <input type="checkbox" id={checkbox} checked={selected().has(row.id)}
                  onChange={event => select([row], event.currentTarget.checked)}/>
                {/* The label covers everything to the left of the buttons. */}
                <div class="admin-main admin-row-target">
                  <StatusWord status={attended(row) ? 'Checked In' : 'Not Checked In'} />
                  <h3><label class="admin-name" for={checkbox}>{guest()}</label></h3>
                  <Show when={details(row)}>{text => <p>{text()}</p>}</Show>
                </div>
                <div class="admin-tools">
                  <Show when={may('attendees.update')}>
                    <button class="admin-secondary" aria-label={'Edit ' + guest()} disabled={busy()} onClick={() => setEditing(row)}><Icon name="edit" />Edit</button>
                  </Show>
                  <button class="admin-secondary" aria-label={'Name Tag for ' + guest()} disabled={busy() || !tag()} onClick={() => setBadge([row])}><Icon name="badge" />Name Tag</button>
                  <Show when={may('attendees.update') || may('attendees.delete')}>
                    <ActionMenu name={guest()}>
                      <div>
                        <Show when={may('attendees.update')}>
                          <button class={attended(row) ? 'admin-takedown' : 'admin-publish'} disabled={busy()} onClick={() => void toggleAttended(row)}>
                            <Icon name={attended(row) ? 'close' : 'check'} />{attended(row) ? 'Mark Unattended' : 'Mark Attended'}
                          </button>
                        </Show>
                      </div>
                      <div>
                        <Show when={may('attendees.delete')}>
                          <button class="admin-danger" disabled={busy()} onClick={() => void remove(row)}><Icon name="delete" />Delete</button>
                        </Show>
                      </div>
                    </ActionMenu>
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
      {rows => <AttendanceBadge people={rows.map(row => ({ profile: profileOf(row), organization: organization(row) }))} defaults={tag()!}
        close={() => setBadge(undefined)}
        printed={() => {
          const waiting = rows.filter(row => !attended(row));
          if (waiting.length && may('attendees.update')) setPrinted(waiting);
        }}/>}
    </Show>
    <Show when={printed()} keyed>
      {rows => <AdminDialog title={rows.length === 1 ? 'Check In Guest' : 'Check In Guests'} class="admin-confirm" describedby="check-in-question">
        <p id="check-in-question">
          {'Mark ' + (rows.length === 1 ? fullName(profileOf(rows[0])) || 'this guest' : 'these ' + rows.length + ' guests') + ' as checked in?'}
        </p>
        <div class="admin-dialog-actions attendance-question">
          <button type="button" class="admin-secondary" onClick={() => setPrinted(undefined)}><Icon name="close" />Not Checked In</button>
          <button type="button" class="button" onClick={() => {
            setPrinted(undefined);
            void checkIn(rows.map(row => row.id));
          }}><Icon name="check" />Mark Checked In</button>
        </div>
      </AdminDialog>}
    </Show>
  </div>;
}
