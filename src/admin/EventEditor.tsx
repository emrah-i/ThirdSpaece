import { EventPreview } from './EventPreview';
import { createEffect, createMemo, createSignal, For, Index, onCleanup, Show } from 'solid-js';
import { createStore, unwrap } from 'solid-js/store';
import type { AdminEvent, Directory, Workspace } from '../shared/admin';
import { Address, ImageField, type ProfileEdit } from './Fields';
import { api, instant, labels, localTime, publicationTime, savedTime } from './editor';
import { Icon } from '../components/Icon';

const zones = [...new Set(['America/New_York', 'UTC', ...Intl.supportedValuesOf('timeZone')])];
const reminderText = (minutes: number) => {
  const [n, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, 'day']
      : minutes % 60 === 0
        ? [minutes / 60, 'hour']
        : [minutes, 'minute'];
  return n + ' ' + unit + (n === 1 ? '' : 's') + ' before';
};

function Order(props: {
  index: number;
  count: number;
  move: (to: number) => void;
  remove: () => void;
  name: string;
}) {
  return (
    <span class="admin-tools">
      <button
        type="button"
        aria-label={'Move ' + props.name + ' up'}
        disabled={!props.index}
        onClick={() => props.move(props.index - 1)}
      >
        ↑
      </button>
      <button
        type="button"
        aria-label={'Move ' + props.name + ' down'}
        disabled={props.index === props.count - 1}
        onClick={() => props.move(props.index + 1)}
      >
        ↓
      </button>
      <button type="button" aria-label={'Remove ' + props.name} onClick={props.remove}>
        <Icon name="close" />
      </button>
    </span>
  );
}

function move<T>(items: T[], from: number, to: number) {
  const list = items.slice();
  list.splice(to, 0, ...list.splice(from, 1));
  return list;
}

export function EventEditor(props: {
  initial: AdminEvent;
  workspace: Workspace;
  edit: (value: ProfileEdit) => void;
  close: () => void;
  saved: () => Promise<void>;
  locked: boolean;
  scheduled: boolean;
  guard: (check?: () => Promise<boolean>) => void;
  draftSaved: (draft: AdminEvent) => void;
}) {
  const initial = props.initial;
  const live = () => initial.published && !props.scheduled;
  let schedule!: HTMLDialogElement;
  const [date, setDate] = createSignal('');
  const [scheduling, setScheduling] = createSignal(false);
  const publication = () => {
    try { return instant(date(), event.timeZone, false); }
    catch { return null; }
  };
  const [event, set] = createStore<AdminEvent>({
    ...structuredClone(unwrap(initial)),
    title: !initial.published && initial.title === 'Untitled event' ? '' : initial.title,
    agenda: initial.agenda?.map((row) => [...row]) ?? [],
  });
  const [start, setStart] = createSignal(localTime(event.start, event.timeZone, event.allDay));
  const [end, setEnd] = createSignal(localTime(event.end, event.timeZone, event.allDay, true));
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [amount, setAmount] = createSignal(30);
  const [unit, setUnit] = createSignal(1);
  let form!: HTMLFormElement;
  const agenda = () => event.agenda!;
  function toggleAllDay(value: boolean) {
    set('allDay', value);
    setStart((s) => (s ? s.slice(0, 10) + (value ? '' : 'T10:00') : ''));
    setEnd((s) => (s ? s.slice(0, 10) + (value ? '' : 'T11:00') : ''));
  }
  function addReminder(minutes: number) {
    if (Number.isInteger(minutes) && minutes > 0 && minutes <= 525600 && !event.reminders.includes(minutes))
      set(
        'reminders',
        [...event.reminders, minutes].sort((a, b) => b - a)
      );
  }
  function currentEvent() {
    return {
      ...event,
      start: instant(start(), event.timeZone, event.allDay),
      end: instant(end(), event.timeZone, event.allDay, true),
      address: event.venue_id ? {} : event.address,
    };
  }
  const snapshot = createMemo(() => JSON.stringify([event, start(), end()]));
  const [saved, setSaved] = createSignal(snapshot());
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal('');
  const dirty = () => snapshot() !== saved();
  const [version, setVersion] = createSignal({ id: initial.id, updated_at: initial.updated_at });
  let pending: Promise<boolean> | undefined;
  let retry: { state: string; item: AdminEvent & { write_id: string } } | undefined;
  const uploading = () => !!form.querySelector('[aria-busy=true]');

  async function writeDraft() {
    setSaving(true);
    setFailed('');
    try {
      // Replay the same write after an uncertain response before sending newer edits.
      if (!retry) {
        const item = { ...currentEvent(), ...version(), title: event.title.trim() || 'Untitled event',
          published: initial.published, write_id: crypto.randomUUID() };
        retry = { state: snapshot(), item: JSON.parse(JSON.stringify(item)) };
      }
      const result = await api<{ id: string; updated_at: string }>('events', retry.item);
      if (!version().id && /\/(new|duplicate)$/.test(location.pathname))
        history.replaceState(null, '', '/admin/events/' + result.id + '/edit');
      setVersion(result);
      const { write_id, ...draft } = retry.item;
      props.draftSaved({ ...draft, ...result });
      const savedState = retry.state;
      retry = undefined;
      setSaved(savedState);
      return true;
    } catch (err) {
      if (err instanceof Error && 'status' in err && (err.status === 400 || err.status === 413)) retry = undefined;
      setFailed((err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function flush() {
    if (live() || props.locked) return false;
    const requested = snapshot();
    while (pending || dirty() || retry) {
      if (live() || (initial.publish_at && Date.parse(initial.publish_at) <= Date.now())) return false;
      pending ??= writeDraft().finally(() => { pending = undefined; });
      if (!await pending) return false;
      if (!busy() && snapshot() !== requested) return true;
    }
    return true;
  }
  createEffect(() => {
    if (live() || props.locked || busy()) return;
    if (!dirty() && !retry) {
      setFailed('');
      return;
    }
    const timer = window.setTimeout(() => void flush(), 1500);
    onCleanup(() => clearTimeout(timer));
  });
  function beforeUnload(e: BeforeUnloadEvent) {
    if (dirty() || pending || retry || busy() || uploading()) {
      e.preventDefault();
      e.returnValue = true;
    }
  }
  window.addEventListener('beforeunload', beforeUnload);
  props.guard(async () => {
    if (busy() || props.locked) return false;
    if (uploading()) {
      setError('Wait for the image upload to finish.');
      return false;
    }
    setBusy(true);
    try {
      if (!live() && await flush()) return true;
      return !props.locked && ((!dirty() && !retry) || confirm('Discard unsaved changes and leave this event?'));
    } finally {
      setBusy(false);
    }
  });
  onCleanup(() => {
    props.guard();
    window.removeEventListener('beforeunload', beforeUnload);
  });
  function openSchedule() {
    if (!form.reportValidity()) return;
    setError('');
    setDate(localTime(initial.publish_at ?? null, event.timeZone, false));
    setScheduling(true);
    schedule.showModal();
  }
  createEffect(() => {
    if (live() && scheduling()) schedule.close();
  });
  async function save(published: boolean, scheduleDate?: string) {
    if (busy() || !form.reportValidity()) return;
    if (uploading()) {
      setError('Wait for the image upload to finish.');
      return;
    }
    const from_schedule = props.scheduled;
    if (!published && !confirm(from_schedule ? 'Cancel publication and return this event to drafts?'
      : 'Remove this event from the public calendar and save it as a draft?')) return;
    setBusy(true);
    setError('');
    try {
      const publish_at = scheduleDate ? instant(scheduleDate, event.timeZone, false) : null;
      if (!initial.published && !await flush()) {
        setError(failed() || 'Save the draft before publishing.');
        return;
      }
      if (pending) await pending;
      if (from_schedule && !props.scheduled) throw new Error('This event is now live. Review your changes before saving.');
      await api('events', { ...currentEvent(), ...version(), published, publish_at, from_schedule });
      await props.saved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function picker(kind: Directory) {
    const single = kind === 'venues';
    const selected = () => (kind === 'venues' ? (event.venue_id ? [event.venue_id] : []) : event[kind]);
    const attach = (id: string) => {
      if (kind === 'venues') set('venue_id', id || null);
      else if (id && !event[kind].includes(id)) set(kind, [...event[kind], id]);
    };
    return (
      <div class="admin-picker">
        <div class="admin-row">
          <label>
            {labels[kind]}
            {single ? '' : 's'}
            <select
              onChange={(e) => {
                attach(e.currentTarget.value);
                if (!single) e.currentTarget.value = '';
              }}
            >
              <option value="" selected={!selected().length}>
                {single ? 'Custom location' : 'Select to attach'}
              </option>
              <For each={props.workspace[kind].filter((r) => single || !selected().includes(r.id))}>
                {(r) => (
                  <option value={r.id} selected={single && r.id === event.venue_id}>
                    {r.data.name}
                  </option>
                )}
              </For>
            </select>
          </label>
          <button type="button" class="admin-secondary" onClick={() => props.edit({ kind, attach })}>
            + New {labels[kind].toLowerCase()}
          </button>
        </div>
        <Show when={kind !== 'venues'}>
          <For each={selected()}>
            {(id, i) => {
              const name = () => props.workspace[kind].find((row) => row.id === id)?.data.name || 'Missing entry';
              return (
                <div class="admin-line">
                  {name()}
                  <Order
                    index={i()}
                    count={selected().length}
                    name={name()}
                    move={(to) => kind !== 'venues' && set(kind, move(selected(), i(), to))}
                    remove={() =>
                      kind !== 'venues' &&
                      set(
                        kind,
                        selected().filter((v) => v !== id)
                      )
                    }
                  />
                </div>
              );
            }}
          </For>
        </Show>
      </div>
    );
  }

  return (<>
    <form
      class="admin-editor"
      ref={form}
      inert={busy()}
      onSubmit={(e) => e.preventDefault()}
    >
      <div class="admin-row">
        <h1>{event.id ? 'Edit Event' : 'New Event'}</h1>
        <button type="button" class="admin-secondary" onClick={props.close}>
          {live() ? 'Cancel' : 'Done'}
        </button>
      </div>
      <Show when={props.scheduled}>
        <p class="admin-warning">Scheduled for {publicationTime(initial.publish_at!, event.timeZone)}. Only saved changes will go live.</p>
      </Show>
      <Show when={event.seed_key}>
        <p class="admin-warning">
          Sample event. Reseeding replaces your edits. Duplicate this event to keep a permanent copy.
        </p>
      </Show>
      <section>
        <h2>Event Information</h2>
        <label>
          Event title
          <input
            required
            maxlength="180"
            value={event.title}
            onInput={(e) => set('title', e.currentTarget.value)}
          />
        </label>
        <label>
          Short summary
          <textarea rows="2" value={event.summary ?? ''} onInput={(e) => set('summary', e.currentTarget.value)} />
        </label>
        <label>
          Description
          <textarea
            rows="7"
            value={event.description}
            onInput={(e) => set('description', e.currentTarget.value)}
          />
        </label>
        <label>
          What to Expect (optional)
          <textarea rows="4" maxlength="5000" aria-describedby="expectations-help"
            value={event.whatToExpect ?? ''} onInput={(e) => set('whatToExpect', e.currentTarget.value)} />
        </label>
        <small id="expectations-help">Describe the atmosphere, introductions, activities, what to bring and who can attend. Leave out private venue details.</small>
        <label>
          Past event recap (optional)
          <textarea rows="3" value={event.recap ?? ''} onInput={(e) => set('recap', e.currentTarget.value)} />
        </label>
        <ImageField cover label="Cover photo" value={event.photo} change={(v) => set('photo', v || null)} />
        <label>
          Registration URL
          <input
            type="url"
            placeholder="https://luma.com/…"
            value={event.url}
            onInput={(e) => set('url', e.currentTarget.value)}
          />
        </label>
        <label class="admin-check">
          <input
            type="checkbox"
            checked={event.registrationClosed}
            onChange={(e) => set('registrationClosed', e.currentTarget.checked)}
          />
          Registration closed
        </label>
      </section>
      <section>
        <h2>Date and Time</h2>
        <div class="admin-grid">
          <label>
            Time zone
            <select value={event.timeZone} onChange={(e) => set('timeZone', e.currentTarget.value)}>
              <For each={zones}>{(zone) => <option selected={zone === event.timeZone}>{zone}</option>}</For>
            </select>
          </label>
          <label class="admin-check">
            <input
              type="checkbox"
              checked={event.allDay}
              onChange={(e) => toggleAllDay(e.currentTarget.checked)}
            />
            All day
          </label>
          <label>
            Start
            <input
              type={event.allDay ? 'date' : 'datetime-local'}
              value={start()}
              onInput={(e) => setStart(e.currentTarget.value)}
            />
          </label>
          <label>
            {event.allDay ? 'Last day' : 'End'}
            <input
              type={event.allDay ? 'date' : 'datetime-local'}
              value={end()}
              onInput={(e) => setEnd(e.currentTarget.value)}
            />
          </label>
        </div>
      </section>
      <section>
        <h2>Location</h2>
        {picker('venues')}
        <Show
          when={!event.venue_id}
          fallback={
            <p>
              {Object.values(props.workspace.venues.find((v) => v.id === event.venue_id)?.data ?? {})
                .filter(Boolean)
                .join(', ')}
            </p>
          }
        >
          <Address custom value={event.address} change={(k, v) => set('address', k, v)} />
        </Show>
        <label class="admin-check">
          <input
            type="checkbox"
            checked={event.locationHidden}
            onChange={(e) => set('locationHidden', e.currentTarget.checked)}
          />
          Hide venue and address from the public
        </label>
        <Show when={event.locationHidden}>
          <label>
            Public location label
            <input
              placeholder="Location hidden"
              value={event.label}
              onInput={(e) => set('label', e.currentTarget.value)}
            />
          </label>
          <p>Check that the description, vendor list and other public fields do not reveal the venue.</p>
        </Show>
      </section>
      <section>
        <h2>People and Partners</h2>
        {picker('hosts')}
        {picker('vendors')}
        {picker('speakers')}
      </section>
      <section>
        <h2>Agenda</h2>
        <p>Times are in minutes from the start of the event.</p>
        <Index each={agenda()}>
          {(line, i) => (
            <div class="admin-agenda">
              <div class="admin-row">
                <label>
                  Minutes
                  <input
                    type="number"
                    min="0"
                    required
                    value={line()[0]}
                    onInput={(e) => set('agenda', i, 0, e.currentTarget.valueAsNumber)}
                  />
                </label>
                <label>
                  Activity
                  <input required value={line()[1]} onInput={(e) => set('agenda', i, 1, e.currentTarget.value)} />
                </label>
                <Order
                  index={i}
                  name={'activity ' + (i + 1)}
                  count={agenda().length}
                  move={(to) => set('agenda', move(agenda(), i, to))}
                  remove={() =>
                    set(
                      'agenda',
                      agenda().filter((_, j) => i !== j)
                    )
                  }
                />
              </div>
              <label>
                Notes
                <input value={line()[2] ?? ''} onInput={(e) => set('agenda', i, 2, e.currentTarget.value)} />
              </label>
            </div>
          )}
        </Index>
        <button type="button" class="admin-secondary" onClick={() => set('agenda', [...agenda(), [0, '']])}>
          + Add activity
        </button>
      </section>
      <section>
        <h2>Calendar Alerts</h2>
        <p>Included in downloaded .ics files. Calendar app settings may override alerts.</p>
        <div class="admin-tools">
          <For each={[15, 30, 60, 1440, 10080]}>
            {(n) => (
              <button
                class="admin-secondary"
                type="button"
                disabled={event.reminders.includes(n)}
                onClick={() => addReminder(n)}
              >
                {n === 10080 ? '1 week before' : reminderText(n)}
              </button>
            )}
          </For>
        </div>
        <div class="admin-row">
          <label>
            Custom alert
            <input
              type="number"
              min="1"
              max="525600"
              value={amount()}
              onInput={(e) => setAmount(e.currentTarget.valueAsNumber)}
            />
          </label>
          <label>
            Unit
            <select onChange={(e) => setUnit(Number(e.currentTarget.value))}>
              <option value="1">Minutes</option>
              <option value="60">Hours</option>
              <option value="1440">Days</option>
            </select>
          </label>
          <button
            class="admin-secondary"
            type="button"
            disabled={!(amount() * unit() > 0 && amount() * unit() <= 525600)}
            onClick={() => addReminder(amount() * unit())}
          >
            + Add alert
          </button>
        </div>
        <For each={event.reminders}>
          {(n) => (
            <div class="admin-line">
              {reminderText(n)}
              <button
                type="button"
                aria-label={'Remove ' + reminderText(n)}
                onClick={() =>
                  set(
                    'reminders',
                    event.reminders.filter((x) => x !== n)
                  )
                }
              >
                <Icon name="close" />
              </button>
            </div>
          )}
        </For>
      </section>
      <div class="admin-save">
        <Show when={error() && !scheduling()}>
          <p role="alert">{error()}</p>
        </Show>
        <Show when={props.scheduled && dirty()}>
          <p class="admin-warning">The last saved version will go live at {publicationTime(initial.publish_at!, event.timeZone)}.</p>
        </Show>
        <Show when={initial.publish_at && live() && dirty()}>
          <p role="status">This event is live. Save changes to update the public listing.</p>
        </Show>
        <div class="admin-tools">
          <Show when={!live()}>
            <span class="draft-status" role="status">
              {saving() ? 'Saving…' : failed() ? 'Couldn’t save · ' + failed() : dirty() ? 'Unsaved changes'
                : version().updated_at ? savedTime(version().updated_at!) : 'New draft'}
              <Show when={failed() && !saving()}>
                <button type="button" class="admin-link" onClick={() => void flush()}>Retry</button>
              </Show>
            </span>
          </Show>
          <EventPreview event={currentEvent} workspace={props.workspace} />
          <Show when={!live()}>
            <button class="admin-secondary" type="button" onClick={openSchedule}>{props.scheduled ? 'Reschedule' : 'Schedule'}</button>
          </Show>
          <Show when={initial.published}>
            <button class="admin-secondary" type="button" onClick={() => void save(false)}>
              {props.scheduled ? 'Cancel schedule' : 'Unpublish'}
            </button>
          </Show>
          <button class="button" type="button" onClick={() => void save(true)}>
            {props.scheduled ? 'Publish now' : live() ? 'Save changes' : 'Publish event'}
          </button>
        </div>
      </div>
    </form>
    <dialog ref={schedule} class="admin-dialog" aria-labelledby="publication-title"
      onClose={() => { setScheduling(false); setError(''); }}
      onCancel={e => { if (busy()) e.preventDefault(); }}>
      <form onSubmit={e => { e.preventDefault(); void save(true, date()); }}>
        <h2 id="publication-title">{props.scheduled ? 'Reschedule publication' : 'Schedule publication'}</h2>
        <label>Publish date and time ({event.timeZone})
          <input type="datetime-local" required value={date()} onInput={e => { setDate(e.currentTarget.value); setError(''); }}/>
        </label>
        <Show when={publication()}>{time => <p>Goes live on {publicationTime(time(), event.timeZone)}.</p>}</Show>
        <Show when={scheduling() && error()}><p role="alert">{error()}</p></Show>
        <div class="admin-tools">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={() => schedule.close()}>Cancel</button>
          <button class="button" disabled={busy()}>Confirm schedule</button>
        </div>
      </form>
    </dialog>
  </>);
}
