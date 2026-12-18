import { EventLink } from '../components/EventLink';
import { EventPreview } from './EventPreview';
import { editorPath, isEditor, login, paths, returnPath, tabFor } from '../shared/adminRoutes';
import { EventDialog, type EventAction } from './EventDialog';
import { createEffect, createSignal, For, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { Icon } from '../components/Icon';
import type { AdminEvent, Directory, RecordItem, Workspace } from '../shared/admin';
import { api, labels, linked, newEvent, publicationTime } from './editor';
import { ProfileDialog, type ProfileEdit } from './Fields';
import { EventEditor } from './EventEditor';
import './admin.css';

const tabs = {
  dashboard: 'house',
  events: 'date',
  archived: 'archive',
  hosts: 'people',
  vendors: 'store',
  venues: 'location',
  speakers: 'comments',
} as const;
type Tab = keyof typeof tabs;
const title = (text: string) => (text === 'archived' ? 'Archived Events' : text[0].toUpperCase() + text.slice(1));
const Logo = () => <img src="/brand/wide.svg" width="172" height="29" alt="Third Spæce" />;

function SignIn(props: { onSuccess: () => void | Promise<void> }) {
  const [message, setMessage] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [step, setStep] = createSignal<{ qr?: string; secret?: string }>();
  let code: HTMLInputElement | undefined;
  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy()) return;
    setBusy(true);
    setMessage('');
    try {
      if (!step()) {
        const data = Object.fromEntries(new FormData(e.currentTarget));
        const { enrolled } = await api<{ enrolled: boolean }>('login', data);
        setStep(enrolled ? {} : await api<{ qr: string; secret: string }>('mfa/enroll', {}));
        code?.focus({ preventScroll: true });
        return;
      }
      const value = code!.value;
      const { challenge } = await api<{ challenge: string }>('mfa/challenge', {});
      await api('mfa/verify', { challenge, code: value });
      await props.onSuccess();
    } catch (err) {
      setMessage((err as Error).message);
      code?.select();
    } finally {
      setBusy(false);
    }
  }
  async function back() {
    setBusy(true);
    setMessage('');
    try {
      await api('logout', {});
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setStep(undefined);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} class="admin-auth" aria-busy={busy()}>
      <Logo />
      <Show when={step()} fallback={<>
        <h1>Admin Sign In</h1>
        <label>Email address<input type="email" name="email" required autocomplete="username" /></label>
        <label>Password<input type="password" required name="password" autocomplete="current-password" /></label>
      </>}>
        <h1>{step()?.qr ? 'Set Up Two-Factor Authentication' : 'Verify Your Identity'}</h1>
        <Show when={step()?.qr} fallback={<p>Enter the six-digit code from your authenticator app.</p>}>
          {(qr) => <>
            <p>Scan this QR code with Google Authenticator, Microsoft Authenticator or 1Password. Then enter the six-digit code.</p>
            <img class="admin-qr" width="192" height="192" alt="Authenticator setup QR code"
              src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr())} />
            <details><summary>Enter a setup key instead</summary><code>{step()?.secret}</code></details>
          </>}
        </Show>
        <label>Verification code
          <input ref={code} name="code" required inputmode="numeric" autocomplete="one-time-code"
            pattern="[0-9]{6}" placeholder="000000" onInput={e => {
              e.currentTarget.value = e.currentTarget.value.replace(/\s/g, '');
            }} />
        </label>
      </Show>
      <Show when={message()}><p role="alert">{message()}</p></Show>
      <button class="button" disabled={busy()}>
        {busy() ? 'Checking…' : step() ? 'Verify' : 'Sign In'}
      </button>
      <Show when={step()}>
        <button type="button" disabled={busy()} onClick={back}>Back to Sign In</button>
      </Show>
    </form>
  );
}

function Skeleton() {
  const path = location.pathname;
  return (
    <>
      <span class="sr-only" role="progressbar" aria-label="Loading admin" />
      <div class="admin-skeleton calendar-skeleton" aria-hidden="true">
        <aside>
          <For each={Object.keys(tabs)}>{() => <span />}</For>
        </aside>
        <main classList={{ 'admin-editor': isEditor(path) }}>
          <div class="admin-row">
            <span />
            <span />
          </div>
          <Show when={path === paths.dashboard}>
            <div class="admin-stats">
              <span />
              <span />
              <span />
              <span />
            </div>
          </Show>
          <For each={[1, 2, 3, 4]}>{() => <span />}</For>
        </main>
      </div>
    </>
  );
}

export default function Admin() {
  const [workspace, setWorkspace] = createSignal<Workspace>();
  const [loading, setLoading] = createSignal(location.pathname !== login);
  const [now, setNow] = createSignal(Date.now());
  createEffect(() => {
    const deadlines = workspace()
      ?.events.flatMap((e) => [Date.parse(e.end || ''), Date.parse(e.publish_at || '')])
      .filter((time) => time > now());
    if (!deadlines?.length) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(2147483647, Math.min(...deadlines) - Date.now() + 1)
    );
    onCleanup(() => window.clearTimeout(timer));
  });
  const ended = (e: AdminEvent) => !!e.end && Date.parse(e.end) <= now();
  function status(e: AdminEvent) {
    if (e.archived_at) return 'Archived';
    if (!e.published) return 'Draft';
    if (e.publish_at && Date.parse(e.publish_at) > now()) return 'Scheduled';
    return ended(e) ? 'Past' : 'Upcoming';
  }
  const [selection, setSelection] = createSignal<EventAction>();
  const [tab, setTab] = createSignal<Tab>('dashboard');
  const [menu, setMenu] = createSignal(false);
  const [search, setSearch] = createSignal('');
  const [filter, setFilter] = createSignal('All');
  const [event, setEvent] = createSignal<AdminEvent>();
  const [profile, setProfile] = createSignal<ProfileEdit>();
  const [locked, setLocked] = createSignal(false);
  const [message, setMessage] = createSignal('');
  const [error, setError] = createSignal('');
  const data = () => workspace()!;
  const directory = () => tab() as Directory;
  let editorUrl = location.pathname;
  function show(path: string, filter = 'All') {
    editorUrl = path;
    const next = tabFor(path) ?? 'dashboard';
    setSelection(undefined);
    setTab(next);
    setMenu(false);
    setSearch('');
    setFilter(filter);
    setMessage('');
    setError('');
    setProfile(undefined);
    setEvent(undefined);
    const match = editorPath.exec(path);
    if (path === '/admin/events/new') setEvent(newEvent());
    if (match) {
      const row = workspace()?.events.find((e) => e.id === match[1]);
      if (!row || row.archived_at) {
        history.replaceState(null, '', paths.events);
        setError(row ? 'Restore this event from Archived Events before editing.' : 'Event not found.');
      } else
        setEvent(
          match[2] === 'edit'
            ? row
            : {
                ...row,
                id: undefined,
                updated_at: undefined,
                seed_key: null,
                published: false,
                publish_at: null,
                title: row.title + ' (copy)',
              }
        );
    }
    window.scrollTo(0, 0);
  }
  let guard: (() => Promise<boolean>) | undefined;
  let navigation = 0;
  async function go(path: string, pop = false, filter = 'All') {
    const current = ++navigation;
    try {
      await api('session');
      if (current !== navigation || !workspace()) return;
      if (guard && !await guard()) {
        if (pop) history.pushState(null, '', editorUrl);
        return;
      }
      if (current !== navigation || !workspace()) return;
      if (!pop && location.pathname !== path) history.pushState(null, '', path);
      show(path, filter);
    } catch (err) {
      if (pop && event()) history.pushState(null, '', editorUrl);
      if (workspace() && !locked()) setError((err as Error).message);
    }
  }
  function navigate(next: Tab, filter = 'All') {
    void go(paths[next], false, filter);
  }
  function leave(target = login) {
    navigation++;
    refresh++;
    history.replaceState(null, '', target);
    setLocked(false);
    setWorkspace(undefined);
    show(paths.dashboard);
  }
  function expire() {
    if (event() || profile()) {
      setLocked(true);
      return;
    }
    if (location.pathname !== login) {
      leave(login + '?next=' + encodeURIComponent(location.pathname));
      setError('Session expired. Sign in again.');
    }
  }
  let refresh = 0;
  async function load() {
    const request = ++refresh;
    const rows = await api<Workspace>('workspace');
    if (request !== refresh) return;
    setNow(Date.now());
    setWorkspace(rows);
    setError('');
  }
  async function openPage() {
    if (location.pathname === login) history.replaceState(null, '', returnPath(location.search));
    setLoading(true);
    try {
      await load();
      show(location.pathname);
    } catch (err) {
      if (location.pathname !== login) {
        leave(login + '?next=' + encodeURIComponent(location.pathname));
        setError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }
  function back() {
    if (!workspace() || !tabFor(location.pathname)) return location.reload();
    void go(location.pathname, true);
  }
  function resumed(e: PageTransitionEvent) {
    if (e.persisted) location.reload();
  }
  onMount(() => {
    window.addEventListener('admin-expired', expire);
    window.addEventListener('popstate', back);
    window.addEventListener('pageshow', resumed);
    if (location.pathname !== login) void openPage();
  });
  onCleanup(() => {
    window.removeEventListener('admin-expired', expire);
    window.removeEventListener('popstate', back);
    window.removeEventListener('pageshow', resumed);
  });
  const [signingOut, setSigningOut] = createSignal(false);
  async function logout() {
    if (signingOut() || (guard && !await guard())) return;
    setSigningOut(true);
    try {
      await api('logout', {});
      leave();
    } catch {
      setError('Could not sign out. Try again.');
    } finally {
      setSigningOut(false);
    }
  }
  function openAction(trigger: HTMLButtonElement, event: AdminEvent, action: EventAction['action']) {
    trigger.focus({ preventScroll: true });
    setSelection({ event, action });
  }
  function edit(e: AdminEvent) {
    void go('/admin/events/' + e.id + '/edit');
  }
  async function completed(text: string) {
    setSelection(undefined);
    setMessage(text);
    try {
      await load();
    } catch {
      setError('The change was saved. Reload to refresh the list.');
    }
  }
  const events = () =>
    data()
      .events.filter((e) => !!e.archived_at === (tab() === 'archived'))
      .sort((a, b) => {
        if (status(a) === 'Past' && status(b) === 'Past') return Date.parse(b.start!) - Date.parse(a.start!);
        if (status(a) === 'Past') return 1;
        if (status(b) === 'Past') return -1;
        return Date.parse(a.start || '9999-01-01') - Date.parse(b.start || '9999-01-01');
      });
  const uses = (kind: Directory, id: string) =>
    data()
      .events.filter((e) => linked(e, kind, id))
      .map((e) => e.title);
  function saveProfile(row: RecordItem) {
    const kind = profile()!.kind;
    setWorkspace({ ...data(), [kind]: [...data()[kind].filter((r) => r.id !== row.id), row] });
    if (!event()) {
      setMessage(labels[kind] + ' saved.');
      void load().catch((err) => setError(err.message));
    }
  }
  async function remove(kind: Directory, id: string, name: string) {
    if (!confirm('Permanently delete “' + name + '”? This cannot be undone.')) return;
    try {
      await api(kind + '/' + id, undefined, 'DELETE');
      await load();
      setMessage('Deleted “' + name + '”.');
    } catch (err) {
      setError((err as Error).message);
    }
  }
  const matches = (name: string) => name.toLowerCase().includes(search().toLowerCase().trim());
  function list() {
    const rows = () =>
      tab() === 'dashboard'
        ? events()
            .filter((e) => status(e) === 'Upcoming')
            .slice(0, 5)
        : events().filter((e) => matches(e.title) && (filter() === 'All' || status(e) === filter()));
    return (
      <div class="admin-list">
        <For each={rows()} fallback={<p>No matching events.</p>}>
          {(e) => (
            <div class="admin-line">
              <div class="admin-main">
                <button
                  class="admin-name"
                  onClick={(ev) => (e.archived_at ? openAction(ev.currentTarget, e, 'view') : edit(e))}
                >
                  {e.title}
                </button>
                <p>
                  {e.start
                    ? new Date(e.start).toLocaleString('en-US', {
                        dateStyle: 'medium',
                        timeStyle: e.allDay ? undefined : 'short',
                        timeZone: e.timeZone,
                      })
                    : 'Date pending'}
                  {e.seed_key ? ' · Sample' : ''}
                </p>
                <Show when={status(e) === 'Scheduled'}>
                  <p>Publishes {publicationTime(e.publish_at!, e.timeZone)}</p>
                </Show>
              </div>
              <span class="admin-status" data-status={status(e)}>
                {status(e)}
              </span>
              <div class="admin-tools">
                <Show
                  when={!e.archived_at}
                  fallback={
                    <>
                      <button onClick={(ev) => openAction(ev.currentTarget, e, 'view')}>View</button>
                      <button onClick={(ev) => openAction(ev.currentTarget, e, 'restore')}>Restore</button>
                    </>
                  }
                >
                  <Show when={status(e) === 'Upcoming' || status(e) === 'Past'}>
                    <EventLink id={e.id!}/>
                  </Show>
                  <Show when={!e.published || !ended(e)}>
                    <EventPreview event={() => e} workspace={data()} />
                  </Show>
                  <button onClick={() => edit(e)}>Edit</button>
                  <button onClick={() => go('/admin/events/' + e.id + '/duplicate')}>Duplicate</button>
                </Show>
                <Show
                  when={!e.archived_at && ended(e)}
                  fallback={
                    <button class="admin-danger" onClick={(ev) => openAction(ev.currentTarget, e, 'delete')}>
                      {e.archived_at ? 'Delete Permanently' : 'Delete'}
                    </button>
                  }
                >
                  <button onClick={(ev) => openAction(ev.currentTarget, e, 'archive')}>Archive</button>
                </Show>
              </div>
            </div>
          )}
        </For>
      </div>
    );
  }
  return (
    <div class="admin">
      <Show when={!loading()} fallback={<Skeleton />}>
        <Show
          when={workspace()}
          fallback={
            <div class="admin-login">
              <Show when={error()}>
                <p role="alert">{error()}</p>
              </Show>
              <SignIn onSuccess={openPage} />
            </div>
          }
        >
          <aside>
            <div class="admin-row">
              <Logo />
              <button
                class="admin-menu"
                aria-label="Toggle navigation"
                aria-expanded={menu()}
                onClick={() => setMenu(!menu())}
              >
                <Icon name={menu() ? 'close' : 'menu'} />
              </button>
            </div>
            <nav aria-label="Administration" classList={{ expanded: menu() }}>
              <For each={Object.keys(tabs) as Tab[]}>
                {(key) => (
                  <button aria-current={tab() === key ? 'page' : undefined} onClick={() => navigate(key)}>
                    <Icon name={tabs[key]} />
                    {title(key)}
                  </button>
                )}
              </For>
              <button onClick={logout}>
                <Icon name="arrow-left" />
                Sign out
              </button>
            </nav>
          </aside>
          <main inert={signingOut()}>
            <Show when={error()}>
              <p role="alert">{error()}</p>
            </Show>
            <Show when={message()}>
              <p role="status">{message()}</p>
            </Show>
            <Switch>
              <Match when={event()} keyed>
                {(initial) => (
                  <EventEditor
                    initial={initial}
                    scheduled={status(initial) === 'Scheduled'}
                    locked={locked()}
                    guard={check => { guard = check; }}
                    draftSaved={draft => {
                      editorUrl = '/admin/events/' + draft.id + '/edit';
                      setWorkspace({ ...data(), events: [...data().events.filter(row => row.id !== draft.id), draft] });
                    }}
                    workspace={data()}
                    close={() => navigate('events')}
                    edit={setProfile}
                    saved={async () => {
                      history.replaceState(null, '', paths.events);
                      show(paths.events);
                      setMessage('Event saved.');
                      try {
                        await load();
                      } catch {
                        setError('Your event was saved. Reload the page to refresh the list.');
                      }
                    }}
                  />
                )}
              </Match>
              <Match when={true}>
                <div class="admin-row">
                  <h1>{title(tab())}</h1>
                  <Show when={tab() !== 'archived'}>
                    <Show
                      when={tab() === 'dashboard' || tab() === 'events'}
                      fallback={
                        <button class="button" onClick={() => setProfile({ kind: directory() })}>
                          <Icon name="plus" />
                          New {labels[directory()]?.toLowerCase()}
                        </button>
                      }
                    >
                      <button class="button" onClick={() => go('/admin/events/new')}>
                        <Icon name="plus" />
                        New event
                      </button>
                    </Show>
                  </Show>
                </div>
                <Show
                  when={tab() === 'dashboard'}
                  fallback={
                    <div class="admin-tools admin-filters">
                      <input
                        type="search"
                        aria-label="Search"
                        placeholder={'Search ' + tab()}
                        value={search()}
                        onInput={(e) => setSearch(e.currentTarget.value)}
                      />
                      <Show when={tab() === 'events'}>
                        <select
                          aria-label="Event status"
                          value={filter()}
                          onChange={(e) => setFilter(e.currentTarget.value)}
                        >
                          <For each={['All', 'Upcoming', 'Scheduled', 'Draft', 'Past']}>
                            {(s) => <option selected={s === filter()}>{s}</option>}
                          </For>
                        </select>
                      </Show>
                    </div>
                  }
                >
                  <div class="admin-stats">
                    <For each={['Upcoming', 'Scheduled', 'Draft', 'Past']}>
                      {(s) => (
                        <button
                          onClick={() => {
                            navigate('events', s);
                          }}
                        >
                          <span>{s === 'Draft' ? 'Drafts' : s + ' Events'}</span>
                          <strong>{events().filter((e) => status(e) === s).length}</strong>
                        </button>
                      )}
                    </For>
                  </div>
                  <div class="admin-row">
                    <h2>Coming Up</h2>
                    <button class="admin-link" onClick={() => navigate('events')}>
                      All events →
                    </button>
                  </div>
                </Show>
                <Show
                  when={tab() === 'events' || tab() === 'dashboard' || tab() === 'archived'}
                  fallback={
                    <div class="admin-list">
                      <For
                        each={data()
                          [directory()]?.filter((r) => matches(r.data.name))
                          .sort((a, b) => a.data.name.localeCompare(b.data.name))}
                        fallback={<p>No matching records.</p>}
                      >
                        {(row) => {
                          const attached = () => uses(directory(), row.id);
                          return (
                            <div class="admin-line">
                              <div class="admin-main">
                                <h3>{row.data.name}</h3>
                                <p>{attached().join(' · ') || 'No linked events'}</p>
                              </div>
                              <div class="admin-tools">
                                <button onClick={() => setProfile({ kind: directory(), item: row })}>Edit</button>
                                <button
                                  class="admin-danger"
                                  disabled={!!attached().length}
                                  title={attached().length ? 'Detach this record from its events first.' : ''}
                                  onClick={() => remove(directory(), row.id, row.data.name)}
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  }
                >
                  {list()}
                </Show>
              </Match>
            </Switch>
            <Show when={selection()} keyed>
              {(action) => (
                <EventDialog
                  selection={action}
                  workspace={data()}
                  close={() => setSelection(undefined)}
                  done={completed}
                />
              )}
            </Show>
            <Show when={profile()} keyed>
              {(edit) => (
                <ProfileDialog
                  edit={edit}
                  uses={edit.item ? uses(edit.kind, edit.item.id) : []}
                  close={() => setProfile(undefined)}
                  save={saveProfile}
                />
              )}
            </Show>
          </main>
          <Show when={locked()}>
            <dialog
              ref={(dialog) => onMount(() => dialog.showModal())}
              class="admin-unlock"
              aria-label="Session expired"
              onCancel={(e) => e.preventDefault()}
            >
              <p>Session expired. Sign in again to keep your edits. Draft saving will resume automatically.</p>
              <SignIn
                onSuccess={() => {
                  setLocked(false);
                }}
              />
              <button class="admin-link" onClick={() => leave()}>
                Discard edits and sign out
              </button>
            </dialog>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
