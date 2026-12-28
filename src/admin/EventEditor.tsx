import { EventPhotos, PosterPosition } from './EventMedia';
import { asTemplate, type Template } from '../shared/admin';
import { PreviewLink, previewListing } from './EventPreview';
import { createEffect, createMemo, createSignal, For, Match, on, onCleanup, Show, Switch, type JSX } from 'solid-js';
import { createStore, unwrap } from 'solid-js/store';
import type { AdminEvent, Directory, Workspace } from '../shared/admin';
import { can, type Permission } from '../shared/permissions';
import { isMainHost } from '../shared/events';
import site from '../content/site.json';
import { EventPoster, sampleDesign } from '../components/EventPoster';
import { Address, ImageUpload } from './Fields';
import { Agenda, DateAndTime } from './Schedule';
import { AdminDialog, askText, confirmAction } from './Dialog';
import { api, instant, labels, localTime, missingForPublication, publicationQuestion, publicationTime, readSchedule, savedTime, templateSchedule, writeSchedule, type Schedule } from './editor';
import { Icon } from '../components/Icon';
import { move, Order } from './Order';
import { Message } from './Messages';

const reminderText = (minutes: number) => {
  const [n, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, 'day']
      : minutes % 60 === 0
        ? [minutes / 60, 'hour']
        : [minutes, 'minute'];
  return n + ' ' + unit + (n === 1 ? '' : 's') + ' before';
};

export function EventEditor(props: {
  initial: AdminEvent;
  template?: Template;
  storeTemplate: (template:Template)=>void;
  workspace: Workspace;
  path: string;
  register: (editor: { listing: () => ReturnType<typeof previewListing>; attach: (kind: Directory, id: string) => void }) => void;
  close: () => void;
  saved: () => Promise<void>;
  locked: boolean;
  scheduled: boolean;
  guard: (check?: () => Promise<boolean>) => void;
  draftSaved: (draft: AdminEvent) => void;
}) {
  const initial = props.initial;
  const may = (permission: Permission) => can(props.workspace.session, permission);
  const [templateId, setTemplateId] = createSignal(props.template?.id || undefined);
  const [templateName,setTemplateName] = createSignal(props.template?.data.name || '');
  const [templateSummary,setTemplateSummary] = createSignal(props.template?.data.summary || '');
  const [notice,setNotice] = createSignal('');
  const listing = () => previewListing(event, props.workspace);
  async function saveTemplate() {
    const name = props.template ? templateName() : await askText({ title: 'Save as Template', action: 'Save Template', icon: 'save',
      field: { label: 'Template Name', value: event.title, placeholder: 'Monthly coffee meetup', maxLength: 100 } });
    if (!name?.trim() || busy()) return;
    if (uploading()) return setError('Wait for uploads to finish.');
    const trigger = document.activeElement as HTMLElement | null;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const row = await api<Template>('templates',{id:templateId(),name,summary:props.template && templateSummary(),event:asTemplate({...event,...templateSchedule(schedule),title:event.title || name})});
      props.storeTemplate(row);
      if (props.template) {setTemplateId(row.id); setSaved(snapshot());}
      setNotice('Template saved.');
    } catch (err) {setError((err as Error).message);}
    finally {
      setBusy(false);
      // The form is inert while this runs, which drops focus.
      trigger?.focus({ preventScroll: true });
    }
  }
  const live = () => initial.published && !props.scheduled;
  const autosaves = () => !props.template && !live();
  const [date, setDate] = createSignal('');
  const [scheduling, setScheduling] = createSignal(false);
  const publication = () => {
    try { return instant(date(), event.timeZone, false); }
    catch { return null; }
  };
  // Third Spæce hosts every event, so it is attached from the start and can't be moved or removed.
  const mainHost = props.workspace.hosts.find((row) => isMainHost(row.data))?.id;
  const [event, set] = createStore<AdminEvent>({
    ...structuredClone(unwrap(initial)),
    hosts: [...(mainHost ? [mainHost] : []), ...initial.hosts.filter((id) => id !== mainHost)],
    // Templates saved before collaborator support omit these fields.
    collaborators: [...(initial.collaborators ?? [])],
    collaboratorRoles: { ...initial.collaboratorRoles },
    title: !initial.published && initial.title === 'Untitled event' ? '' : initial.title,
  });
  // Dates, times and the agenda depend on each other, so they are edited here and written back on save.
  const [schedule, setSchedule] = createStore<Schedule>(readSchedule(structuredClone(unwrap(initial))));
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [amount, setAmount] = createSignal(30);
  const [unit, setUnit] = createSignal(1);
  let form!: HTMLFormElement;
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
      ...writeSchedule(schedule, event.timeZone),
      address: event.venue_id ? {} : event.address,
    };
  }
  const snapshot = createMemo(() => JSON.stringify([event, schedule, templateName(), templateSummary()]));
  // Nothing is stored until the first edit or Save Event, so opening a template by mistake leaves no draft behind.
  const [saved, setSaved] = createSignal(snapshot());
  createEffect(on(snapshot, () => setNotice(''), { defer: true }));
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
    if (props.template || live() || props.locked || busy()) return;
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
    const trigger = document.activeElement as HTMLElement | null;
    let leaving = false;
    setBusy(true);
    try {
      if (!props.template && !live() && await flush()) return leaving = true;
      if (props.locked) return false;
      leaving = (!dirty() && !retry) || await confirmAction({ title: 'Discard Changes', action: 'Discard Changes', cancel: 'Keep Editing',
        destructive: true, message: 'Discard unsaved changes and leave this ' + (props.template ? 'template' : 'event') + '?' });
      return leaving = leaving && !props.locked;
    } finally {
      setBusy(false);
      if (!leaving) trigger?.focus({ preventScroll: true });
    }
  });
  onCleanup(() => {
    props.guard();
    window.removeEventListener('beforeunload', beforeUnload);
  });
  async function saveDraft() {
    if (uploading()) return setError('Wait for the image upload to finish.');
    setError('');
    if (!version().id) setSaved('');
    if (await flush()) setNotice(props.scheduled ? 'Changes saved.' : 'Event saved as a private draft.');
  }
  /** Keeps a live event open after its changes are saved. */
  async function saveLive() {
    if (busy() || !form.reportValidity()) return;
    if (uploading()) return setError('Wait for the image upload to finish.');
    const trigger = document.activeElement as HTMLElement | null;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      // A draft can still be saving when its schedule makes it live.
      if (pending) await pending;
      const state = snapshot();
      if (event.area && listing().location==='Location hidden') throw Error('Enter region, city and state for this location.');
      const item = { ...currentEvent(), ...version(), published: true, publish_at: null };
      const result = await api<{ id: string; updated_at: string }>('events', { ...item, from_schedule: false });
      setVersion(result);
      props.draftSaved({ ...JSON.parse(JSON.stringify(item)), ...result });
      setSaved(state);
      setNotice('Changes saved.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      trigger?.focus({ preventScroll: true });
    }
  }
  function openSchedule() {
    if (!form.reportValidity()) return;
    setError('');
    setDate(localTime(initial.publish_at ?? null, event.timeZone, false));
    setScheduling(true);
  }
  function closeSchedule() {
    setScheduling(false);
    setError('');
  }
  createEffect(() => {
    if (live() && scheduling()) closeSchedule();
  });
  async function save(published: boolean, scheduleDate?: string) {
    if (busy() || !form.reportValidity()) return;
    if (uploading()) {
      setError('Wait for the image upload to finish.');
      return;
    }
    const from_schedule = props.scheduled;
    // Choosing a time in the Schedule dialog is already a confirmation.
    if (!scheduleDate) {
      setError('');
      if (published) {
        try {
          const [missing] = missingForPublication(currentEvent());
          if (missing) return setError(missing);
        } catch (err) { return setError((err as Error).message); }
      }
      if (!await confirmAction(publicationQuestion(published, !!from_schedule))) return;
    }
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      if (published && event.area && listing().location==='Location hidden') throw Error('Enter region, city and state for this location.');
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
  const venueAddress = () => {
    const venue = props.workspace.venues.find((v) => v.id === event.venue_id)?.data;
    return venue && [venue.street, venue.suite, venue.city, [venue.state, venue.zip].filter(Boolean).join(' '), venue.country].filter(Boolean).join(', ');
  };
  function attachRecord(kind: Directory, id: string) {
    if (kind === 'venues') set('venue_id', id || null);
    else if (id && !event[kind].includes(id)) set(kind, [...event[kind], id]);
  }
  props.register({ listing: () => previewListing(currentEvent(), props.workspace), attach: attachRecord });
  /** `beside` holds another field that shares the row, before Add. */
  function picker(kind: Directory, beside?: JSX.Element) {
    const single = kind === 'venues';
    const fixed = kind === 'hosts' ? 1 : 0;
    const selected = () => (kind === 'venues' ? (event.venue_id ? [event.venue_id] : []) : event[kind].filter((id) => id !== mainHost));
    const change = (ids: string[]) => kind !== 'venues' && set(kind, fixed && mainHost ? [mainHost, ...ids] : ids);
    return (
      <div class="admin-picker">
        <div class="admin-row">
          <label>
            {single ? labels[kind] : 'Choose a ' + labels[kind]}
            <select
              onChange={(e) => {
                attachRecord(kind, e.currentTarget.value);
                if (!single) e.currentTarget.value = '';
              }}
            >
              <option value="" selected={!selected().length}>
                {single ? 'Custom Location' : 'Select to Attach'}
              </option>
              <For each={props.workspace[kind].filter((r) => single || (r.id !== mainHost && !selected().includes(r.id)))}>
                {(r) => (
                  <option value={r.id} selected={single && r.id === event.venue_id}>
                    {r.data.name}
                  </option>
                )}
              </For>
            </select>
          </label>
          {beside}
          <Show when={may(`${kind}.create`)}>
            <a class="admin-secondary" href={props.path + "/" + kind + "/new"} aria-label={'Add New ' + labels[kind]}>
              <Icon name="plus" /> Add
            </a>
          </Show>
        </div>
        <Show when={fixed}>
          <div class="admin-person">
            <span class="admin-person-number">1</span>
            <div>
              <span class="admin-person-name">{site.name}</span>
              <span class="admin-person-note">Always a host</span>
            </div>
          </div>
        </Show>
        <Show when={kind !== 'venues'}>
          <For each={selected()}>
            {(id, i) => {
              const name = () => props.workspace[kind].find((row) => row.id === id)?.data.name || 'Missing entry';
              return (
                <div class="admin-person">
                  <span class="admin-person-number">{i() + 1 + fixed}</span>
                  <div>
                    <span class="admin-person-name">{name()}</span>
                    <Show when={kind === 'collaborators'}>
                      <input aria-label={'Role for ' + name()} placeholder="Role (optional)" maxLength={250}
                        value={event.collaboratorRoles[id] ?? ''}
                        onInput={(e) => set('collaboratorRoles', id, e.currentTarget.value)} />
                    </Show>
                  </div>
                  <Order
                    index={i()}
                    count={selected().length}
                    name={name()}
                    move={(to) => change(move(selected(), i(), to))}
                    remove={() => {
                      if (kind === 'collaborators') set('collaboratorRoles', id, undefined);
                      change(selected().filter((v) => v !== id));
                    }}
                  />
                </div>
              );
            }}
          </For>
        </Show>
      </div>
    );
  }

  // Drafts save themselves, so only live events and templates can have changes to cancel.
  const settled = () => autosaves() || !dirty();
  return (<>
    <form
      class="admin-editor"
      ref={form}
      inert={busy()}
      onSubmit={(e) => e.preventDefault()}
    >
      <div class="admin-topbar">
        <h1>{props.template ? (templateId() ? 'Edit Template' : 'New Template') : event.id ? 'Edit Event' : 'New Event'}</h1>
        <Show when={!props.template && !live()}>
          <span class="draft-status" role="status">
            {saving() ? 'Saving…' : failed() ? 'Couldn’t save: ' + failed() : dirty() ? 'Unsaved changes'
              : version().updated_at ? savedTime(version().updated_at!) : 'New draft'}
            <Show when={failed() && !saving()}>
              <button type="button" class="admin-link" onClick={() => void flush()}>Retry</button>
            </Show>
          </span>
        </Show>
        <button type="button" class="admin-secondary" onClick={props.close}>
          <Icon name={settled() ? 'arrow-left' : 'close'} /> {settled() ? 'Exit' : 'Cancel'}
        </button>
      </div>
      <Show when={props.scheduled}>
        <p class="admin-warning">Scheduled for {publicationTime(initial.publish_at!, event.timeZone)}. Only saved changes will go live.</p>
      </Show>
      <section>
        <div class="admin-row admin-section-top">
          <h2>Event Information</h2>
          <Show when={!props.template}>
            <div class="admin-switch" role="group" aria-label="Registration">
              <button type="button" aria-pressed={!event.registrationClosed} onClick={() => set('registrationClosed', false)}>Registration Open</button>
              <button type="button" aria-pressed={event.registrationClosed} onClick={() => set('registrationClosed', true)}>Registration Closed</button>
            </div>
          </Show>
        </div>
        <Show when={props.template}><label>Template Name<input maxlength="100" placeholder="Monthly coffee meetup" value={templateName()} onInput={e=>setTemplateName(e.currentTarget.value)}/></label>
          <label>Template Summary (Optional)<input maxlength="200" placeholder="When to use this template" value={templateSummary()} onInput={e=>setTemplateSummary(e.currentTarget.value)}/></label></Show>
        <label>
          Event Title
          <input
            required
            maxlength="180"
            placeholder="Coffee and Conversation"
            value={event.title}
            onInput={(e) => set('title', e.currentTarget.value)}
          />
        </label>
        <label>
          Short Summary
          <textarea rows="2" placeholder="One or two sentences for event cards" value={event.summary ?? ''} onInput={(e) => set('summary', e.currentTarget.value)} />
        </label>
        <label>
          Description
          <textarea
            rows="7"
            placeholder="Tell people what the event is about…"
            value={event.description}
            onInput={(e) => set('description', e.currentTarget.value)}
          />
        </label>
        <label>
          What to Expect (Optional)
          <textarea rows="4" maxlength="5000" placeholder="Come as you are. We’ll start with introductions…" aria-describedby="expectations-help"
            value={event.whatToExpect ?? ''} onInput={(e) => set('whatToExpect', e.currentTarget.value)} />
        </label>
        <small id="expectations-help">Describe the atmosphere, introductions, activities, what to bring and who can attend. Leave out private venue details.</small>
        <Show when={!props.template}><label>
          Past Event Recap (Optional)
          <textarea rows="3" placeholder="Share how the event went…" value={event.recap ?? ''} onInput={(e) => set('recap', e.currentTarget.value)} />
        </label></Show>
        <Show when={!props.template}>
        <ImageUpload label="Event Poster" value={event.photo} change={photo=>set({photo,crop:null})}
          poster={sampleDesign(listing()) && <EventPoster event={listing()}/>}/>
        <PosterPosition listing={listing()} change={crop=>set('crop',crop)}/>
        <label>
          Registration URL
          <input
            type="url"
            placeholder="https://luma.com/…"
            value={event.url}
            onInput={(e) => set('url', e.currentTarget.value)}
          />
        </label></Show>
      </section>
      <DateAndTime schedule={schedule} set={setSchedule} zone={event.timeZone} setZone={(zone) => set('timeZone', zone)} template={!!props.template} />
      <section>
        <h2>Location</h2>
        {picker('venues', (
          <label>Location Visibility
            <select value={event.area ? 'area' : event.locationHidden ? 'custom' : 'full'}
              onChange={e=>set({area:e.currentTarget.value==='area',locationHidden:e.currentTarget.value!=='full'})}>
              <option value="full">Full Venue and Address</option>
              <option value="area">Region, City and State Only</option>
              <option value="custom">Custom Public Label</option>
            </select>
          </label>
        ))}
        <Show when={!event.venue_id}>
          <Address custom value={event.address} change={(k, v) => set('address', k, v)} />
        </Show>
        <Show when={event.locationHidden && !event.area}>
          <label>
            Public Location Label
            <input
              placeholder="Location hidden"
              value={event.label}
              onInput={(e) => set('label', e.currentTarget.value)}
            />
          </label>
        </Show>
        <div class="admin-location">
          <Show when={event.venue_id}>
            <p><strong>Venue Address:</strong> {venueAddress() || 'Not entered'}</p>
          </Show>
          <p><strong>Shown Publicly As:</strong> {listing().location || 'Not entered'}</p>
        </div>
        <Show when={event.locationHidden}>
          <p>Check posters, descriptions, captions and linked organizations for private venue details. Uploaded images cannot be redacted automatically.</p>
        </Show>
      </section>
      <For each={['hosts', 'vendors', 'collaborators', 'speakers'] as const}>
        {(kind) => <section><h2>{labels[kind]}s</h2>{picker(kind)}</section>}
      </For>
      <Agenda schedule={schedule} set={setSchedule} zone={event.timeZone} />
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
                <Icon name="plus" /> {n === 10080 ? '1 Week Before' : reminderText(n).replace(/\b[a-z]/g, c => c.toUpperCase())}
              </button>
            )}
          </For>
        </div>
        <div class="admin-row">
          <label>
            Custom Alert
            <input
              type="number"
              min="1"
              max="525600"
              placeholder="30"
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
            <Icon name="plus" /> Add Alert
          </button>
        </div>
        <div class="admin-alerts"><For each={event.reminders}>
          {(n) => (
            <div class="admin-alert-row">
              <div class="admin-alert">
                <Icon name="time" />
                <span>{reminderText(n)}</span>
              </div>
              <button
                type="button"
                class="admin-secondary admin-square admin-remove"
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
        </For></div>
      </section>
      <Show when={!props.template}><EventPhotos items={event.gallery || []} change={items=>set('gallery',items)}/></Show>
      <Message tone="success" text={notice()} close={() => setNotice('')} />
      <Message tone="error" text={scheduling() ? '' : error()} close={() => setError('')} />
      <div class="admin-save">
        <Show when={props.scheduled && dirty()}>
          <p class="admin-warning">The last saved version will go live at {publicationTime(initial.publish_at!, event.timeZone)}.</p>
        </Show>
        <Show when={initial.publish_at && live() && dirty()}>
          <p role="status">This event is live. Save changes to update the public listing.</p>
        </Show>
        <Show when={!props.template}>
          <div class="admin-group" role="group" aria-label="Event actions">
            <Show when={may('templates.create')}>
              <button type="button" class="admin-secondary" onClick={saveTemplate}><Icon name="save" /> Save as Template</button>
            </Show>
            <PreviewLink href={props.path + "/preview"} />
            <Show when={version().id && may('attendees.read')}>
              <a class="admin-secondary" href={'/admin/events/' + version().id + '/attendance'}><Icon name="attendance" /> Attendance</a>
            </Show>
            <Show when={may('events.publish') && !live()}>
              <button class="admin-secondary" type="button" onClick={openSchedule}><Icon name="date" /> {props.scheduled ? 'Reschedule' : 'Schedule'}</button>
              <button class="admin-secondary admin-publish" type="button" onClick={() => void save(true)}>
                <Icon name="globe" /> {props.scheduled ? 'Publish Now' : 'Publish'}
              </button>
            </Show>
            <Show when={may('events.publish') && initial.published}>
              <button class="admin-secondary admin-takedown" type="button" onClick={() => void save(false)}>
                <Icon name={props.scheduled ? 'close' : 'unpublish'} />{' '}
                {props.scheduled ? 'Cancel Schedule' : 'Unpublish'}
              </button>
            </Show>
          </div>
        </Show>
        <Switch>
          <Match when={props.template}>
            <button type="button" class="button" disabled={!templateName().trim()} onClick={saveTemplate}>
              <Icon name="save" /> Save Template
            </button>
          </Match>
          <Match when={!live()}>
            <button type="button" class="button" onClick={() => void saveDraft()}><Icon name="save" /> Save Event</button>
          </Match>
          <Match when={may('events.publish')}>
            <button type="button" class="button" onClick={() => void saveLive()}><Icon name="save" /> Save Changes</button>
          </Match>
        </Switch>
      </div>
    </form>
    <Show when={scheduling()}><AdminDialog title={props.scheduled ? 'Reschedule Publication' : 'Schedule Publication'}
      close={closeSchedule} busy={busy()}>
      <form onSubmit={e => { e.preventDefault(); void save(true, date()); }}>
        <label>Publish Date and Time ({event.timeZone})
          <input type="datetime-local" required value={date()} onInput={e => { setDate(e.currentTarget.value); setError(''); }}/>
        </label>
        <Show when={publication()}>{time => <p>Goes live on {publicationTime(time(), event.timeZone)}.</p>}</Show>
        <Show when={error()}><p role="alert">{error()}</p></Show>
        <div class="admin-dialog-actions">
          <button type="button" class="admin-secondary" disabled={busy()} onClick={closeSchedule}>Cancel</button>
          <button class="button" disabled={busy()}>Confirm Schedule</button>
        </div>
      </form>
    </AdminDialog></Show>
  </>);
}
