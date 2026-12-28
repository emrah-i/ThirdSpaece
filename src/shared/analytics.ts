import { networks, socialZone, type FeedItem, type Network, type SocialAccount, type SocialFeed } from './social';

/** The periods offered, in days. Today counts as the last one. */
export const periods = [7, 30, 90] as const;
export type Period = (typeof periods)[number];

export type Totals = {
  /** A post sent to several networks counts once. */
  posts: number;
  /** Missing when no network reports it, which is different from zero. */
  views?: number; engagement?: number;
  /** Engagement for each view, from posts that report both. */
  rate?: number;
};
export type Bucket = { from: number; to: number; totals: Totals };
/** One day of the week. `views` is the average for each post published on it, and missing when none reports views. */
export type Weekday = { name: string; posts: number; views?: number };
const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export type TopPost = { id: string; items: FeedItem[]; best: FeedItem; at: string; networks: Network[] };

/** Whole days since 1970, by the community's calendar. */
export const dayNumber = (value: string | number) =>
  Date.parse(new Date(value).toLocaleDateString('en-CA', { timeZone: socialZone })) / 86400000;
export const dayText = (day: number) =>
  new Date(day * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
export const bucketText = ({ from, to }: Pick<Bucket, 'from' | 'to'>) => dayText(from) + (to > from ? ' to ' + dayText(to) : '');

const add = (values: (number | undefined)[]) => {
  const known = values.filter(value => value !== undefined);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : undefined;
};
const groupOf = (item: FeedItem) => item.post ?? item.account + ' ' + item.id;
/** Likes, comments, shares and saves. */
export const engagementOf = ({ metrics }: FeedItem) => add([metrics.likes, metrics.comments, metrics.shares, metrics.saves]);

export function totalsOf(items: FeedItem[]): Totals {
  const both = items.filter(item => item.metrics.views && engagementOf(item) !== undefined);
  return {
    posts: new Set(items.map(groupOf)).size,
    views: add(items.map(item => item.metrics.views)),
    engagement: add(items.map(engagementOf)),
    rate: both.length ? add(both.map(engagementOf))! / add(both.map(item => item.metrics.views))! : undefined,
  };
}

/** Everything the portal shows about a period. Each post's current totals count toward the day it was published. */
export function analyze(feed: SocialFeed, accounts: SocialAccount[], days: Period, network?: Network, now = Date.now()) {
  const today = dayNumber(now);
  const start = today - days + 1;
  const dated = feed.items.flatMap(item => item.at && (!network || item.network === network) ? [{ item, day: dayNumber(item.at) }] : []);
  const between = (from: number, to: number) => dated.filter(({ day }) => day >= from && day <= to).map(({ item }) => item);
  const items = between(start, today);

  const own = accounts.filter(a => !network || a.network === network);
  // Very busy accounts stop before the period does. Say so instead of comparing with half a period.
  const cut = own.filter(a => feed.short.includes(a.id)).map(account => ({ account,
    from: Math.min(today, ...feed.items.flatMap(item => item.account === account.id && item.at ? dayNumber(item.at) : [])) }));
  const size = days > 30 ? 7 : 1;
  const buckets: Bucket[] = [];
  for (let to = today; to >= start; to -= size) {
    const from = Math.max(start, to - size + 1);
    buckets.unshift({ from, to, totals: totalsOf(between(from, to)) });
  }

  const groups = new Map<string, FeedItem[]>();
  for (const item of items) groups.set(groupOf(item), [...groups.get(groupOf(item)) ?? [], item]);
  const score = (list: FeedItem[]) => [add(list.map(item => item.metrics.views)) ?? 0, add(list.map(engagementOf)) ?? 0];
  const byScore = (a: FeedItem[], b: FeedItem[]) => score(b)[0] - score(a)[0] || score(b)[1] - score(a)[1];
  const top = [...groups].sort(([, a], [, b]) => byScore(a, b)).filter(([, list]) => score(list).some(Boolean)).slice(0, 5)
    .map(([id, list]): TopPost => ({ id, items: list, best: [...list].sort((a, b) => byScore([a], [b]))[0],
      at: list.map(item => item.at!).sort()[0], networks: networks.filter(name => list.some(item => item.network === name)) }));

  // A post sent to several networks counts once, on the day it first went out. Posts without views would pull the average down.
  const seen = [...groups.values()].flatMap(list => {
    const views = add(list.map(item => item.metrics.views));
    return views === undefined ? [] : [{ views, day: Math.min(...list.map(item => dayNumber(item.at!))) }];
  });
  const weekdays = weekdayNames.map((name, index): Weekday => {
    // Day 0 was a Thursday.
    const own = seen.filter(({ day }) => (day + 4) % 7 === index);
    return { name, posts: own.length, ...(own.length && { views: Math.round(add(own.map(({ views }) => views))! / own.length) }) };
  });

  return {
    totals: totalsOf(items),
    previous: cut.some(({ from }) => from > start - days) ? undefined : totalsOf(between(start - days, start - 1)),
    buckets, top, weekdays,
    networks: networks.filter(name => own.some(a => a.network === name))
      .map(name => ({ network: name, totals: totalsOf(items.filter(item => item.network === name)) })),
    /** Accounts that are left out entirely, and ones that only go back to a certain day. */
    missing: own.filter(a => !a.connected || feed.failed.includes(a.id)),
    cut: cut.filter(({ from }) => from > start),
  };
}
export type Analysis = ReturnType<typeof analyze>;

/** “+12%”, or nothing when there is nothing to compare with. Rates change by points. */
export function changeText(now: number | undefined, before: number | undefined, rate = false) {
  if (now === undefined || before === undefined || (!rate && !before)) return '';
  const change = rate ? Math.round((now - before) * 1000) / 10 : Math.round((now - before) / before * 100);
  const size = Math.abs(change).toLocaleString('en-US');
  return (change > 0 ? '+' : change < 0 ? '−' : '') + size + (rate ? size === '1' ? ' point' : ' points' : '%');
}

/** The top of the chart's axis: a round number whose half is whole too. */
export function axisTop(max: number) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, max)));
  return (unit > 1 ? [1, 2, 3, 4, 6, 8, 10] : [1, 2, 4, 6, 8, 10]).map(step => step * unit).find(value => value >= max)!;
}
