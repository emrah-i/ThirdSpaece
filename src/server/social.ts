import { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  chosenNetworks, draftProblems, networkNames, networks, newContent, placementFor, problems, saveSchema, statusOf,
  type FeedItem, type MediaKind, type Metrics, type Network, type Placement, type SocialAccount, type SocialContent, type SocialFeed,
  type SocialPage, type SocialPost, type SocialResult, type SocialSave,
} from '../shared/social';
import { can, type Permission } from '../shared/permissions';
import { forbidden, needs, sessionOf } from './access';
import type { Env } from './env';
import { openMedia, postForMe, PostForMeError, signedMedia } from './postforme';

// Post for Me includes account tokens in these. Copy only named fields out of them.
type RemoteAccount = { id: string; platform: string; username: string | null; profile_photo_url: string | null; status: string };
type RemoteMedia = { url: string; thumbnail_url?: string | null; alt_text?: string | null };
type RemoteConfig = Record<string, unknown> & { caption?: string | null };
type RemotePost = {
  id: string; external_id: string | null; caption: string; status: string; scheduled_at: string | null;
  platform_configurations: Partial<Record<Network, RemoteConfig | null>> | null;
  media: RemoteMedia[] | null; social_accounts: { id: string }[]; created_at: string; updated_at: string;
};
type RemoteResult = { post_id: string; social_account_id: string; success: boolean; error: unknown; platform_data: { url?: string } | null };
type RemoteItem = {
  platform: string; platform_post_id: string; social_post_id?: string | null; platform_url: string; caption: string | null;
  posted_at?: string | null; platform_data?: { title?: unknown } | null; media: RemoteMedia[] | RemoteMedia[][] | null; metrics?: Record<string, unknown> | null;
};
type List<T> = { data: T[]; meta: { total?: number } };
type Feed = { data: RemoteItem[]; meta: { cursor?: string; next?: string | null; has_more?: boolean } };

const pageSize = 100;
/** For each account. Six accounts stay under the forty requests allowed each minute. */
const feedPages = 6;
const uploadTypes = ['image/jpeg', 'video/mp4', 'video/quicktime'] as const;
const idParam = z.object({ id: z.string().regex(/^[\w-]{1,100}$/) });

/**
 * Post for Me stores one free-form name with each post. Ours reads ts.<key>.<event or ->.<kind>.
 * A post that covers another one's failed networks uses that post's key plus “~r”, so only one can exist.
 */
const kinds: MediaKind[] = ['photos', 'video', 'none'];
const nameOf = (key: string, event: string | undefined, kind: MediaKind) => ['ts', key, event ?? '-', kind].join('.');
function readName(name: string | null) {
  const [, key, event, kind] = /^ts\.([a-f0-9-]{36}(?:~r)*)\.([\w-]+)\.(photos|video|none)$/.exec(name ?? '') ?? [];
  return { key: key ?? '', event: event && event !== '-' ? event : undefined, kind: kind as MediaKind | undefined };
}

const shortTag = 'Shorts';

function toRemote(env: Env, save: SocialSave, key: string, chosen: Network[]) {
  const { content } = save;
  const kind = content.media.length ? content.kind : 'none';
  const configuration = (network: Network) => ({
    ...(content.custom[network] !== undefined && { caption: content.custom[network] }),
    ...((network === 'instagram' || network === 'facebook') && { placement: placementFor({ ...content, kind }, network) }),
    ...(network === 'instagram' && content.instagram.collaborators.length && { collaborators: content.instagram.collaborators }),
    ...(network === 'tiktok' && {
      ...(kind === 'photos' && content.tiktok.title.trim() && { title: content.tiktok.title.trim() }),
      ...(content.tiktok.audience && { privacy_status: content.tiktok.audience }),
      // Post for Me turns these off with null, and allows them when they are missing.
      allow_comment: content.tiktok.comment || null,
      allow_duet: content.tiktok.duet || null,
      allow_stitch: content.tiktok.stitch || null,
      auto_add_music: content.tiktok.music,
      disclose_your_brand: content.tiktok.ownBrand,
      disclose_branded_content: content.tiktok.paid,
      is_ai_generated: content.tiktok.ai,
    }),
    ...(network === 'youtube' && {
      title: content.youtube.title.trim(),
      privacy_status: content.youtube.audience,
      made_for_kids: content.youtube.kids,
      has_paid_product_placement: content.youtube.paid,
      contains_synthetic_media: content.youtube.ai,
      // YouTube decides what is a Short from the video itself. The tag remembers the choice for the editor.
      tags: content.youtube.placement === 'shorts' ? [shortTag] : [],
    }),
    ...(network === 'x' && {
      reply_settings: content.x.replies || null,
      paid_partnership: content.x.paid,
      made_with_ai: content.x.ai,
    }),
  });
  // An update replaces everything, and one without a time or draft flag goes out at once. Always send every field.
  return {
    caption: content.caption,
    social_accounts: content.accounts,
    media: content.media.map(({ src, alt }) => ({ url: openMedia(env, src), ...(alt.trim() && { alt_text: alt.trim() }) })),
    platform_configurations: Object.fromEntries(chosen.map(network => [network, configuration(network)])),
    external_id: nameOf(key, save.event, kind),
    scheduled_at: save.intent === 'schedule' ? new Date(save.at!).toISOString() : null,
    isDraft: save.intent === 'draft',
  };
}

function toContent(env: Env, post: RemotePost): SocialContent {
  const content = newContent();
  const { instagram, facebook, tiktok, youtube, x } = post.platform_configurations ?? {};
  const media = post.media ?? [];
  for (const network of networks) {
    const caption = post.platform_configurations?.[network]?.caption;
    if (typeof caption === 'string') content.custom[network] = caption;
  }
  const placed = (config?: RemoteConfig | null) =>
    ['timeline', 'reels', 'stories'].includes(String(config?.placement)) ? config!.placement as Exclude<Placement, 'shorts'> : 'timeline';
  return {
    ...content,
    accounts: post.social_accounts.map(({ id }) => id),
    caption: post.caption,
    kind: media.length ? readName(post.external_id).kind ?? 'photos' : 'none',
    media: media.map(({ url, alt_text }) => ({ src: signedMedia(env, url), alt: typeof alt_text === 'string' ? alt_text : '' })),
    instagram: { placement: placed(instagram), collaborators: Array.isArray(instagram?.collaborators) ? instagram.collaborators.map(String) : [] },
    facebook: { placement: placed(facebook) },
    tiktok: {
      title: typeof tiktok?.title === 'string' ? tiktok.title : '',
      audience: ['public', 'friends', 'followers', 'private'].includes(String(tiktok?.privacy_status))
        ? tiktok!.privacy_status as SocialContent['tiktok']['audience'] : '',
      comment: tiktok?.allow_comment === true, duet: tiktok?.allow_duet === true, stitch: tiktok?.allow_stitch === true,
      music: tiktok?.auto_add_music === true, ownBrand: tiktok?.disclose_your_brand === true,
      paid: tiktok?.disclose_branded_content === true, ai: tiktok?.is_ai_generated === true,
    },
    youtube: {
      placement: !youtube || (Array.isArray(youtube.tags) && youtube.tags.includes(shortTag)) ? 'shorts' : 'timeline',
      title: typeof youtube?.title === 'string' ? youtube.title : '',
      audience: ['public', 'unlisted', 'private'].includes(String(youtube?.privacy_status))
        ? youtube!.privacy_status as SocialContent['youtube']['audience'] : 'public',
      kids: youtube?.made_for_kids === true, paid: youtube?.has_paid_product_placement === true, ai: youtube?.contains_synthetic_media === true,
    },
    x: {
      replies: ['following', 'mentionedUsers', 'verified'].includes(String(x?.reply_settings))
        ? x!.reply_settings as SocialContent['x']['replies'] : '',
      paid: x?.paid_partnership === true, ai: x?.made_with_ai === true,
    },
  };
}

const errorText = (error: unknown) => (typeof error === 'string' ? error
  : error && typeof error === 'object' && 'message' in error ? String(error.message) : '').slice(0, 300) || 'No reason was given.';
const webUrl = (url: unknown) => typeof url === 'string' && /^https:\/\//i.test(url) ? url : '';

/** Each network names its totals differently. Facebook’s and LinkedIn’s video views leave out short ones, so the wider count comes first. X keeps its totals one level down. */
export function metricsOf(metrics: Record<string, unknown> | null | undefined): Metrics {
  const all: Record<string, unknown> = { ...metrics, ...(metrics?.public_metrics as Record<string, unknown> | undefined) };
  const first = (...names: string[]) => names.map(name => all[name]).find(value => typeof value === 'number') as number | undefined;
  const reposts = first('retweet_count');
  return {
    likes: first('likes', 'like_count', 'likeCount', 'reactions_total'),
    comments: first('comments', 'comment_count', 'commentCount', 'reply_count'),
    shares: reposts === undefined ? first('shares', 'share_count', 'shareCount') : reposts + (first('quote_count') ?? 0),
    saves: first('saved', 'bookmark_count'),
    views: first('views', 'view_count', 'media_views', 'video_views', 'impressionCount', 'impression_count', 'videoView'),
  };
}

/** Post for Me is the only record of posts. Nothing here is copied to the database. */
export function socialRoutes(admin: FastifyInstance, env: Env) {
  const call = <T>(path: string, method?: string, body?: unknown) => postForMe<T>(env, path, method, body);
  const saved = new Map<string, { until: number; value: Promise<unknown> }>();
  /** Reopening the page shouldn't use up the forty requests allowed each minute. */
  function briefly<T>(key: string, load: () => Promise<T>, minutes = 1): Promise<T> {
    const now = Date.now();
    for (const [name, { until }] of saved) if (until <= now) saved.delete(name);
    const known = saved.get(key);
    if (known) return known.value as Promise<T>;
    const value = load();
    saved.set(key, { until: now + minutes * 60000, value });
    value.catch(() => saved.delete(key));
    return value;
  }
  const readAccounts = async () => (await call<List<RemoteAccount>>('/social-accounts?limit=100')).data.flatMap((row): (SocialAccount & { picture: string })[] => {
    const network = networks.find(name => name === row.platform);
    const picture = webUrl(row.profile_photo_url);
    return network ? [{ id: row.id, network, name: row.username || networkNames[network], picture,
      photo: picture && signedMedia(env, picture), connected: row.status === 'connected' }] : [];
  });
  const accounts = () => briefly('accounts', readAccounts);
  const list = (params: [string, string][]) => call<List<RemotePost>>('/social-posts?' + new URLSearchParams(params));
  /** Finds a post by its key, whatever its media. Its event never changes after the first save. */
  const find = async (key: string, event?: string) =>
    (await list(kinds.map((kind): [string, string] => ['external_id', nameOf(key, event, kind)]))).data[0] as RemotePost | undefined;

  function toPost(row: RemotePost, results: RemoteResult[], keys: Set<string>): SocialPost {
    const { key, event } = readName(row.external_id);
    const content = toContent(env, row);
    const own = results.filter(r => r.post_id === row.id).map((r): SocialResult => ({
      account: r.social_account_id, success: r.success, error: r.success ? '' : errorText(r.error), url: webUrl(r.platform_data?.url),
    }));
    return {
      id: row.id, version: row.updated_at, key, event, retried: !!key && keys.has(key + '~r'),
      status: statusOf(row.status, content.accounts, own),
      at: row.status === 'draft' ? null : row.scheduled_at ?? row.created_at, content, results: own,
    };
  }
  async function withResults(rows: RemotePost[]) {
    const done = rows.filter(row => row.status === 'processed');
    const results = done.length ? (await call<List<RemoteResult>>('/social-post-results?' +
      new URLSearchParams([['limit', String(pageSize)], ...done.map(({ id }) => ['post_id', id])]))).data : [];
    const keys = new Set(rows.map(row => readName(row.external_id).key));
    return rows.map(row => toPost(row, results, keys));
  }

  admin.get('/social/accounts', needs('social.read'), async (): Promise<SocialAccount[]> =>
    (await accounts()).map(({ picture, ...account }) => account));

  // Connecting changes where the whole team posts, so it belongs to the Owner. Statistics need the feeds permission.
  admin.post('/social/accounts/connect', needs('owner'), async (req) => {
    const { network } = z.strictObject({ network: z.enum(networks) }).parse(req.body);
    const { url } = await call<{ url: string }>('/social-accounts/auth-url', 'POST', {
      platform: network, permissions: ['posts', 'feeds'],
      ...(network === 'linkedin' && { platform_data: { linkedin: { connection_type: 'organization' } } }),
      ...(network === 'instagram' && { platform_data: { instagram: { connection_type: 'instagram' } } }),
    });
    if (!webUrl(url)) throw new PostForMeError('Post for Me didn’t return a sign-in page. Try again.', 503);
    saved.clear();
    return { url };
  });

  admin.get('/social/posts', needs('social.read'), async (req): Promise<SocialPage> => {
    const { offset } = z.object({ offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const [open, done] = await Promise.all([
      offset ? { data: [] } : list([['limit', String(pageSize)], ['status', 'draft'], ['status', 'scheduled'], ['status', 'processing']]),
      list([['limit', String(pageSize)], ['offset', String(offset)], ['status', 'processed']]),
    ]);
    const next = offset + done.data.length;
    return { posts: await withResults([...open.data, ...done.data]), next: done.data.length && next < (done.meta.total ?? 0) ? next : null };
  });

  admin.get('/social/posts/:id', needs('social.read'), async (req): Promise<SocialPost> => {
    const { id } = idParam.parse(req.params);
    const row = await call<RemotePost>('/social-posts/' + id);
    const { key, event } = readName(row.external_id);
    const retry = key && row.status === 'processed' ? await find(key + '~r', event) : undefined;
    return (await withResults(retry ? [row, retry] : [row]))[0];
  });

  /** An account's newest posts, or all of them from the last few days. Facebook gives ten at a time. */
  async function readFeed(id: string, days?: number) {
    const rows = new Map<string, RemoteItem>();
    let cursor = '';
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({ limit: '25', expand: 'metrics', ...(cursor && { cursor }) });
      const { data, meta } = await briefly('feed ' + id + ' ' + cursor, () => call<Feed>('/social-account-feeds/' + encodeURIComponent(id) + '?' + query), 5);
      for (const row of data) rows.set(row.platform_post_id, row);
      const next = (meta.has_more ?? !!meta.next) && meta.cursor !== cursor ? meta.cursor : undefined;
      // Pinned posts come first, so the last one shows how far back this page goes.
      const covered = !days || !data.length || Date.parse(data.at(-1)!.posted_at ?? '') < Date.now() - (days + 1) * 86400000;
      if (covered || !next || page === feedPages) return { rows: [...rows.values()], short: !covered && !!next };
      cursor = next;
    }
  }

  /** Posts on the accounts themselves, with their totals, including any made outside the portal. */
  admin.get('/social/feed', needs('social.read'), async (req): Promise<SocialFeed> => {
    const { days } = z.object({ days: z.coerce.number().int().min(1).max(180).optional() }).parse(req.query);
    const items: FeedItem[] = [];
    const failed: string[] = [];
    const short: string[] = [];
    // One at a time, to stay under the limit of five requests a second.
    for (const { id, network, connected } of await accounts()) {
      if (!connected) continue;
      try {
        const feed = await readFeed(id, days);
        if (feed.short) short.push(id);
        items.push(...feed.rows.map((row): FeedItem => {
          const [media] = (row.media ?? []).flat();
          const picture = webUrl(media?.thumbnail_url) || webUrl(media?.url);
          return { id: row.platform_post_id, account: id, network, post: row.social_post_id ?? null, url: webUrl(row.platform_url),
            caption: row.caption || (typeof row.platform_data?.title === 'string' ? row.platform_data.title : ''), at: row.posted_at ?? null, thumbnail: picture ? signedMedia(env, picture) : null, metrics: metricsOf(row.metrics) };
        }));
      } catch { failed.push(id); }
    }
    return { items, failed, short };
  });

  admin.get('/social/media', needs('social.read'), async (req, reply) => {
    const url = openMedia(env, '/api/admin/social/media' + req.url.slice(req.url.indexOf('?')));
    const range = req.headers.range;
    // Limit the wait for an answer, not the time a long video takes to play.
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(), 15000);
    const response = await fetch(url, { headers: range ? { Range: range } : {}, signal: waiting.signal }).catch(() => undefined);
    clearTimeout(timer);
    const type = response?.headers.get('content-type')?.split(';')[0] ?? '';
    if (!response?.ok || !response.body || !/^(image\/(jpeg|png|webp|gif|heic|avif)|video\/(mp4|quicktime|webm))$/.test(type))
      return reply.code(404).send({ message: 'This file is no longer available.' });
    reply.code(response.status).type(type).header('Cache-Control', 'private, max-age=3600').header('Accept-Ranges', 'bytes');
    for (const name of ['content-length', 'content-range']) {
      const value = response.headers.get(name);
      if (value && !response.headers.get('content-encoding')) reply.header(name, value);
    }
    return reply.send(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]));
  });

  const writing: { any: Permission[] } = { any: ['social.create', 'social.update'] };
  admin.post('/social/uploads', needs(writing), async (req) => {
    z.strictObject({ type: z.enum(uploadTypes) }).parse(req.body);
    const { upload_url, media_url } = await call<{ upload_url: string; media_url: string }>('/media/create-upload-url', 'POST');
    const { origin } = new URL(upload_url);
    // The page's security policy only lets browsers send files to the address named here.
    if (origin !== env.POST_FOR_ME_UPLOAD_ORIGIN)
      throw new PostForMeError('Uploads aren’t set up yet. Set POST_FOR_ME_UPLOAD_ORIGIN to ' + origin + ' on the Worker.', 503);
    return { upload: upload_url, src: signedMedia(env, media_url) };
  });

  /** Refuses to touch a post that is going out, has gone out, or was changed by someone else. */
  async function current(id: string, version?: string) {
    const row = await call<RemotePost>('/social-posts/' + id);
    if (row.status !== 'draft' && row.status !== 'scheduled')
      throw new PostForMeError('This post is already going out, so it can’t be changed.', 409);
    if (row.updated_at !== version) throw new PostForMeError('This post was changed since you opened it. Reload it before making changes.', 409);
    if (row.status === 'scheduled' && Date.parse(row.scheduled_at ?? '') - Date.now() < 120000)
      throw new PostForMeError('This post goes out in less than two minutes, so it can’t be changed.', 409);
    return row;
  }

  admin.post('/social/posts', { bodyLimit: 512 * 1024, ...needs((req) => req.body?.id ? 'social.update' : 'social.create') }, async (req, reply) => {
    const save = saveSchema.parse(req.body);
    const session = sessionOf(req);
    if (save.intent !== 'draft' && !can(session, 'social.publish')) return reply.code(403).send(forbidden);
    const known = await accounts();
    const chosen = chosenNetworks(save.content, known);
    if (save.content.accounts.some(id => !known.some(a => a.id === id)))
      throw new PostForMeError('One of the chosen accounts is no longer connected. Reload the page.', 409);
    const content = { ...save.content, kind: save.content.media.length ? save.content.kind : 'none' as const };
    const [problem] = save.intent === 'draft' ? draftProblems(content) : problems(content, chosen);
    if (problem) throw new PostForMeError((problem.network ? networkNames[problem.network] + ': ' : '') + problem.text, 400);
    if (save.intent !== 'draft') {
      const away = known.find(a => content.accounts.includes(a.id) && !a.connected);
      if (away) throw new PostForMeError(networkNames[away.network] + ' needs to be reconnected before posting.', 409);
    }
    if (save.intent === 'schedule' && (!save.at || Date.parse(save.at) - Date.now() < 300000))
      throw new PostForMeError('Choose a time at least five minutes from now.', 400);

    if (save.id) {
      const row = await current(save.id, save.version);
      if (row.status === 'scheduled' && !can(session, 'social.publish')) return reply.code(403).send(forbidden);
      const { key, event } = readName(row.external_id);
      const body = toRemote(env, { ...save, content, event: key ? event : save.event }, key || save.key, chosen);
      return toPost(await call<RemotePost>('/social-posts/' + save.id, 'PUT', body), [], new Set());
    }

    let key: string = save.key;
    if (save.retry) {
      const failed = await find(save.retry, save.event);
      if (!failed) throw new PostForMeError('The original post is no longer in Post for Me.', 404);
      key = readName(failed.external_id).key + '~r';
    }
    if (await find(key, save.event)) throw new PostForMeError(save.retry ? 'Someone is already trying this post again. Find it on the Social Media page.'
      : 'This post was already saved. Open it from the Social Media page.', 409);
    try {
      return toPost(await call<RemotePost>('/social-posts', 'POST', toRemote(env, { ...save, content }, key, chosen)), [], new Set());
    } catch (error) {
      if (!(error instanceof PostForMeError) || !error.uncertain) throw error;
      // It may have been saved even though the answer never came. Look before anyone tries again.
      const found = await find(key, save.event).catch(() => undefined);
      if (!found) throw error;
      return toPost(found, [], new Set());
    }
  });

  admin.delete('/social/posts/:id', needs('social.delete'), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { version } = z.object({ version: z.string().max(100) }).parse(req.query);
    const row = await current(id, version);
    if (row.status === 'scheduled' && !can(sessionOf(req), 'social.publish')) return reply.code(403).send(forbidden);
    await call('/social-posts/' + id, 'DELETE');
    return { ok: true };
  });
}
