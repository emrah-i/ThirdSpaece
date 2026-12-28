import { createMemo, createSignal, For, onCleanup, Show, type JSX } from 'solid-js';
import { Icon } from '../components/Icon';
import {
  analyze, axisTop, bucketText, changeText, dayText, periods, type Analysis, type Bucket, type Period, type Totals,
} from '../shared/analytics';
import { analyticsPath } from '../shared/adminRoutes';
import type { AdminSession } from '../shared/permissions';
import { nameList, networkNames, networks, type Network, type SocialAccount, type SocialFeed } from '../shared/social';
import { api } from './editor';
import { AnalyticsSkeleton, NumbersSkeleton } from './Skeleton';
import { LoadError } from './LoadError';
import { metricsText, nameOf, NetworkIcons, SocialHeading, socialTime, Thumbnail, type socialData } from './Social';

const full = (value?: number) => value?.toLocaleString('en-US') ?? '–';
const short = (value?: number) => value === undefined || value < 10000 ? full(value)
  : value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const percent = (value?: number) => value === undefined ? '–' : (value * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
const plural = (count: number) => full(count) + (count === 1 ? ' post' : ' posts');

const measures: { key: keyof Totals; label: string; show: (value?: number) => string }[] = [
  { key: 'views', label: 'Views', show: short },
  { key: 'engagement', label: 'Engagement', show: short },
  { key: 'rate', label: 'Engagement Rate', show: percent },
  { key: 'posts', label: 'Posts Published', show: short },
];

/** The headline numbers, each compared with the same number of days before. */
function Numbers(props: { analysis: Analysis; days: Period; posts?: boolean }) {
  return (
    <dl class="social-numbers">
      <For each={measures.filter(m => props.posts || m.key !== 'posts')}>{measure => {
        const change = () => changeText(props.analysis.totals[measure.key], props.analysis.previous?.[measure.key], measure.key === 'rate');
        return (
          <div>
            <dt>{measure.label}</dt>
            <dd>{measure.show(props.analysis.totals[measure.key])}</dd>
            <dd class="social-change">
              <Show when={change()} fallback="No earlier number to compare">
                <strong data-change={change()[0]}>{change()}</strong> from the {props.days} days before
              </Show>
            </dd>
          </div>
        );
      }}</For>
    </dl>
  );
}

const accountNames = (accounts: SocialAccount[]) => nameList(networks.filter(n => accounts.some(a => a.network === n)).map(n => networkNames[n]));
/** What the numbers leave out, so a low total is never mistaken for a bad month. */
const Gaps = (props: { analysis: Analysis }) => (
  <>
    <Show when={props.analysis.missing.length}>
      <p class="admin-warning">These numbers leave out {accountNames(props.analysis.missing)}. The site owner may need to sign in again under Accounts.</p>
    </Show>
    <For each={props.analysis.cut}>{({ account, from }) =>
      <p class="admin-warning">{networkNames[account.network]} has too many posts to read at once, so its numbers start on {dayText(from)}.</p>}</For>
  </>
);

/** The dashboard's section: the last 30 days across every network. */
export function SocialNumbers(props: { data: ReturnType<typeof socialData> }) {
  const analysis = createMemo(() => { const feed = props.data.feed(); return feed && analyze(feed, props.data.accounts(), 30); });
  return (
    // The posts below already explain a failure that affects both.
    <Show when={!props.data.error() && !(props.data.ready() && !props.data.accounts().length)}>
      <section class="social-summary" aria-labelledby="analytics-heading">
        <div class="admin-row">
          <h2 id="analytics-heading">Social Analytics</h2>
          <a class="text-link" href={analyticsPath}><span class="link-label">All Analytics</span><Icon name="arrow-right" /></a>
        </div>
        <Show when={!props.data.feedError()} fallback={<LoadError message={props.data.feedError()} retry={() => void props.data.load()} />}>
          <p>Posts from the last 30 days, on every network</p>
          <Show when={analysis()}>{found => <Gaps analysis={found()} />}</Show>
          <Show when={analysis()} fallback={<NumbersSkeleton count={3} />}>{found => <Numbers analysis={found()} days={30} />}</Show>
        </Show>
      </section>
    </Show>
  );
}

function Chart(props: { buckets: Bucket[] }) {
  const [measure, setMeasure] = createSignal<'views' | 'engagement'>('views');
  const [active, setActive] = createSignal<number>();
  const value = (bucket: Bucket) => bucket.totals[measure()] ?? 0;
  const top = () => axisTop(Math.max(...props.buckets.map(value)));
  const label = () => measure() === 'views' ? 'views' : 'engagement';
  const middle = (index: number) => (index + .5) / props.buckets.length * 100;
  const dated = () => props.buckets.filter(bucket => bucket.totals.posts);
  // Three dates fit on a phone, and the hovered bar names its own.
  const ticks = () => [0, Math.floor(props.buckets.length / 2), props.buckets.length - 1];
  return (
    <section class="social-panel" aria-labelledby="chart-heading">
      <div class="admin-row">
        <h2 id="chart-heading">{measure() === 'views' ? 'Views' : 'Engagement'} by Publishing Date</h2>
        <div class="admin-switch" role="group" aria-label="Chart">
          <For each={['views', 'engagement'] as const}>{key =>
            <button type="button" aria-pressed={measure() === key} onClick={() => setMeasure(key)}>{key === 'views' ? 'Views' : 'Engagement'}</button>}</For>
        </div>
      </div>
      <Show when={props.buckets.some(value)} fallback={<p class="social-none">{dated().length ? 'No ' + label() + ' reported yet.' : 'No posts in this period.'}</p>}>
        {/* Lifting a finger also counts as leaving, so a tapped bar keeps its numbers. */}
        <div class="social-chart" aria-hidden="true" onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(undefined); }}>
          <For each={[top(), ...(top() > 1 ? [top() / 2] : []), 0]}>{mark =>
            <span class="social-axis" style={{ '--at': mark / top() }}>{short(mark)}</span>}</For>
          <div class="social-bars">
            <For each={props.buckets}>{(bucket, index) =>
              <span classList={{ 'social-active': active() === index() }} onPointerEnter={() => setActive(index())} onPointerDown={() => setActive(index())}>
                <i style={{ '--size': value(bucket) / top() }} />
              </span>}</For>
            <Show when={props.buckets[active() ?? -1]}>{bucket =>
              <div class="social-tip" style={{ '--at': middle(active()!) + '%' }}>
                <strong>{bucket().totals.posts && bucket().totals[measure()] === undefined ? 'No ' + label() + ' reported' : full(bucket().totals[measure()] ?? 0) + ' ' + label()}</strong>
                <span>{bucketText(bucket())}, {plural(bucket().totals.posts)}</span>
              </div>}</Show>
          </div>
          <div class="social-dates"><For each={ticks()}>{index => <span>{dayText(props.buckets[index].from)}</span>}</For></div>
        </div>
      </Show>
      <Show when={dated().length}>
        <details class="social-details">
          <summary>Show as Table</summary>
          <Table head="Published" rows={dated().map(bucket => ({ name: bucketText(bucket), totals: bucket.totals }))} />
        </details>
      </Show>
    </section>
  );
}

const Table = (props: { head: string; rows: { name: string; icon?: Network; totals: Totals }[] }) => (
  <table class="social-table">
    <thead><tr><th scope="col">{props.head}</th><th scope="col">Posts</th><th scope="col">Views</th><th scope="col">Engagement</th><th scope="col">Rate</th></tr></thead>
    <tbody>
      <For each={props.rows}>{row => (
        <tr>
          <th scope="row"><Show when={row.icon}>{icon => <Icon name={icon()} />}</Show>{row.name}</th>
          <td>{full(row.totals.posts)}</td><td>{full(row.totals.views)}</td><td>{full(row.totals.engagement)}</td><td>{percent(row.totals.rate)}</td>
        </tr>
      )}</For>
    </tbody>
  </table>
);

/** The weekday whose posts are seen the most, then every day to compare it with. */
function BestDay(props: { analysis: Analysis }) {
  const best = () => props.analysis.weekdays.reduce((a, b) => (b.views ?? 0) > (a.views ?? 0) ? b : a);
  return (
    <section class="social-panel social-best" aria-labelledby="best-heading">
      <h2 id="best-heading">Best Day to Post</h2>
      <Show when={best().views} fallback={<p class="social-none">{props.analysis.totals.posts ? 'No views reported yet.' : 'No posts in this period.'}</p>}>
        <div>
          <strong>{best().name}</strong>
          <p>{full(best().views)} views per post, based on {plural(best().posts)}</p>
        </div>
        <ul>
          <For each={props.analysis.weekdays}>{day =>
            <li><span>{day.name}</span><i aria-hidden="true" style={{ '--size': (day.views ?? 0) / best().views! }} /><span>{full(day.views)}</span></li>}</For>
        </ul>
      </Show>
    </section>
  );
}

export function SocialAnalytics(props: { session: AdminSession }) {
  const query = new URLSearchParams(location.search);
  const [days, setDays] = createSignal<Period>(periods.find(n => String(n) === query.get('days')) ?? 30);
  const [network, setNetwork] = createSignal(networks.find(n => n === query.get('network')));
  /** Keeps its own number of days, so the page never mixes one period's posts with another's dates. */
  const [loaded, setLoaded] = createSignal<{ days: Period; feed: SocialFeed; accounts: SocialAccount[] }>();
  const [busy, setBusy] = createSignal(true);
  const [error, setError] = createSignal('');
  let latest = 0;
  onCleanup(() => { latest = -1; });

  function remember() {
    const params = new URLSearchParams({ ...(days() !== 30 && { days: String(days()) }), ...(network() && { network: network()! }) });
    history.replaceState(history.state, '', analyticsPath + (params.size ? '?' + params : ''));
  }
  async function load() {
    const request = ++latest;
    const chosen = days();
    setBusy(true);
    setError('');
    try {
      const [accounts, feed] = await Promise.all([api<SocialAccount[]>('social/accounts'), api<SocialFeed>('social/feed?days=' + chosen * 2)]);
      if (request === latest) setLoaded({ days: chosen, feed, accounts });
    } catch (err) {
      if (request === latest) { setLoaded(undefined); setError((err as Error).message); }
    } finally { if (request === latest) setBusy(false); }
  }
  void load();
  const analysis = createMemo(() => { const found = loaded(); return found && analyze(found.feed, found.accounts, found.days, network()); });
  const Panel = (panel: { id: string; heading: string; children: JSX.Element }) => (
    <section class="social-panel" aria-labelledby={panel.id}><h2 id={panel.id}>{panel.heading}</h2>{panel.children}</section>
  );

  return (
    <>
      <Show when={error()}><LoadError message={error()} retry={() => void load()} /></Show>
      <SocialHeading session={props.session} accounts={loaded()?.accounts ?? []} analytics refresh={() => void load()} />
      <div class="admin-tools admin-filters">
        <div class="admin-switch" role="group" aria-label="Period">
          <For each={periods}>{n =>
            <button type="button" aria-pressed={days() === n} onClick={() => { if (days() === n) return; setDays(n); remember(); void load(); }}>{n} Days</button>}</For>
        </div>
        <select aria-label="Network" onChange={e => { setNetwork(networks.find(n => n === e.currentTarget.value)); remember(); }}>
          <option value="">All Networks</option>
          <For each={networks}>{n => <option value={n} selected={network() === n}>{networkNames[n]}</option>}</For>
        </select>
      </div>
      <span class="sr-only" role="status">{busy() ? 'Loading analytics…' : ''}</span>
      <Show when={analysis()} fallback={<Show when={busy()}>
        <AnalyticsSkeleton />
      </Show>}>{found => (
        <Show when={loaded()!.accounts.length} fallback={<p>No accounts are connected yet.</p>}>
          <div class="social-results" aria-busy={busy()}>
            <Gaps analysis={found()} />
            <Numbers analysis={found()} days={loaded()!.days} posts />
            <Chart buckets={found().buckets} />
            <div class="admin-columns">
              <div class="social-stack">
                <Panel id="networks-heading" heading="By Network">
                  <Show when={found().networks.length} fallback={<p class="social-none">{networkNames[network()!]} isn’t connected.</p>}>
                    <Table head="Network" rows={found().networks.map(row => ({ name: networkNames[row.network], icon: row.network, totals: row.totals }))} />
                  </Show>
                </Panel>
                <BestDay analysis={found()} />
              </div>
              <Panel id="top-heading" heading="Top Posts">
                <div class="social-top">
                  <For each={found().top} fallback={<p class="social-none">{found().totals.posts ? 'No totals reported yet.' : 'No posts in this period.'}</p>}>{post => (
                    <div class="admin-line social-line">
                      <Thumbnail src={post.items.find(item => item.thumbnail)?.thumbnail} />
                      <div class="admin-main admin-row-target">
                        <a class="admin-name social-name" href={post.best.url || undefined} target="_blank" rel="noopener noreferrer">{nameOf(post.best)}</a>
                        <p class="social-when"><span>{socialTime(post.at)}</span><NetworkIcons networks={post.networks} /></p>
                        <p>{metricsText(post.items)}</p>
                      </div>
                    </div>
                  )}</For>
                </div>
              </Panel>
            </div>
            <p>Each number is the current total for posts published in this period, so newer posts are still growing. Instagram can take two days to report.
              Engagement is likes, comments, shares and saves, and its rate is for each view. A dash means the network doesn’t report it or, for a day of the week, that no posts have views to count.</p>
          </div>
        </Show>
      )}</Show>
    </>
  );
}
