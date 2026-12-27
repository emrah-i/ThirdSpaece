import { Featured } from './Promotion';
import { EventActions } from './EventActions';
import { EventPreview, previewListing } from './EventPreview';
import { adminRoute, analyticsPath, attendancePath, templatePath, editorPath, isEditor, login, paths, returnPath, rolesPath, socialEditorPath, subscriberPath, tabFor } from '../shared/adminRoutes';
import { guestSummary } from '../shared/attendance';
import { can, canEditEvent, type AdminSession, type Permission } from '../shared/permissions';
import { AccessPage } from './Access';
import { SubscriberPage, SubscribersPage } from './Subscribers';
import { SocialPage, socialData, SocialSummary } from './Social';
import { SocialAnalytics, SocialNumbers } from './SocialAnalytics';
import { SocialEditor } from './SocialEditor';
import { StatusTile, StatusWord } from './Status';
import { InvitePage, isInvite, Logo, SignIn } from './SignIn';
import { ArchivedEvent, EventDialog, type EventAction } from './EventDialog';
import { createEffect, createSignal, For, Index, Match, onCleanup, onMount, Show, Switch } from 'solid-js';
import { Icon } from '../components/Icon';
import { asTemplate, directories, type AdminEvent, type Directory, type RecordItem, type Template, type Workspace } from '../shared/admin';
import { api, eventDates, labels, linked, newEvent, publicationTime, readSchedule, templateSchedule } from './editor';
import { ProfileDialog, type ProfileEdit } from './Fields';
import { AdminDialog, askText, confirmAction, dismissQuestion, Questions } from './Dialog';
import { EventEditor } from './EventEditor';
import { Attendance } from './Attendance';
import './admin.css';

const tabs = {
  dashboard: 'house',
  events: 'date',
  templates: 'book',
  directory: 'people',
  subscribers: 'mail',
  social: 'share',
  access: 'admin',
} as const;
type Tab = Exclude<keyof typeof tabs, 'directory'> | 'archived' | Directory;
const isDirectory = (tab: Tab): tab is Directory => (directories as readonly string[]).includes(tab);
const title = (text: string) => (text === 'access' ? 'Admin' : text === 'social' ? 'Social Media' : text[0].toUpperCase() + text.slice(1));
/** Names up to five items, then counts the rest. */
const shortList = (names: string[]) =>
  names.slice(0, 5).join(', ') + (names.length > 5 ? ' +' + (names.length - 5) : '');
function Skeleton() {
  const path = adminRoute(location.pathname)?.base ?? location.pathname;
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
          <Show when={path === paths.dashboard} fallback={<For each={[1, 2, 3, 4]}>{() => <span />}</For>}>
            <For each={[1, 2]}>{() => <div class="admin-columns"><span /><span /></div>}</For>
          </Show>
        </main>
      </div>
    </>
  );
}

export default function Admin() {
  return isInvite() ? <InvitePage /> : <AdminPortal />;
}

const noAccess = 'You don’t have permission to open this page.';

function AdminPortal() {
  const [workspace, setWorkspace] = createSignal<Workspace>();
  const [loading, setLoading] = createSignal(location.pathname !== login);
  const [now, setNow] = createSignal(Date.now());
  createEffect(() => {
    const deadlines = workspace()
      ?.events.flatMap((e) => [Date.parse(e.start || ''), Date.parse(e.end || ''), Date.parse(e.publish_at || '')])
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
    if (ended(e)) return 'Past';
    return e.start && Date.parse(e.start) <= now() ? 'Ongoing' : 'Upcoming';
  }
  const [selection, setSelection] = createSignal<EventAction>();
  const [tab, setTab] = createSignal<Tab>('dashboard');
  const [menu, setMenu] = createSignal(false);
  const [search, setSearch] = createSignal('');
  const [filter, setFilter] = createSignal('All');
  const [template,setTemplate] = createSignal<Template>();
  function storeTemplate(row: Template) {
    setWorkspace({...data(),templates:[...data().templates.filter(t=>t.id!==row.id),row]});
  }
  async function saveAsTemplate(e: AdminEvent) {
    const name = await askText({ title: 'Save as Template', action: 'Save Template', icon: 'save',
      field: { label: 'Template Name', value: e.title, placeholder: 'Monthly coffee meetup', maxLength: 100 } });
    if (!name?.trim()) return;
    setMessage('');
    setError('');
    try {
      storeTemplate(await api<Template>('templates', { name, event: asTemplate({ ...e, ...templateSchedule(readSchedule(e)) }) }));
      setMessage('Saved “' + name.trim() + '” to Templates.');
    } catch (err) { setError((err as Error).message); }
  }
  async function templateAction(row:Template, action:'duplicate'|'delete') {
    try {
      if (action==='delete') {
        if (!await confirmAction({ title:'Delete Template', action:'Delete Permanently', destructive:true,
          message:'Delete template “'+row.data.name+'”? Existing events will stay unchanged.' })) return;
        await api('templates/'+row.id,undefined,'DELETE');
        setWorkspace({...data(),templates:data().templates.filter(t=>t.id!==row.id)});
      } else {
        const name=await askText({ title:'Duplicate Template', action:'Duplicate',
          field:{ label:'Template Name', value:row.data.name+' (copy)', placeholder:'Monthly coffee meetup', maxLength:100 } });
        if (name?.trim()) storeTemplate(await api<Template>('templates',{...row.data,name}));
      }
    } catch(err){setError((err as Error).message);}
  }
  const [event, setEvent] = createSignal<AdminEvent>();
  const [profile, setProfile] = createSignal<ProfileEdit>();
  const [locked, setLocked] = createSignal(false);
  const [message, setMessage] = createSignal('');
  const [error, setError] = createSignal('');
  const data = () => workspace()!;
  // The API and database enforce these too. The portal hides what would be refused.
  const may = (permission: Permission) => can(workspace()?.session, permission);
  const canOpen = (key: Tab) => key === 'dashboard' || (key === 'access' ? data().session.owner
    : may(`${key === 'archived' ? 'events' : key}.read`));
  // Hosts, vendors, collaborators, venues and speakers share one menu item and page.
  const openDirectories = () => directories.filter(canOpen);
  type MenuItem = keyof typeof tabs;
  const menuItems = () => (Object.keys(tabs) as MenuItem[])
    .filter(key => key === 'directory' ? openDirectories().length : canOpen(key));
  const onEvents = () => tab() === 'events' || tab() === 'archived';
  const isCurrent = (key: MenuItem) => key === 'directory' ? isDirectory(tab()) : key === 'events' ? onEvents() : tab() === key;
  function allowed(path: string, tab: Tab, route: NonNullable<ReturnType<typeof adminRoute>>) {
    if (!canOpen(tab) || (route.kind && !route.item && !may(`${route.kind}.create`))) return false;
    if (attendancePath.test(path)) return may('attendees.read');
    if (path === '/admin/templates/new') return may('templates.create');
    if (templatePath.test(path)) return may('templates.update');
    if (path === '/admin/events/new') return may('events.create');
    if (socialEditorPath.test(path)) return may(path === '/admin/social/new' ? 'social.create' : 'social.update');
    const match = editorPath.exec(path);
    const row = match && data().events.find(e => e.id === match[1]);
    return !row || !!row.archived_at || canEditEvent(data().session, row);
  }
  const directory = () => tab() as Directory;
  const [base, setBase] = createSignal('');
  const [query, setQuery] = createSignal('');
  const attendanceEvent = () => {
    const match = attendancePath.exec(base());
    return match && workspace()?.events.find(event => event.id === match[1]);
  };
  const [preview, setPreview] = createSignal<ReturnType<typeof previewListing>>();
  /** The post being previewed: its ID in the list, or “editor” for the one being written. */
  const [socialPreview, setSocialPreview] = createSignal<string>();
  let editor: { listing: () => ReturnType<typeof previewListing>; attach: (kind: Directory, id: string) => void } | undefined;
  let guard: (() => Promise<boolean>) | undefined;
  let navigation = 0;
  let index = history.state?.index ?? 0;
  let editorKey: string | undefined;
  let pendingError = '';
  const scrollPositions = new Map<number, number>();
  const currentUrl = () => location.pathname + location.search;
  const replace = (url: string) => history.replaceState({...history.state, index}, '', url);
  function filters() {
    const params = new URLSearchParams();
    if (search()) params.set('q',search());
    if (filter() !== 'All') params.set('status',filter().toLowerCase());
    replace(base() + (params.size ? '?' + params : ''));
  }
  const shownStatus = () => tab() === 'archived' ? 'Archived' : filter();
  /** Archived events have their own tab, so choosing or leaving Archived switches tabs and keeps the search. */
  async function filterStatus(select: HTMLSelectElement) {
    const next = select.value;
    if (next !== 'Archived' && tab() === 'events') {
      setFilter(next);
      return filters();
    }
    const params = new URLSearchParams();
    if (search()) params.set('q', search());
    if (next !== 'Archived' && next !== 'All') params.set('status', next.toLowerCase());
    await go((next === 'Archived' ? paths.archived : paths.events) + (params.size ? '?' + params : ''));
    // The tab stays the same when it can't be opened.
    select.value = shownStatus();
  }
  function editorSaved(path: string) {
    if (base() === path) return;
    const old = base();
    setBase(path);
    // A draft can acquire its permanent ID while a child dialog is open.
    if (editorKey) sessionStorage.setItem(editorKey, path);
    if (history.state?.index === index && (location.pathname === old || location.pathname.startsWith(old + '/'))) {
      const params = new URLSearchParams(location.search);
      for (const name of ['template', 'event', 'from', 'failed']) params.delete(name);
      replace(path + location.pathname.slice(old.length) + (params.size ? '?' + params : ''));
    }
  }
  function resolveBase(path: string) {
    const key = history.state?.editorKey;
    return key && path.endsWith('/new') && isEditor(path) ? sessionStorage.getItem(key) || path : path;
  }
  function closeOverlay() {
    if (history.state?.overlay) history.back();
    else {
      const params = new URLSearchParams(location.search);
      params.delete('device');
      params.delete('view');
      replace(base() + (params.size ? '?' + params : ''));
      show();
    }
  }
  function missing(path: string, message: string) {
    history.replaceState({index}, '', path);
    show();
    setError(message);
  }
  function show() {
    const route = adminRoute(location.pathname)!;
    const path = resolveBase(route.preview && history.state?.dashboard ? paths.dashboard : route.base);
    if (path !== route.base && isEditor(path)) replace(path + location.pathname.slice(route.base.length) + location.search);
    const next = tabFor(path)!;
    const params = new URLSearchParams(location.search);
    const changed = base() !== path;
    if ((changed || route.kind) && !allowed(path, next, route)) {
      const editing = editorPath.exec(path);
      return missing(canOpen(next) && !route.kind ? paths[next] : paths.dashboard,
        editing ? 'You don’t have permission to edit this event.' : noAccess);
    }
    setSelection(undefined);
    setMenu(false);
    setError(pendingError);
    pendingError = '';
    setProfile(undefined);
    setPreview(undefined);
    setSocialPreview(next === 'social' ? route.preview : undefined);
    if (changed) {
      editorKey = history.state?.editorKey;
      setBase(path);
      setTab(next);
      setMessage('');
      setEvent(undefined);
      setTemplate(undefined);
      editor = undefined;
      const attendance = attendancePath.exec(path);
      if (attendance && !data().events.some(event => event.id === attendance[1]))
        return missing(paths.events, 'Event not found.');
      const match = editorPath.exec(path);
      const templateMatch = templatePath.exec(path);
      if (path === '/admin/events/new') {
        const source = data().templates.find(t => t.id === params.get('template'));
        if (params.has('template') && !source) return missing(paths.templates,'Template not found.');
        setEvent(source ? { ...structuredClone(source.data.event), photo:null, crop:null } : newEvent());
      } else if (match) {
        const row = data().events.find(e => e.id === match[1]);
        if (!row || row.archived_at) return missing(paths.events, row ? 'Restore this event from the Archived tab before editing.' : 'Event not found.');
        setEvent(row);
      } else if (next === 'templates' && isEditor(path)) {
        const row = templateMatch ? data().templates.find(t => t.id === templateMatch[1])
          : {id:'',data:{name:'',event:newEvent()}};
        if (!row) return missing(paths.templates,'Template not found.');
        setTemplate(row);
        setEvent({ ...structuredClone(row.data.event), photo:null, crop:null });
      }
      const y = scrollPositions.get(index) ?? history.state?.scroll ?? 0;
      requestAnimationFrame(() => { if (path === base()) window.scrollTo(0,y); });
    }
    setQuery(location.search);
    setSearch(params.get('q') || '');
    setFilter(['Upcoming','Ongoing','Scheduled','Draft','Past'].find(s => s.toLowerCase() === params.get('status')) ?? 'All');
    if ((route.preview && next !== 'social') || route.kind) {
      // On a deep link the editor mounts after the workspace finishes loading.
      const entry = index;
      queueMicrotask(() => {
        if (entry !== index || path !== base() || !workspace()) return;
        if (route.preview) {
          try {
            if (isEditor(path)) setPreview(editor!.listing());
            else {
              const row = data().events.find(e => e.id === route.preview && !e.archived_at);
              if (!row) return missing(paths.events,'Event not found.');
              setPreview(previewListing(row,data()));
            }
          } catch (err) {
            pendingError = (err as Error).message;
            closeOverlay();
          }
        } else if (route.kind) {
          const kind = route.kind;
          const item = data()[kind].find(row => row.id === route.item);
          if (route.item && !item) return missing(paths[kind], 'Record not found.');
          setProfile({kind,item,attach:isEditor(path) ? id => editor!.attach(kind,id) : undefined});
        }
      });
    }
  }
  function rememberScroll() {
    if (history.state?.index === index && !preview() && !socialPreview() && !profile()) scrollPositions.set(index,scrollY);
  }
  async function go(target: string, pop = false) {
    // The latest navigation decides what happens to an open question.
    dismissQuestion();
    const current = ++navigation;
    const url = new URL(target, location.origin);
    const route = adminRoute(url.pathname)!;
    const overlay = !!(route.preview || route.kind);
    const dashboard = pop ? history.state?.dashboard : !!route.preview && base() === paths.dashboard;
    const parent = dashboard ? paths.dashboard : route.base;
    const same = (pop ? resolveBase(parent) : parent) === base();
    const delta = index - history.state?.index;
    function undo() {
      if (pop && delta && current === navigation) history.go(delta);
    }
    try {
      if (!same) {
        const { session } = await api<{ session: AdminSession }>('session');
        if (current !== navigation || !workspace()) return;
        if (guard && !await guard()) return undo();
        if (stale || JSON.stringify(session) !== JSON.stringify(data().session)) await load();
      }
      if (current !== navigation || !workspace()) return;
      if (pop) index = history.state.index;
      else {
        if (overlay && same) url.search = location.search;
        if (url.pathname + url.search === currentUrl()) return setMenu(false);
        rememberScroll();
        history.replaceState({...history.state,scroll:scrollY}, '');
        const fromList = parent.startsWith(base() + '/') && [paths.events, paths.templates, paths.subscribers, paths.social].includes(base());
        const state = {
          index:index + 1, overlay, dashboard,
          editorKey:same ? editorKey : isEditor(parent) ? crypto.randomUUID() : undefined,
          list:fromList ? currentUrl() : undefined,
          listScroll:fromList ? scrollY : 0,
          scroll:overlay ? scrollY : 0,
        };
        history.pushState(state, '', url);
        index = state.index;
        scrollPositions.delete(index);
      }
      show();
    } catch (err) {
      undo();
      if (workspace() && !locked()) setError((err as Error).message);
    }
  }
  /** Opens a page, then reports what led there. */
  async function open(target: string, text?: string) {
    await go(target);
    if (text && currentUrl() === target) setMessage(text);
  }
  /** WebKit does not focus a clicked button or link, so a dialog it opens would have nowhere to return focus to. */
  function focusClicked(ev: MouseEvent) {
    const control = (ev.target as Element).closest<HTMLElement>('button,a[href]');
    if (control && !control.contains(document.activeElement)) control.focus({ preventScroll: true });
  }
  function follow(ev: MouseEvent) {
    if (ev.defaultPrevented || ev.button || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    const link = (ev.target as Element).closest<HTMLAnchorElement>('a[href^="/admin/"],a[href="/admin"]');
    if (!link || link.target || !adminRoute(link.pathname)) return;
    ev.preventDefault();
    void go(link.href);
  }
  function leave(target = login) {
    navigation++;
    refresh++;
    history.replaceState(null, '', target);
    setLocked(false);
    setWorkspace(undefined);
    setPreview(undefined);
    setProfile(undefined);
    setEvent(undefined);
    setBase('');
  }
  function expire() {
    if (event() || profile() || socialEditorPath.test(base())) {
      setLocked(true);
      return;
    }
    if (location.pathname !== login) {
      leave(login + '?next=' + encodeURIComponent(currentUrl()));
      const notice = 'Session expired. Sign in again.';
      setError(notice);
      // The form already says what to do. A newer message stays.
      setTimeout(() => setError(current => current === notice ? '' : current), 5000);
    }
  }
  let refresh = 0;
  async function load() {
    const request = ++refresh;
    const rows = await api<Workspace>('workspace');
    if (request !== refresh) return;
    setNow(Date.now());
    setWorkspace(rows);
    stale = false;
    setError('');
  }
  // A role can change while someone is working. Update what they can use without touching open forms.
  let stale = false;
  async function refreshAccess() {
    try {
      const { session } = await api<{ session: AdminSession }>('session');
      if (!workspace()) return;
      stale = true;
      setWorkspace({ ...data(), session });
      if (!event() && !profile() && !canOpen(tab())) missing(paths.dashboard, 'Your access has changed. Ask the site owner if you need this page.');
    } catch {
      // The request that was refused already explains the problem.
    }
  }
  async function openPage() {
    if (location.pathname === login) history.replaceState(null, '', returnPath(location.search));
    setLoading(true);
    try {
      await load();
      history.replaceState({...history.state,index,editorKey:history.state?.editorKey || crypto.randomUUID()}, '');
      show();
    } catch (err) {
      if (location.pathname !== login) {
        leave(login + '?next=' + encodeURIComponent(currentUrl()));
        setError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }
  function back() {
    if (!workspace() || !tabFor(location.pathname)) return location.reload();
    if (history.state?.index === index) {
      dismissQuestion();
      navigation++;
      return;
    }
    void go(currentUrl(), true);
  }
  function resumed(e: PageTransitionEvent) {
    if (e.persisted) location.reload();
  }
  onMount(() => {
    window.addEventListener('admin-expired', expire);
    window.addEventListener('admin-forbidden', refreshAccess);
    history.scrollRestoration = 'manual';
    window.addEventListener('scroll', rememberScroll);
    window.addEventListener('popstate', back);
    window.addEventListener('pageshow', resumed);
    if (location.pathname !== login) void openPage();
  });
  onCleanup(() => {
    window.removeEventListener('admin-expired', expire);
    window.removeEventListener('admin-forbidden', refreshAccess);
    window.removeEventListener('scroll', rememberScroll);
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
    [
      ...data().events.filter(e => linked(e, kind, id))
        .sort((a, b) => (Date.parse(b.start || '') || 0) - (Date.parse(a.start || '') || 0))
        .map(e => e.title),
      ...data().templates.filter(t => linked(t.data.event, kind, id)).map(t => t.data.name + ' (template)'),
    ];
  function saveProfile(row: RecordItem) {
    const kind = profile()!.kind;
    setWorkspace({ ...data(), [kind]: [...data()[kind].filter((r) => r.id !== row.id), row] });
    if (!event()) {
      setMessage(labels[kind] + ' saved.');
      void load().catch((err) => setError(err.message));
    }
  }
  async function remove(kind: Directory, id: string, name: string) {
    if (!await confirmAction({ title: 'Delete ' + labels[kind], action: 'Delete Permanently', destructive: true,
      message: 'Permanently delete “' + name + '”? This cannot be undone.' })) return;
    try {
      await api(kind + '/' + id, undefined, 'DELETE');
      await load();
      setMessage('Deleted “' + name + '”.');
    } catch (err) {
      setError((err as Error).message);
    }
  }
  const matches = (name: string) => name.toLowerCase().includes(search().toLowerCase().trim());
  function Dashboard() {
    const social = may('social.read') ? socialData() : undefined;
    const counts = (): { label: string; note?: string; href: string; count?: number }[] => [
      ...(may('events.read') ? (['Upcoming', 'Scheduled', ...(social ? [] : ['Draft', 'Past'])]).map(s => ({
        label: s === 'Draft' ? 'Drafts' : s + ' Events', href: '/admin/events?status=' + s.toLowerCase(), count: events().filter(e => status(e) === s).length })) : []),
      ...(social ? [
        { label: 'Scheduled Posts', href: paths.social + '?status=Scheduled', count: social.scheduled() },
        { label: 'Recent Posts', note: 'Last 30 days', href: paths.social, count: social.recent() },
      ] : []),
    ];
    return (
      <Show when={counts().length} fallback={<p>Use the menu to open the areas you work with.</p>}>
        <div class="admin-stats">
          <Index each={counts()}>
            {item => (
              <a href={item().href}>
                <span>{item().label}<Show when={item().note}>{note => <small>{note()}</small>}</Show></span>
                <strong>{item().count ?? '–'}</strong>
              </a>
            )}
          </Index>
        </div>
        <Show when={may('events.read')}>
          <div class="admin-columns">
            <Show when={may('events.publish')}><Featured workspace={data()} events={events().filter(e=>['Upcoming','Ongoing','Scheduled'].includes(status(e)))}
              upcoming={e=>['Upcoming','Ongoing'].includes(status(e))} saved={featured => { if (workspace()) setWorkspace({ ...data(), featured }); }}/></Show>
            <section class="admin-column" aria-labelledby="upcoming-heading">
              <div class="admin-row">
                <h2 id="upcoming-heading">Upcoming Events</h2>
                <a class="text-link" href={paths.events}><span class="link-label">All Events</span><Icon name="arrow-right" /></a>
              </div>
              {list()}
            </section>
          </div>
        </Show>
        <Show when={social}>{posts => <>
          <SocialNumbers data={posts()} />
          <SocialSummary session={data().session} data={posts()} />
        </>}</Show>
      </Show>
    );
  }
  function list() {
    const rows = () =>
      tab() === 'dashboard'
        ? events()
            .filter((e) => ['Upcoming', 'Ongoing'].includes(status(e)))
            .slice(0, 3)
        : events().filter((e) => matches(e.title) && (filter() === 'All' || status(e) === filter()));
    return (
      <div class="admin-list admin-events">
        <For each={rows()} fallback={<p>No matching events.</p>}>
          {(e) => (
            <div class="admin-line">
              <StatusTile status={status(e)} />
              <div class="admin-main admin-row-target">
                <StatusWord status={status(e)} />
                <h3 class="admin-event-heading">
                  <Show when={!e.archived_at} fallback={<button class="admin-name" onClick={ev => openAction(ev.currentTarget,e,'view')}>{e.title}</button>}>
                    <a class="admin-name" href={'/admin/events/' + e.id + (canEditEvent(data().session, e) ? '/edit' : '/preview')}>{e.title}</a>
                  </Show>
                </h3>
                <p>
                  {eventDates(e) || 'Date pending'}
                  <Show when={onEvents() && e.start ? data().guests : undefined}>
                    {guests => ' (' + guestSummary(guests()[e.id!], ended(e)) + ')'}
                  </Show>
                </p>
                <Show when={status(e) === 'Scheduled'}>
                  <p>Publishes {publicationTime(e.publish_at!, e.timeZone)}</p>
                </Show>
              </div>
              <div class="admin-tools admin-event-actions">
                <EventActions event={e} session={data().session} ended={ended(e)} scheduled={status(e) === 'Scheduled'}
                  action={openAction} template={e => void saveAsTemplate(e)}/>
              </div>
            </div>
          )}
        </For>
      </div>
    );
  }
  return (
    <div class="admin" on:click={{ handleEvent: focusClicked, capture: true }} onClick={follow}>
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
                class="admin-menu admin-icon"
                aria-label="Toggle navigation"
                aria-expanded={menu()}
                onClick={() => setMenu(!menu())}
              >
                <Icon name={menu() ? 'close' : 'menu'} />
              </button>
            </div>
            <nav aria-label="Administration" classList={{ expanded: menu() }}>
              <For each={menuItems()}>
                {(key) => (
                  <a aria-current={isCurrent(key) ? 'page' : undefined} href={paths[key === 'directory' ? openDirectories()[0] : key]}>
                    <Icon name={tabs[key]} />
                    {title(key)}
                  </a>
                )}
              </For>
              <button onClick={logout}>
                <Icon name="sign-out" />
                Sign Out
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
              <Match when={attendanceEvent()} keyed>
                {event => <Attendance event={event} workspace={data()} ended={ended(event)}
                  counted={counts => workspace() && setWorkspace({ ...data(), guests: { ...data().guests, [event.id!]: counts } })}/>}
              </Match>
              <Match when={event()} keyed>
                {(initial) => (
                  <EventEditor
                    initial={initial} template={template()} path={base()} register={api => { editor = api; }}
                    storeTemplate={row => {
                      storeTemplate(row);
                      if (template()) editorSaved('/admin/templates/' + row.id + '/edit');
                    }}
                    scheduled={status(initial) === 'Scheduled'}
                    locked={locked()}
                    guard={check => { guard = check; }}
                    draftSaved={draft => {
                      editorSaved('/admin/events/' + draft.id + '/edit');
                      // Rows loaded from the server always name their creator, so a missing one is this person's new draft.
                      const created_by = draft.created_by === undefined ? data().session.id : draft.created_by;
                      setWorkspace({ ...data(), events: [...data().events.filter(row => row.id !== draft.id), { ...draft, created_by }] });
                    }}
                    workspace={data()}
                    close={() => {
                      if (history.state?.list) return history.back();
                      // Leaving before anything is saved goes back to choosing a template.
                      const choosing = base() === '/admin/events/new' && new URLSearchParams(location.search).has('template');
                      void go(template() || choosing ? paths.templates : paths.events);
                    }}
                    saved={async () => {
                      scrollPositions.delete(index);
                      history.replaceState({index,scroll:history.state?.listScroll}, '', history.state?.list || paths.events);
                      show();
                      setMessage('Event saved.');
                      // Opening a row before the list refreshes would show the event as it was.
                      stale = true;
                      try {
                        await load();
                      } catch {
                        setError('Your event was saved. Reload the page to refresh the list.');
                      }
                    }}
                  />
                )}
              </Match>
              <Match when={subscriberPath.exec(base())?.[1]} keyed>
                {id => <SubscriberPage id={id} session={data().session}
                  close={text => {
                    // Return to the same filter and search when the list is the previous page.
                    if (text || !history.state?.list) void open(paths.subscribers, text);
                    else history.back();
                  }}/>}
              </Match>
              <Match when={tab() === 'subscribers'}>
                <SubscribersPage status={new URLSearchParams(query()).get('status')} session={data().session} open={open}/>
              </Match>
              <Match when={socialEditorPath.test(base())}>
                <SocialEditor id={socialEditorPath.exec(base())?.[1]} path={base()} workspace={data()} locked={locked()}
                  preview={!!socialPreview()} closePreview={closeOverlay} guard={check => { guard = check; }}
                  saved={id => editorSaved('/admin/social/' + id + '/edit')}
                  close={() => { if (history.state?.list) history.back(); else void go(paths.social); }}
                  done={text => open(paths.social, text)} failed={text => missing(paths.social, text)}/>
              </Match>
              <Match when={base() === analyticsPath}><SocialAnalytics session={data().session}/></Match>
              <Match when={tab() === 'social'}>
                <SocialPage session={data().session} preview={socialPreview()} closePreview={closeOverlay}
                  missing={text => missing(paths.social, text)} open={open}/>
              </Match>
              <Match when={tab() === 'access'}>
                <AccessPage roles={base() === rolesPath} />
              </Match>
              <Match when={tab()==='templates'}>
                <div class="admin-row"><h1>Templates</h1>
                  <Show when={may('templates.create')}><a class="button" href="/admin/templates/new"><Icon name="plus" />New Template</a></Show>
                </div>
                <div class="admin-list">
                  <For each={data().templates} fallback={<p>No templates yet.{may('templates.create') ? ' Create one here or save an event as a template.' : ''}</p>}>
                    {row=><div class="admin-line">
                      <div class="admin-main admin-row-target">
                        <h3><Show when={may('events.create') || may('templates.update')} fallback={row.data.name}>
                          <a class="admin-name" href={may('events.create') ? '/admin/events/new?template='+row.id : '/admin/templates/'+row.id+'/edit'}>{row.data.name}</a>
                        </Show></h3>
                        <Show when={row.data.summary} fallback={
                          <p class="admin-missing">No summary yet.{may('templates.update') ? ' Edit the template to add one.' : ''}</p>
                        }><p>{row.data.summary}</p></Show>
                      </div>
                      <Show when={may('templates.update') || may('templates.create') || may('templates.delete')}>
                        <div class="admin-tools">
                          <Show when={may('templates.update')}><a class="admin-secondary" href={'/admin/templates/'+row.id+'/edit'} aria-label={'Edit '+row.data.name}><Icon name="edit" />Edit</a></Show>
                          <Show when={may('templates.create')}><button class="admin-secondary" aria-label={'Duplicate '+row.data.name} onClick={()=>templateAction(row,'duplicate')}><Icon name="duplicate" />Duplicate</button></Show>
                          <Show when={may('templates.delete')}><button class="admin-secondary admin-remove" aria-label={'Delete '+row.data.name} onClick={()=>templateAction(row,'delete')}><Icon name="delete" />Delete</button></Show>
                        </div>
                      </Show>
                    </div>}
                  </For>
                </div>
              </Match>
              <Match when={true}>
                <div class="admin-row">
                  <h1>{isDirectory(tab()) ? 'Directory' : onEvents() ? 'Events' : title(tab())}</h1>
                  <Show
                    when={tab() === 'dashboard' || onEvents()}
                    fallback={
                      <Show when={may(`${directory()}.create`)}>
                        <a class="button" href={paths[directory()] + "/new"}>
                          <Icon name="plus" />
                          New {labels[directory()]}
                        </a>
                      </Show>
                    }
                  >
                    <Show when={may('events.create')}>
                      <a class="button" href="/admin/events/new">
                        <Icon name="plus" />
                        New Event
                      </a>
                    </Show>
                  </Show>
                </div>
                <Show when={onEvents()}>
                  <div class="admin-tools admin-views" role="navigation" aria-label="Event sections">
                    <a href={paths.events} aria-current={tab() === 'events' ? 'page' : undefined}>Active</a>
                    <a href={paths.archived} aria-current={tab() === 'archived' ? 'page' : undefined}>Archived</a>
                  </div>
                </Show>
                <Show when={isDirectory(tab())}>
                  <div class="admin-tools admin-views" role="navigation" aria-label="Directory sections">
                    <For each={openDirectories()}>
                      {kind => <a href={paths[kind]} aria-current={tab() === kind ? 'page' : undefined}>{title(kind)}</a>}
                    </For>
                  </div>
                </Show>
                <Show
                  when={tab() === 'dashboard'}
                  fallback={
                    <div class="admin-tools admin-filters">
                      <input
                        type="search"
                        aria-label="Search"
                        placeholder={'Search ' + (tab() === 'archived' ? 'archived events' : tab())}
                        value={search()}
                        onInput={e => { setSearch(e.currentTarget.value); filters(); }}
                      />
                      <Show when={onEvents()}>
                        <select
                          aria-label="Event status"
                          value={shownStatus()}
                          onChange={e => void filterStatus(e.currentTarget)}
                        >
                          <For each={['All', 'Upcoming', 'Ongoing', 'Scheduled', 'Draft', 'Past', 'Archived']}>
                            {(s) => <option selected={s === shownStatus()}>{s}</option>}
                          </For>
                        </select>
                      </Show>
                    </div>
                  }
                >
                  <Dashboard />
                </Show>
                <Show when={tab() !== 'dashboard'}>
                <Show
                  when={onEvents()}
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
                              <div class="admin-main admin-row-target">
                                <h3><a class="admin-name" href={paths[directory()] + '/' + row.id + '/edit'}>{row.data.name}</a></h3>
                                <Show when={may('events.read')}><p>{shortList(attached()) || 'No linked events'}</p></Show>
                              </div>
                              <Show when={may(`${directory()}.delete`)}><div class="admin-tools">
                                <button
                                  class="admin-secondary admin-remove"
                                  disabled={!!attached().length}
                                  title={attached().length ? 'Detach this record from its events first.' : ''}
                                  onClick={() => remove(directory(), row.id, row.data.name)}
                                >
                                  <Icon name="delete" /> Delete
                                </button>
                              </div></Show>
                            </div>
                          );
                        }}
                      </For>
                    </div>
                  }
                >
                  {list()}
                </Show>
                </Show>
              </Match>
            </Switch>
            <Show when={selection()} keyed>
              {(action) => (
                action.action === 'view'
                  ? <ArchivedEvent event={action.event} workspace={data()} close={() => setSelection(undefined)} />
                  : <EventDialog selection={{ event: action.event, action: action.action, scheduled: status(action.event) === 'Scheduled' }} close={() => setSelection(undefined)} done={completed} />
              )}
            </Show>
            <Show when={preview()} keyed>
              {listing => <EventPreview event={listing} close={closeOverlay}/>}
            </Show>
            <Show when={profile()} keyed>
              {(edit) => (
                <ProfileDialog
                  edit={edit}
                  readonly={!!edit.item && !may(`${edit.kind}.update`)}
                  uses={edit.item ? uses(edit.kind, edit.item.id) : []}
                  close={closeOverlay}
                  save={saveProfile}
                />
              )}
            </Show>
          </main>
          <Questions />
          <Show when={locked()}>
            <AdminDialog title="Session Expired" class="admin-unlock">
              <p>Sign in again to keep your edits. Draft saving will resume automatically.</p>
              <SignIn
                onSuccess={() => {
                  setLocked(false);
                }}
              />
              <button class="admin-link" onClick={() => leave()}>
                Discard Edits and Sign Out
              </button>
            </AdminDialog>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
