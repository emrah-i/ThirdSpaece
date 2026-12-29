import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Icon } from '../components/Icon';
import { analyticsPath, paths } from '../shared/adminRoutes';
import { can, type AdminSession } from '../shared/permissions';
import {
  chosenNetworks, isEditable, isLive, nameList, networkNames, networks, recentPosts, socialRows, socialStage, socialStatuses, socialZone,
  type FeedItem, type Metrics, type Network, type SocialAccount, type SocialContent, type SocialFeed, type SocialPage as Page,
  type SocialPost, type SocialRow, type SocialSave, type SocialStatus,
} from '../shared/social';
import { ActionMenu } from './ActionMenu';
import { AdminDialog, confirmAction } from './Dialog';
import { api, eventDate } from './editor';
import { PostListSkeleton, PostsSkeleton } from './Skeleton';
import { LoadError } from './LoadError';
import { Message } from './Messages';
import { SocialPreview } from './SocialPreview';
import { StatusPill, StatusTile, StatusWord } from './Status';
import './social.css';

export const socialTime = (value: string) => eventDate(value, socialZone);

/** Asked before a post goes out or is taken off the schedule, in the editor and in the list. */
export function postQuestion(action: 'publish' | 'cancel' | 'delete', content: SocialContent, accounts: SocialAccount[], scheduled: boolean) {
  const names = nameList(chosenNetworks(content, accounts).map(n => networkNames[n])) || 'the chosen networks';
  if (action === 'publish') return { title: scheduled ? 'Publish Now' : 'Publish Post', action: scheduled ? 'Publish Now' : 'Publish',
    message: 'Publish to ' + names + ' now' + (scheduled ? ' instead of at the scheduled time' : '') + '? Published posts can’t be edited here.' };
  if (action === 'cancel') return { title: 'Cancel Schedule', action: 'Cancel Schedule', cancel: 'Keep Schedule', destructive: true,
    message: 'This post will return to drafts and won’t be published.' };
  return { title: 'Delete Post', action: 'Delete Permanently', destructive: true,
    message: 'Permanently delete this ' + (scheduled ? 'scheduled post' : 'draft') + '? This cannot be undone.' };
}

export const NetworkIcons = (props: { networks: readonly Network[] }) => (
  <span class="social-networks">
    <For each={props.networks}>{name => <span title={networkNames[name]}><Icon name={name} /><span class="sr-only">{networkNames[name]}</span></span>}</For>
  </span>
);

const totals = [['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['views', 'Views']] as const;
export function metricsText(items: FeedItem[]) {
  return totals.flatMap(([key, label]) => {
    const known = items.flatMap(({ metrics }: { metrics: Metrics }) => metrics[key] ?? []);
    return known.length ? label + ': ' + known.reduce((sum, n) => sum + n, 0).toLocaleString('en-US') : [];
  }).join(', ');
}

export function Thumbnail(props: { src?: string | null; video?: boolean; status?: string }) {
  const [broken, setBroken] = createSignal(false);
  return (
    <span class="social-photo" aria-hidden="true">
      <span class="admin-thumb social-thumb">
        <Show when={props.src && !broken()} fallback={<Icon name={props.video ? 'video' : 'share'} />}>
          <img src={props.src!} alt="" loading="lazy" onError={() => setBroken(true)} />
        </Show>
      </span>
      <Show when={props.status}>{status => <StatusTile status={status()} />}</Show>
    </span>
  );
}

function AccountsDialog(props: { accounts: SocialAccount[]; close: () => void; refresh: () => void }) {
  const [busy, setBusy] = createSignal<Network>();
  const [error, setError] = createSignal('');
  const [link, setLink] = createSignal<{ network: Network; url: string }>();
  async function connect(network: Network) {
    setBusy(network);
    setError('');
    setLink(undefined);
    try {
      const { url } = await api<{ url: string }>('social/accounts/connect', { network });
      setLink({ network, url });
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(undefined); }
  }
  return (
    <AdminDialog title="Connected Accounts" close={props.close}>
      <p>Sign in to each network once. Post for Me keeps the connection and may ask you to sign in again later.</p>
      <div>
        <For each={networks}>{network => {
          const found = () => props.accounts.filter(a => a.network === network);
          const state = () => !found().length ? 'Not Connected' : found().every(a => a.connected) ? 'Connected' : 'Reconnect';
          return (
            <div class="admin-line">
              <div class="admin-main">
                <h3 class="social-account"><Icon name={network} />{networkNames[network]}</h3>
                <Show when={found().length}><p>{found().map(a => a.name).join(', ')}</p></Show>
              </div>
              <div class="admin-tools">
                <StatusPill status={state()} />
                <Show when={link()?.network === network} fallback={
                  <button class="admin-secondary" disabled={!!busy()} aria-label={(found().length ? 'Reconnect ' : 'Connect ') + networkNames[network]} onClick={() => void connect(network)}>
                    <Icon name="link" />{busy() === network ? 'Preparing…' : found().length ? 'Reconnect' : 'Connect'}
                  </button>
                }>
                  <a class="button" href={link()!.url} target="_blank" rel="noopener noreferrer"><Icon name="external-link" />Sign In</a>
                </Show>
              </div>
            </div>
          );
        }}</For>
      </div>
      <Show when={error()}><p role="alert">{error()}</p></Show>
      <Show when={link()}>{current => <p role="status">Sign in to {networkNames[current().network]} in the new tab, then come back and refresh.
        {current().network === 'facebook' ? ' Choose your Page, not your personal profile.' : current().network === 'instagram' ? ' The account must be a Business or Creator account.'
          : current().network === 'youtube' ? ' Choose the Third Spæce channel, not a personal one.' : ''}</p>}</Show>
      <div class="admin-dialog-actions"><button class="admin-secondary" onClick={props.refresh}><Icon name="sync" />Refresh</button></div>
    </AdminDialog>
  );
}

/** The heading, buttons and tabs that Posts and Analytics share. */
export function SocialHeading(props: { session: AdminSession; accounts: SocialAccount[]; analytics?: boolean; refresh: () => void }) {
  const [connecting, setConnecting] = createSignal(false);
  return (
    <>
      <div class="admin-row">
        <h1>Social Media</h1>
        <div class="admin-tools">
          <Show when={props.session.owner}><button class="admin-secondary" onClick={() => setConnecting(true)}><Icon name="link" />Accounts</button></Show>
          <Show when={can(props.session, 'social.create')}><a class="button" href="/admin/social/new"><Icon name="plus" />New Post</a></Show>
        </div>
      </div>
      <div class="admin-tools admin-views" role="navigation" aria-label="Social media sections">
        <a href={paths.social} aria-current={props.analytics ? undefined : 'page'}>Posts</a>
        <a href={analyticsPath} aria-current={props.analytics ? 'page' : undefined}>Analytics</a>
      </div>
      <Show when={connecting()}><AccountsDialog accounts={props.accounts} close={() => setConnecting(false)} refresh={props.refresh} /></Show>
    </>
  );
}

export const nameOf = (row: Pick<SocialRow, 'caption'>) => row.caption.trim().split('\n')[0].slice(0, 90) || 'Untitled post';
function dateOf(row: SocialRow) {
  if (row.outside) return (row.at ? 'Posted ' + socialTime(row.at) : 'Posted') + ' (outside the portal)';
  if (row.status === 'Draft') return 'Not scheduled';
  if (row.status === 'Publishing') return 'Going out now';
  return (row.status === 'Scheduled' ? 'Scheduled for ' : row.status === 'Failed' ? 'Tried ' : 'Posted ') + socialTime(row.at!);
}
const imageOf = (row: SocialRow) => row.found.find(item => item.thumbnail)?.thumbnail
  ?? (row.post?.content.kind === 'photos' ? row.post.content.media[0]?.src : undefined);
const mayEdit = (session: AdminSession, post: SocialPost) =>
  isEditable(post.status) && can(session, 'social.update') && (post.status === 'Draft' || can(session, 'social.publish'));

const Failures = (props: { post: SocialPost; accounts: SocialAccount[] }) => (
  <For each={props.post.results.filter(r => !r.success)}>
    {r => <p class="admin-missing">{networkNames[props.accounts.find(a => a.id === r.account)?.network as Network] ?? 'Unknown account'}: {r.error}</p>}
  </For>
);

/** The posts behind the dashboard. Call it from a component that shows them, and only with social.read. */
export function socialData() {
  const [accounts, setAccounts] = createSignal<SocialAccount[]>([]);
  const [posts, setPosts] = createSignal<SocialPost[]>();
  const [feed, setFeed] = createSignal<SocialFeed>();
  const [feedError, setFeedError] = createSignal('');
  const [error, setError] = createSignal('');
  let gone = false;
  onCleanup(() => { gone = true; });
  async function load() {
    setError('');
    try {
      const [people, page] = await Promise.all([api<SocialAccount[]>('social/accounts'), api<Page>('social/posts')]);
      if (gone) return;
      setAccounts(people);
      setPosts(page.posts);
      // Totals are slower to collect, and the lists are useful without them.
      // Sixty days, so the last thirty can be compared with the ones before.
      setFeedError('');
      const found = await api<SocialFeed>('social/feed?days=60').catch((err: Error) => { if (!gone) setFeedError(err.message); });
      if (!gone && found) setFeed(found);
    } catch (err) { if (!gone) setError((err as Error).message); }
  }
  void load();
  const rows = createMemo(() => socialRows(posts() ?? [], feed()?.items ?? [], accounts()));
  return {
    accounts, rows, error, load, feed, feedError, ready: () => !!posts(),
    scheduled: () => posts() ? rows().filter(row => row.status === 'Scheduled').length : undefined,
    // Waits for posts made in the apps, so the number doesn't jump.
    recent: () => feed() || feedError() ? recentPosts(rows()) : undefined,
  };
}

/** The dashboard's headings already say that these are scheduled or posted. */
const told = (row: SocialRow) => row.status === 'Scheduled' || row.status === 'Posted';

/** The dashboard's section: what goes out next and what just went out. */
export function SocialSummary(props: { session: AdminSession; data: ReturnType<typeof socialData> }) {
  const lists = [
    { heading: 'Upcoming Posts', stage: 'upcoming', empty: 'No scheduled posts.' },
    { heading: 'Recently Posted', stage: 'done', empty: 'Nothing posted yet.' },
  ] as const;
  return (
    <section class="social-summary" aria-labelledby="social-heading">
      <div class="admin-row">
        <h2 id="social-heading">Social Posts</h2>
        <a class="text-link" href={paths.social}><span class="link-label">All Posts</span><Icon name="arrow-right" /></a>
      </div>
      <Show when={!props.data.error()} fallback={<LoadError message={props.data.error()} retry={() => void props.data.load()} />}>
        <div class="admin-columns">
          <For each={lists}>{list => (
            <div class="admin-column">
              <h3>{list.heading}</h3>
              <Show when={props.data.ready()} fallback={<>
                <span class="sr-only" role="status">Loading posts…</span>
                <PostListSkeleton />
              </>}>
                <div class="admin-list">
                  <For each={props.data.rows().filter(row => socialStage(row) === list.stage).slice(0, 5)} fallback={
                    <div class="admin-line">
                      <p class="admin-main">{list.empty}</p>
                      <Show when={can(props.session, 'social.create')}>
                        <a class="admin-secondary" href="/admin/social/new"><Icon name="plus" />New Post</a>
                      </Show>
                    </div>
                  }>
                    {row => (
                      <div class="admin-line social-line">
                        <Thumbnail src={imageOf(row)} video={row.post?.content.kind === 'video'} status={told(row) ? undefined : row.status} />
                        <div class="admin-main admin-row-target">
                          <Show when={!told(row)}><StatusWord status={row.status} /></Show>
                          <Show when={row.post} fallback={
                            <a class="admin-name social-name" href={row.outside!.url || undefined} target="_blank" rel="noopener noreferrer">{nameOf(row)}</a>
                          }>{post => <a class="admin-name social-name" href={paths.social + '/' + post().id + (mayEdit(props.session, post()) ? '/edit' : '/preview')}>{nameOf(row)}</a>}</Show>
                          <p class="social-when"><span>{dateOf(row)}</span><NetworkIcons networks={row.networks} /></p>
                          <Show when={metricsText(row.found)}>{text => <p>{text()}</p>}</Show>
                          <Show when={row.post}>{post => <Failures post={post()} accounts={props.data.accounts()} />}</Show>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          )}</For>
        </div>
      </Show>
    </section>
  );
}

export function SocialPage(props: {
  session: AdminSession; preview?: string; closePreview: () => void; missing: (text: string) => void;
  open: (path: string, message?: string) => Promise<void>;
}) {
  const query = new URLSearchParams(location.search);
  const [accounts, setAccounts] = createSignal<SocialAccount[]>([]);
  const [page, setPage] = createSignal<Page>();
  const [feed, setFeed] = createSignal<SocialFeed>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [search, setSearch] = createSignal(query.get('q') ?? '');
  const [status, setStatus] = createSignal(socialStatuses.find(s => s === query.get('status')) ?? '');
  const [network, setNetwork] = createSignal(networks.find(n => n === query.get('network')) ?? '');
  const may = (permission: 'create' | 'update' | 'delete' | 'publish') => can(props.session, `social.${permission}`);
  let gone = false;
  onCleanup(() => { gone = true; });

  function remember() {
    const params = new URLSearchParams(Object.entries({ q: search(), status: status(), network: network() }).filter(([, value]) => value));
    history.replaceState(history.state, '', paths.social + (params.size ? '?' + params : ''));
  }
  async function load(more = false) {
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      const [people, next] = await Promise.all([
        more ? accounts() : api<SocialAccount[]>('social/accounts'),
        api<Page>('social/posts' + (more ? '?offset=' + page()!.next : '')),
      ]);
      if (gone) return;
      const known = new Set(next.posts.map(p => p.id));
      setAccounts(people);
      setPage({ posts: [...(more ? page()!.posts.filter(p => !known.has(p.id)) : []), ...next.posts], next: next.next });
      // Totals are slower to collect, and the list is useful without them.
      if (!more) void api<SocialFeed>('social/feed').then(result => { if (!gone) setFeed(result); }, () => {});
    } catch (err) {
      if (!gone) setError((err as Error).message);
    } finally { if (!gone) setBusy(false); }
  }
  onMount(() => void load());

  const rows = createMemo(() => socialRows(page()?.posts ?? [], feed()?.items ?? [], accounts()));
  const shown = () => rows().filter(row => (!status() || row.status === status()) && (!network() || row.networks.includes(network() as Network))
    && row.caption.toLowerCase().includes(search().toLowerCase().trim()));
  const previewed = createMemo(() => props.preview && page() ? page()!.posts.find(p => p.id === props.preview) : undefined);
  createMemo(() => { if (props.preview && page() && !previewed()) queueMicrotask(() => props.missing('Post not found.')); });

  async function change(post: SocialPost, action: 'publish' | 'cancel' | 'delete') {
    if (busy() || !await confirmAction(postQuestion(action, post.content, accounts(), post.status === 'Scheduled'))) return;
    setBusy(true);
    setError('');
    setMessage('');
    let text = 'Post deleted.';
    try {
      if (action === 'delete') await api('social/posts/' + post.id + '?' + new URLSearchParams({ version: post.version }), undefined, 'DELETE');
      else {
        const save: SocialSave = { id: post.id, version: post.version, key: crypto.randomUUID(), at: null, content: post.content,
          intent: action === 'publish' ? 'publish' : 'draft' };
        await api('social/posts', save);
        text = action === 'publish' ? 'Publishing now. Refresh in a minute to see the result.' : 'Schedule canceled. The post is a draft again.';
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      return;
    }
    setBusy(false);
    setMessage(text);
    await load();
  }

  function Post(row: { row: SocialRow; post: SocialPost }) {
    const post = row.post;
    const name = nameOf(row.row);
    const editable = () => mayEdit(props.session, post);
    const failures = () => post.results.filter(r => !r.success);
    const networkOf = (id: string) => accounts().find(a => a.id === id)?.network;
    const retryable = () => !!failures().length && !!post.key && !post.retried && may('create');
    const links = () => post.results.flatMap(r => { const found = networkOf(r.account); return r.success && r.url && found ? [{ url: r.url, network: found }] : []; });
    const removable = () => isEditable(post.status) && may('delete') && (post.status === 'Draft' || may('publish'));
    const publishable = () => editable() && may('publish');
    return (
      <>
        <Thumbnail src={imageOf(row.row)} video={post.content.kind === 'video'} status={post.status} />
        <div class="admin-main admin-row-target">
          <StatusWord status={post.status} />
          <a class="admin-name social-name" href={paths.social + '/' + post.id + (editable() ? '/edit' : '/preview')}>{name}</a>
          <p class="social-when"><span>{dateOf(row.row)}</span><NetworkIcons networks={row.row.networks} /></p>
          <Show when={metricsText(row.row.found)}>{text => <p>{text()}</p>}</Show>
          <Failures post={post} accounts={accounts()} />
          <Show when={failures().length && post.retried}><p>Tried again in a newer post.</p></Show>
        </div>
        <div class="admin-tools admin-event-actions">
          <Show when={editable()}><a class="admin-secondary" href={paths.social + '/' + post.id + '/edit'} aria-label={'Edit ' + name}><Icon name="edit" />Edit</a></Show>
          <a class="admin-secondary" href={paths.social + '/' + post.id + '/preview'} aria-label={'Preview ' + name}><Icon name="preview" />Preview</a>
          <Show when={links().length || (isLive(post.status) && may('create')) || publishable() || removable()}>
            <ActionMenu name={name}>
              <div><For each={links()}>{item => <a href={item.url} target="_blank" rel="noopener noreferrer"><Icon name={item.network} />Open on {networkNames[item.network]}</a>}</For></div>
              <div>
                <Show when={retryable()}><a href={paths.social + '/new?from=' + post.id + '&failed=1'}><Icon name="sync" />Try Again</a></Show>
                <Show when={isLive(post.status) && may('create')}><a href={paths.social + '/new?from=' + post.id}><Icon name="duplicate" />Post Again</a></Show>
              </div>
              <div>
                <Show when={publishable()}><button class="admin-publish" onClick={() => void change(post, 'publish')}><Icon name="globe" />{post.status === 'Scheduled' ? 'Publish Now' : 'Publish'}</button></Show>
                <Show when={publishable() && post.status === 'Scheduled'}><button class="admin-takedown" onClick={() => void change(post, 'cancel')}><Icon name="close" />Cancel Schedule</button></Show>
              </div>
              <div><Show when={removable()}><button class="admin-danger" onClick={() => void change(post, 'delete')}><Icon name="delete" />Delete</button></Show></div>
            </ActionMenu>
          </Show>
        </div>
      </>
    );
  }

  return (
    <>
      <Show when={error() && !page()}><LoadError message={error()} retry={() => void load()} /></Show>
      <Message tone="error" text={page() ? error() : ''} close={() => setError('')} />
      <Message tone="success" text={message()} close={() => setMessage('')} />
      <SocialHeading session={props.session} accounts={accounts()} refresh={() => void load()} />
      <div class="admin-tools admin-filters">
        <input type="search" aria-label="Search" placeholder="Search descriptions" value={search()} onInput={e => { setSearch(e.currentTarget.value); remember(); }} />
        <select aria-label="Network" onChange={e => { setNetwork(e.currentTarget.value as Network); remember(); }}>
          <option value="">All Networks</option>
          <For each={networks}>{n => <option value={n} selected={network() === n}>{networkNames[n]}</option>}</For>
        </select>
        <select aria-label="Post status" onChange={e => { setStatus(e.currentTarget.value as SocialStatus); remember(); }}>
          <option value="">All Statuses</option>
          <For each={socialStatuses}>{s => <option value={s} selected={status() === s}>{s}</option>}</For>
        </select>
      </div>
      <Show when={accounts().filter(a => !a.connected).length}>
        <p class="admin-warning">{nameList(accounts().filter(a => !a.connected).map(a => networkNames[a.network]))} needs to be reconnected before new posts can go out.{props.session.owner ? ' Open Accounts to sign in again.' : ' Ask the site owner to sign in again.'}</p>
      </Show>
      <Show when={feed()?.failed.length}>
        <p class="admin-warning">Totals and outside posts are unavailable for {nameList(feed()!.failed.flatMap(id => { const a = accounts().find(row => row.id === id); return a ? networkNames[a.network] : []; })) || 'one account'}.</p>
      </Show>
      <Show when={page()} fallback={
        <Show when={!error()}>
          <span class="sr-only" role="status">Loading posts…</span>
          <PostsSkeleton />
        </Show>
      }>
        <div class="admin-list admin-events" aria-busy={busy()}>
          <For each={shown()} fallback={<p>{rows().length ? 'No matching posts.' : accounts().length ? 'No posts yet.' : 'No accounts are connected yet.'}</p>}>
            {row => (
              <div class="admin-line social-line">
                <Show when={row.post} fallback={<>
                  <Thumbnail src={row.outside!.thumbnail} status="Posted" />
                  <div class="admin-main admin-row-target">
                    <StatusWord status="Posted" />
                    <a class="admin-name social-name" href={row.outside!.url || undefined} target="_blank" rel="noopener noreferrer">{nameOf(row)}</a>
                    <p class="social-when"><span>{dateOf(row)}</span><NetworkIcons networks={row.networks} /></p>
                    <Show when={metricsText(row.found)}>{text => <p>{text()}</p>}</Show>
                  </div>
                  <Show when={row.outside!.url}>{url =>
                    <div class="admin-tools admin-event-actions">
                      <a class="admin-secondary" href={url()} target="_blank" rel="noopener noreferrer"
                        aria-label={'View Post ' + nameOf(row) + ' on ' + networkNames[row.outside!.network]}><Icon name="external-link" />View Post</a>
                    </div>}</Show>
                </>}>{post => <Post row={row} post={post()} />}</Show>
              </div>
            )}
          </For>
        </div>
        <Show when={page()!.next !== null}><div><button class="admin-secondary" disabled={busy()} onClick={() => void load(true)}><Icon name="arrow-down" />{busy() ? 'Loading…' : 'Load More'}</button></div></Show>
      </Show>
      <Show when={previewed()}>{post => <SocialPreview content={post().content} accounts={accounts()} close={props.closePreview} />}</Show>
    </>
  );
}
