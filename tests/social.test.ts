import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import site from '../src/content/site.json';
import { createApi } from '../src/server/api';
import type { Env } from '../src/server/env';
import { signedMedia } from '../src/server/postforme';
import { metricsOf } from '../src/server/social';
import { analyze, axisTop, bucketText, changeText, dayNumber } from '../src/shared/analytics';
import { adminRoute, isEditor, redirectAdmin, tabFor } from '../src/shared/adminRoutes';
import { expandPermissions, type Permission } from '../src/shared/permissions';
import {
  captionLength, isShort, newContent, placementFor, problems, recentPosts, socialRows, statusOf,
  type FeedItem, type SocialAccount, type SocialContent, type SocialPost, type VideoShape,
} from '../src/shared/social';
import { membership } from './session';

const env: Env = {
  ENVIRONMENT: 'production', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public',
  RATE_LIMITER: { limit: async () => ({ success: true }) }, POST_FOR_ME_API_KEY: 'testonly', POST_FOR_ME_UPLOAD_ORIGIN: 'https://files.example.test',
};
const headers = { origin: site.url, cookie: 'ts_session=example' };
const root = 'https://api.postforme.dev/v1';
const key = '11111111-1111-4111-8111-111111111111';
const later = () => new Date(Date.now() + 86400000).toISOString();
const photo = 'https://files.example.test/one.jpg';
type Call = { method: string; path: string; query: URLSearchParams; body?: any };
type Answer = unknown | ((call: Call) => unknown);
let calls: Call[];

const account = (id: string, platform: string, more = {}) => ({ id, platform, username: 'thirdspaece', profile_photo_url: null, status: 'connected',
  access_token: 'secret-access', refresh_token: 'secret-refresh', ...more });
const accounts = { data: [account('spc_ig', 'instagram'), account('spc_li', 'linkedin'), account('spc_tt', 'tiktok'), account('spc_yt', 'youtube'), account('spc_x', 'x'), account('spc_th', 'threads')], meta: {} };
const remote = (more = {}) => ({ id: 'sp_1', external_id: `ts.${key}.-.photos`, caption: 'Hello', status: 'draft', scheduled_at: null,
  platform_configurations: {}, media: [{ url: photo, alt_text: 'Friends' }], social_accounts: [account('spc_ig', 'instagram')],
  created_at: '2026-12-01T00:00:00Z', updated_at: 'v1', ...more });

/** Answers Post for Me requests by "METHOD path" and records them. No test ever reaches the real service. */
function postForMe(answers: Record<string, Answer> = {}, ...permissions: Permission[]) {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url.includes('admin_session')) return permissions.length
      ? membership({ owner: false, permissions: expandPermissions(permissions) }) : membership();
    if (url.startsWith('https://files.example.test')) return new Response('data', { headers: { 'content-type': 'image/jpeg' } });
    expect(url.startsWith(root)).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer testonly');
    const { pathname, searchParams } = new URL(url);
    const call = { method: init.method!, path: pathname.replace('/v1', ''), query: searchParams, body: init.body && JSON.parse(String(init.body)) };
    calls.push(call);
    const found = answers[call.method + ' ' + call.path];
    const answer = typeof found === 'function' ? found(call) : found ?? (call.path === '/social-accounts' ? accounts : { data: [], meta: {} });
    if (answer instanceof Error) throw answer;
    return answer instanceof Response ? answer.clone() : Response.json(answer);
  }));
}
const send = (method: 'GET' | 'POST' | 'DELETE', path: string, payload?: object, settings = env) =>
  createApi(settings).inject({ method, url: '/api/admin/social' + path, headers, payload });
const content = (more: Partial<SocialContent> = {}): SocialContent => ({ ...newContent(), accounts: ['spc_ig'], caption: 'Hello', kind: 'photos',
  media: [{ src: signedMedia(env, photo), alt: 'Friends' }], ...more });
const save = (more = {}) => ({ key, intent: 'draft', at: null, content: content(), ...more });
const writes = () => calls.filter(c => c.method !== 'GET');
beforeEach(() => postForMe({ 'POST /social-posts': remote() }));
afterEach(() => vi.unstubAllGlobals());

describe('network rules', () => {
  const texts = (more: Partial<SocialContent>, ...networks: Parameters<typeof problems>[1]) => problems(content(more), networks).map(p => p.text);
  it('accepts a complete post', () => {
    expect(texts({ tiktok: { ...newContent().tiktok, audience: 'public' } }, 'instagram', 'facebook', 'linkedin', 'tiktok')).toEqual([]);
  });
  it('names what each network is missing', () => {
    expect(texts({ media: [], kind: 'none' }, 'instagram', 'facebook', 'linkedin')).toEqual(['Add a photo or video.']);
    expect(texts({}, 'tiktok')).toEqual(['Choose who can view the post.']);
    expect(texts({ caption: 'x'.repeat(2201) }, 'instagram', 'linkedin')).toEqual(['Shorten the description by 1 character.']);
    expect(texts({ caption: 'x'.repeat(3001), custom: { instagram: 'Short' } }, 'instagram', 'linkedin')).toEqual(['Shorten the description by 1 character.']);
    expect(texts({ caption: '#a '.repeat(31) }, 'instagram')).toEqual(['Use up to 30 hashtags.']);
    expect(texts({ media: Array(11).fill(content().media[0]) }, 'instagram', 'linkedin')).toEqual(['Use up to 10 photos.']);
    expect(texts({ tiktok: { ...newContent().tiktok, audience: 'private', paid: true } }, 'tiktok')).toHaveLength(1);
  });
  it('allows longer TikTok text with photos than with a video', () => {
    const tiktok = { ...newContent().tiktok, audience: 'public' as const };
    expect(texts({ caption: 'x'.repeat(4000), tiktok }, 'tiktok')).toEqual([]);
    expect(texts({ caption: 'x'.repeat(2201), kind: 'video', tiktok }, 'tiktok')).toHaveLength(1);
  });
  it('counts X and YouTube text the way they do', () => {
    expect(captionLength('x', 'Coffee — “hi” 👩‍👩‍👧 🇺🇸 你')).toBe(22);
    expect(captionLength('x', 'See https://thirdspaece.com/events/a-very-long-event-address-0123456789.')).toBe(28);
    expect(captionLength('x', 'thirdspaece.com, hello@thirdspaece.com')).toBe(46);
    expect(captionLength('youtube', 'æ’a')).toBe(6);
    expect(captionLength('instagram', 'æ’a')).toBe(3);
    expect(texts({ caption: 'x'.repeat(281) }, 'x')).toEqual(['Shorten the description by 1 character.']);
    expect(texts({ caption: 'æ'.repeat(2501), kind: 'video', youtube: { ...newContent().youtube, title: 'Hi' } }, 'youtube')).toEqual(['Shorten the description by 2 characters.']);
  });
  it('lets X go without media, up to four photos', () => {
    expect(texts({ media: [], kind: 'none' }, 'x')).toEqual([]);
    expect(texts({ media: Array(5).fill(content().media[0]) }, 'x')).toEqual(['Use up to 4 photos.']);
  });
  it('wants a titled video for YouTube, and one that fits for a Short', () => {
    const youtube = { ...newContent().youtube, title: 'Coffee' };
    const check = (more: Partial<SocialContent>, shape?: VideoShape) => problems(content({ kind: 'video', youtube, ...more }), ['youtube'], shape).map(p => p.text);
    expect(check({})).toEqual([]);
    expect(check({ kind: 'photos' })).toEqual(['Add a video. YouTube doesn’t take photos.']);
    expect(check({ youtube: newContent().youtube })).toEqual(['Write a title.']);
    expect(check({ youtube: { ...youtube, title: '<'.repeat(101) } })).toEqual(['Shorten the title to 100 characters.', 'Remove < and > from the title and description.']);
    const [upright, square, wide, long] = [[1080, 1920, 180], [1080, 1080, 9], [1920, 1080, 20], [1080, 1920, 181]].map(([width, height, seconds]) => ({ width, height, seconds }));
    expect([upright, square, wide, long].map(isShort)).toEqual([true, true, false, false]);
    expect(check({}, upright)).toEqual([]);
    expect(check({}, wide)).toEqual(['Shorts are vertical or square. Choose Video or add a taller one.']);
    expect(check({}, long)).toEqual(['Shorts last up to 3 minutes. Choose Video or add a shorter one.']);
    expect(check({ youtube: { ...youtube, placement: 'timeline' } }, wide)).toEqual([]);
  });
  it('falls back to a format the media allows', () => {
    const reel = { placement: 'reels' as const, collaborators: [] };
    expect(placementFor(content({ instagram: reel }), 'instagram')).toBe('timeline');
    expect(placementFor(content({ kind: 'video' }), 'instagram')).toBe('reels');
  });
  it('derives one status from every network’s result', () => {
    const result = (id: string, success: boolean) => ({ account: id, success });
    expect(statusOf('processing', ['a'], [])).toBe('Publishing');
    expect(statusOf('processed', ['a', 'b'], [result('a', true), result('b', true)])).toBe('Posted');
    expect(statusOf('processed', ['a', 'b'], [result('a', true), result('b', false)])).toBe('Partly Posted');
    expect(statusOf('processed', ['a', 'b'], [result('a', true)])).toBe('Partly Posted');
    expect(statusOf('processed', ['a'], [])).toBe('Failed');
  });
  it('reads each network’s totals', () => {
    expect(metricsOf({ likeCount: 4, commentCount: 1, shareCount: 0, impressionCount: 90 })).toEqual({ likes: 4, comments: 1, shares: 0, views: 90 });
    expect(metricsOf({ like_count: 2, view_count: 7 })).toEqual({ likes: 2, comments: undefined, shares: undefined, views: 7 });
    // The wider count wins over views of three seconds or more.
    expect(metricsOf({ reactions_total: 5, media_views: 80, video_views: 9, saved: 2 })).toEqual({ likes: 5, saves: 2, views: 80 });
    expect(metricsOf({ impressionCount: 90, videoView: 9 })).toEqual({ views: 90 });
    expect(metricsOf({ public_metrics: { like_count: 5, reply_count: 2, retweet_count: 3, quote_count: 1, bookmark_count: 4, impression_count: 70 }, organic_metrics: { like_count: 1 } }))
      .toEqual({ likes: 5, comments: 2, shares: 4, saves: 4, views: 70 });
    expect(metricsOf({ views: 40, likes: 3, comments: 0, dislikes: 1, shares: 2 })).toEqual({ likes: 3, comments: 0, shares: 2, views: 40 });
  });
});

describe('analytics', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const people = (['instagram', 'facebook', 'linkedin'] as const).map((network): SocialAccount =>
    ({ id: network, network, name: 'x', photo: null, connected: true }));
  const item = (id: string, network: 'instagram' | 'facebook' | 'linkedin', at: string, metrics: FeedItem['metrics'], post: string | null = null): FeedItem =>
    ({ id, account: network, network, post, url: '', caption: id, at, thumbnail: null, metrics });
  const feed = (items: FeedItem[], more = {}) => ({ items, failed: [], short: [], ...more });
  const sample = [
    item('a', 'instagram', '2026-12-26T10:00:00Z', { likes: 8, comments: 1, saves: 1, views: 100 }, 'sp_1'),
    item('b', 'facebook', '2026-12-26T10:00:05Z', { likes: 4, shares: 1, views: 50 }, 'sp_1'),
    // Likes without views count as engagement, but not toward the rate.
    item('c', 'instagram', '2026-12-10T12:00:00Z', { likes: 30 }),
    item('d', 'instagram', '2026-11-20T12:00:00Z', { likes: 10, views: 100 }),
    item('e', 'instagram', '2026-09-01T12:00:00Z', { likes: 999, views: 999 }),
  ];
  it('adds up a period and the one before', () => {
    const found = analyze(feed(sample), people, 30, undefined, now);
    expect(found.totals).toEqual({ posts: 2, views: 150, engagement: 45, rate: .1 });
    expect(found.previous).toEqual({ posts: 1, views: 100, engagement: 10, rate: .1 });
    expect(found.top.map(post => [post.id, post.networks, post.best.id])).toEqual([['sp_1', ['instagram', 'facebook'], 'a'], ['instagram c', ['instagram'], 'c']]);
    expect(found.networks.map(row => [row.network, row.totals.posts, row.totals.views])).toEqual([['instagram', 2, 100], ['facebook', 1, 50], ['linkedin', 0, undefined]]);
    // Saturday’s post went to two networks but counts once, and Thursday’s has no views to average.
    expect(found.weekdays.map(day => day.name)).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
    expect(found.weekdays.filter(day => day.posts)).toEqual([{ name: 'Saturday', posts: 1, views: 150 }]);
    expect(analyze(feed([...sample, item('f', 'instagram', '2026-12-19T12:00:00Z', { views: 51 })]), people, 30, undefined, now).weekdays[6]).toEqual({ name: 'Saturday', posts: 2, views: 101 });
    const facebook = analyze(feed(sample), people, 30, 'facebook', now);
    expect(facebook.totals).toMatchObject({ posts: 1, views: 50, engagement: 5 });
    expect(facebook.networks).toHaveLength(1);
  });
  it('covers every day once, by New York dates', () => {
    for (const [days, count] of [[7, 7], [30, 30], [90, 13]] as const) {
      const { buckets } = analyze(feed(sample), people, days, undefined, now);
      expect(buckets).toHaveLength(count);
      expect(buckets.at(-1)!.to - buckets[0].from + 1).toBe(days);
      expect(buckets.slice(1).every((bucket, i) => bucket.from === buckets[i].to + 1)).toBe(true);
    }
    expect(bucketText({ from: dayNumber('2026-12-20T03:00:00Z'), to: dayNumber('2026-12-26T12:00:00Z') })).toBe('Dec 19 to Dec 26');
  });
  it('says what is missing instead of comparing with part of a period', () => {
    const away = people.map(a => ({ ...a, connected: a.network !== 'linkedin' }));
    const found = analyze(feed(sample.slice(0, 3), { failed: ['facebook'], short: ['instagram'] }), away, 30, undefined, now);
    expect(found.missing.map(a => a.id)).toEqual(['facebook', 'linkedin']);
    expect(found.previous).toBeUndefined();
    expect(found.cut).toEqual([{ account: away[0], from: dayNumber('2026-12-10T12:00:00Z') }]);
    expect(analyze(feed(sample.slice(0, 4), { short: ['instagram'] }), people, 7, undefined, now)).toMatchObject({ cut: [], previous: { posts: 0 } });
  });
  it('writes changes and picks round axis numbers', () => {
    expect([changeText(112, 100), changeText(50, 100), changeText(5, 5), changeText(5, 0), changeText(5, undefined)]).toEqual(['+12%', '−50%', '0%', '', '']);
    expect([changeText(.052, .04, true), changeText(.04, .05, true)]).toEqual(['+1.2 points', '−1 point']);
    expect([0, 1, 3, 11, 100, 999, 2300].map(axisTop)).toEqual([1, 1, 4, 20, 100, 1000, 3000]);
  });
});

it('orders posts and counts the ones from the last 30 days', () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const row = (id: string, status: SocialPost['status'], at: string | null): SocialPost => ({ id, version: '1', key: '', retried: false, status, at, content: content(), results: [] });
  const item = (post: string | null, at: string): FeedItem => ({ id: at, account: 'spc_ig', network: 'instagram', post, url: '', caption: '', at, thumbnail: null, metrics: {} });
  const people: SocialAccount[] = [{ id: 'spc_ig', network: 'instagram', name: 'x', photo: null, connected: true }];
  const rows = socialRows([row('old', 'Posted', '2026-11-01T00:00:00Z'), row('draft', 'Draft', null), row('later', 'Scheduled', '2027-02-01T00:00:00Z'),
    row('sooner', 'Scheduled', '2027-01-01T00:00:00Z'), row('mixed', 'Partly Posted', '2026-12-20T00:00:00Z'), row('failed', 'Failed', '2026-12-25T00:00:00Z')],
  [item(null, '2026-12-22T00:00:00Z'), item('mixed', '2026-12-20T00:05:00Z')], people);
  expect(rows.map(r => r.post?.id ?? 'outside')).toEqual(['sooner', 'later', 'draft', 'failed', 'outside', 'mixed', 'old']);
  expect(rows[5]).toMatchObject({ at: '2026-12-20T00:05:00Z', networks: ['instagram'], found: [{ post: 'mixed' }] });
  // A failed post went nowhere, so it isn’t counted.
  expect(recentPosts(rows, now)).toBe(2);
});

it('has its own pages and tab', () => {
  expect(tabFor('/admin/social')).toBe('social');
  expect(tabFor('/admin/social/sp_1/edit')).toBe('social');
  expect(tabFor('/admin/social/analytics')).toBe('social');
  expect(isEditor('/admin/social/new')).toBe(true);
  expect(adminRoute('/admin/social/sp_1/preview')).toEqual({ base: '/admin/social', preview: 'sp_1' });
  expect(adminRoute('/admin/social/sp_1/edit/preview')).toEqual({ base: '/admin/social/sp_1/edit', preview: 'editor' });
  expect(adminRoute('/admin/social/new/hosts/new')).toBeUndefined();
  expect(redirectAdmin(new URL('https://x.test/admin/social'), false)).toBe('/admin/login?next=%2Fadmin%2Fsocial');
});

describe('reading', () => {
  it('lists supported accounts without their tokens', async () => {
    const response = await send('GET', '/accounts');
    expect(response.json().map((a: { network: string }) => a.network)).toEqual(['instagram', 'linkedin', 'tiktok', 'youtube', 'x']);
    expect(response.body).not.toContain('secret');
  });
  it('combines posts with their results, never exposing tokens', async () => {
    postForMe({
      'GET /social-posts': ({ query }: Call) => query.getAll('status').includes('processed')
        ? { data: [remote({ id: 'sp_2', status: 'processed', external_id: `ts.${key}.-.photos`, social_accounts: [account('spc_ig', 'instagram'), account('spc_tt', 'tiktok')] })], meta: { total: 150 } }
        : { data: [remote(), remote({ id: 'sp_3', external_id: `ts.${key}~r.-.photos` })], meta: {} },
      'GET /social-post-results': { data: [{ post_id: 'sp_2', social_account_id: 'spc_ig', success: true, error: null, platform_data: { url: 'https://instagram.com/p/1' } },
        { post_id: 'sp_2', social_account_id: 'spc_tt', success: false, error: { message: 'Too long' }, platform_data: null }] },
    });
    const response = await send('GET', '/posts');
    expect(response.body).not.toContain('secret');
    const { posts, next } = response.json();
    expect(next).toBe(1);
    expect(posts.map((p: { status: string }) => p.status)).toEqual(['Draft', 'Draft', 'Partly Posted']);
    expect(posts[2]).toMatchObject({ retried: true, results: [{ success: true, url: 'https://instagram.com/p/1' }, { success: false, error: 'Too long' }] });
  });
  it('keeps working when one account’s feed fails', async () => {
    postForMe({
      'GET /social-account-feeds/spc_ig': { data: [{ platform: 'instagram', platform_post_id: '9', platform_url: 'https://instagram.com/p/9', caption: 'Hi', media: [[{ url: photo }]], metrics: { likes: 3 } }], meta: {} },
      'GET /social-account-feeds/spc_li': new Response('{}', { status: 401 }),
    });
    const feed = (await send('GET', '/feed')).json();
    expect(feed.failed).toEqual(['spc_li']);
    expect(feed.items[0]).toMatchObject({ post: null, metrics: { likes: 3 }, thumbnail: signedMedia(env, photo) });
  });
  it('reads back as far as asked, and says when it stopped early', async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
    const page = (id: string, days: number, cursor?: string) => ({ data: [{ platform: 'instagram', platform_post_id: id, platform_url: '', caption: '', media: [], posted_at: ago(days) }],
      meta: { cursor: cursor ?? '', next: cursor ? 'https://api.postforme.dev/next' : null, has_more: !!cursor } });
    let endless = 0;
    postForMe({
      'GET /social-account-feeds/spc_ig': ({ query }: Call) => ({ '': page('1', 5, 'two'), two: page('2', 40, 'three'), three: page('3', 70, 'four') })[query.get('cursor') ?? ''],
      'GET /social-account-feeds/spc_li': () => page('l' + ++endless, 1, 'c' + endless),
    });
    const api = createApi(env);
    const get = async (path: string) => (await api.inject({ method: 'GET', url: '/api/admin/social' + path, headers })).json();
    const feed = await get('/feed?days=60');
    expect(feed.items.filter((i: FeedItem) => i.account === 'spc_ig').map((i: FeedItem) => i.id)).toEqual(['1', '2', '3']);
    expect(feed).toMatchObject({ failed: [], short: ['spc_li'] });
    expect(endless).toBe(6);
    // Pages already read are reused, and the posts list only needs the first.
    const before = calls.length;
    expect((await get('/feed')).items).toHaveLength(2);
    expect(calls).toHaveLength(before);
    expect((await send('GET', '/feed?days=999')).statusCode).toBe(400);
    postForMe({}, 'events.read');
    expect((await send('GET', '/feed?days=60')).statusCode).toBe(403);
  });
  it('opens only files it signed', async () => {
    const signed = signedMedia(env, photo).replace('/api/admin/social', '');
    const good = await send('GET', signed);
    expect(good.statusCode).toBe(200);
    expect(good.headers['content-type']).toContain('image/jpeg');
    expect((await send('GET', signed.replace('one.jpg', 'two.jpg'))).statusCode).toBe(400);
    expect((await send('GET', '/media?url=http%3A%2F%2F127.0.0.1&key=')).statusCode).toBe(400);
  });
});

describe('saving', () => {
  it('always sends every field, so a draft can never publish by accident', async () => {
    expect((await send('POST', '/posts', save())).json()).toMatchObject({ id: 'sp_1', status: 'Draft', version: 'v1' });
    expect(writes()[0]).toMatchObject({ method: 'POST', path: '/social-posts', body: { caption: 'Hello', isDraft: true, scheduled_at: null,
      external_id: `ts.${key}.-.photos`, social_accounts: ['spc_ig'], media: [{ url: photo, alt_text: 'Friends' }],
      platform_configurations: { instagram: { placement: 'timeline' } } } });
  });
  it('sends TikTok’s choices, turning interactions off explicitly', async () => {
    const tiktok = { ...newContent().tiktok, audience: 'friends' as const, comment: true, title: 'Coffee' };
    await send('POST', '/posts', save({ intent: 'publish', content: content({ accounts: ['spc_tt'], custom: { tiktok: 'For TikTok' }, tiktok }) }));
    expect(writes()[0].body).toMatchObject({ isDraft: false, scheduled_at: null, platform_configurations: { tiktok: { caption: 'For TikTok', title: 'Coffee',
      privacy_status: 'friends', allow_comment: true, allow_duet: null, allow_stitch: null, auto_add_music: false } } });
  });
  it('sends YouTube’s and X’s choices, and reads them back', async () => {
    postForMe({ 'POST /social-posts': ({ body }: Call) => remote({ external_id: body.external_id, platform_configurations: body.platform_configurations,
      social_accounts: [account('spc_yt', 'youtube'), account('spc_x', 'x')] }) });
    for (const placement of ['shorts', 'timeline'] as const) {
      const youtube = { placement, title: 'Coffee Night', audience: 'unlisted' as const, kids: false, paid: true, ai: false };
      const x = { replies: 'following' as const, paid: false, ai: true };
      const response = await send('POST', '/posts', save({ intent: 'publish', content: content({ accounts: ['spc_yt', 'spc_x'], kind: 'video', custom: { x: 'For X' }, youtube, x }) }));
      expect(writes().at(-1)!.body.platform_configurations).toEqual({
        youtube: { title: 'Coffee Night', privacy_status: 'unlisted', made_for_kids: false, has_paid_product_placement: true, contains_synthetic_media: false, tags: placement === 'shorts' ? ['Shorts'] : [] },
        x: { caption: 'For X', reply_settings: 'following', paid_partnership: false, made_with_ai: true } });
      expect(response.json().content).toMatchObject({ kind: 'video', custom: { x: 'For X' }, youtube, x });
    }
    expect((await send('POST', '/posts', save({ intent: 'publish', content: content({ accounts: ['spc_yt'] }) }))).json().message).toBe('YouTube: Add a video. YouTube doesn’t take photos.');
  });
  it('refuses incomplete posts, past times and files it didn’t provide', async () => {
    const attempts = [
      save({ intent: 'publish', content: content({ media: [], kind: 'none' }) }),
      save({ intent: 'publish', content: content({ accounts: ['spc_tt'] }) }),
      save({ intent: 'schedule', at: new Date().toISOString() }),
      save({ intent: 'schedule' }),
      save({ content: content({ media: [{ src: 'https://elsewhere.test/a.jpg', alt: '' }] }) }),
      save({ content: content({ accounts: [] }) }),
    ];
    for (const attempt of attempts) expect((await send('POST', '/posts', attempt)).statusCode).toBe(400);
    expect(writes()).toEqual([]);
  });
  it('refuses disconnected accounts, except in drafts', async () => {
    postForMe({ 'GET /social-accounts': { data: [account('spc_ig', 'instagram', { status: 'disconnected' })], meta: {} }, 'POST /social-posts': remote() });
    expect((await send('POST', '/posts', save({ intent: 'publish' }))).statusCode).toBe(409);
    expect((await send('POST', '/posts', save())).statusCode).toBe(200);
  });
  it('updates a scheduled post without losing its time', async () => {
    const at = later();
    const row = remote({ status: 'scheduled', scheduled_at: at, external_id: `ts.${key}.event1.photos` });
    postForMe({ 'GET /social-posts/sp_1': row, 'PUT /social-posts/sp_1': row });
    expect((await send('POST', '/posts', save({ id: 'sp_1', version: 'v1', intent: 'schedule', at }))).json().status).toBe('Scheduled');
    expect(writes()[0].body).toMatchObject({ isDraft: false, scheduled_at: at, external_id: `ts.${key}.event1.photos` });
  });
  it('never touches a post that changed, is going out or is about to', async () => {
    const soon = new Date(Date.now() + 60000).toISOString();
    for (const row of [remote({ updated_at: 'v2' }), remote({ status: 'processing' }), remote({ status: 'processed' }), remote({ status: 'scheduled', scheduled_at: soon })]) {
      postForMe({ 'GET /social-posts/sp_1': row });
      expect((await send('POST', '/posts', save({ id: 'sp_1', version: 'v1' }))).statusCode).toBe(409);
      expect((await send('DELETE', '/posts/sp_1?version=v1')).statusCode).toBe(409);
      expect(writes()).toEqual([]);
    }
  });
  it('finds a post whose answer was lost instead of sending it twice', async () => {
    let created = false;
    postForMe({ 'POST /social-posts': () => { created = true; return new Error('timeout'); },
      'GET /social-posts': () => ({ data: created ? [remote({ status: 'processing' })] : [], meta: {} }) });
    expect((await send('POST', '/posts', save({ intent: 'publish' }))).json()).toMatchObject({ id: 'sp_1', status: 'Publishing' });
    expect(writes()).toHaveLength(1);
    expect((await send('POST', '/posts', save({ intent: 'publish' }))).statusCode).toBe(409);
    expect(writes()).toHaveLength(1);
  });
  it('reports a lost answer when nothing was saved', async () => {
    postForMe({ 'POST /social-posts': new Error('timeout') });
    const response = await send('POST', '/posts', save({ intent: 'publish' }));
    expect(response.statusCode).toBe(503);
    expect(response.json().message).toContain('Check the Social Media page');
  });
  it('lets a failed post be tried again only once', async () => {
    const failed = remote({ status: 'processed', external_id: `ts.${key}.event1.photos` });
    let again = false;
    postForMe({ 'POST /social-posts': remote(), 'GET /social-posts': ({ query }: Call) => {
      const retry = query.getAll('external_id')[0].includes('~r');
      return { data: retry ? again ? [remote()] : [] : [failed], meta: {} };
    } });
    const attempt = save({ key: '22222222-2222-4222-8222-222222222222', event: 'event1', retry: key });
    expect((await send('POST', '/posts', attempt)).statusCode).toBe(200);
    expect(writes()[0].body.external_id).toBe(`ts.${key}~r.event1.photos`);
    again = true;
    expect((await send('POST', '/posts', attempt)).statusCode).toBe(409);
    expect(writes()).toHaveLength(1);
  });
  it('explains how to finish setting up uploads', async () => {
    postForMe({ 'POST /media/create-upload-url': { upload_url: 'https://files.example.test/put?x=1', media_url: photo } });
    expect((await send('POST', '/uploads', { type: 'image/jpeg' })).json()).toEqual({ upload: 'https://files.example.test/put?x=1', src: signedMedia(env, photo) });
    const response = await send('POST', '/uploads', { type: 'image/jpeg' }, { ...env, POST_FOR_ME_UPLOAD_ORIGIN: undefined });
    expect(response.json().message).toContain('Set POST_FOR_ME_UPLOAD_ORIGIN to https://files.example.test');
    expect((await send('POST', '/uploads', { type: 'text/html' })).statusCode).toBe(400);
  });
});

describe('permissions and failures', () => {
  it('separates writing, publishing and deleting', async () => {
    const scheduled = remote({ status: 'scheduled', scheduled_at: later() });
    const answers = { 'POST /social-posts': remote(), 'GET /social-posts/sp_1': scheduled, 'PUT /social-posts/sp_1': remote(), 'DELETE /social-posts/sp_1': { success: true } };
    const code = async (permissions: Permission[], ...args: Parameters<typeof send>) => { postForMe(answers, ...permissions); return (await send(...args)).statusCode; };
    expect(await code(['events.read'], 'GET', '/posts')).toBe(403);
    expect(await code(['social.read'], 'POST', '/posts', save())).toBe(403);
    expect(await code(['social.create'], 'POST', '/posts', save())).toBe(200);
    expect(await code(['social.create'], 'POST', '/posts', save({ intent: 'publish' }))).toBe(403);
    expect(await code(['social.create', 'social.publish'], 'POST', '/posts', save({ intent: 'publish' }))).toBe(200);
    expect(await code(['social.update'], 'POST', '/posts', save({ id: 'sp_1', version: 'v1' }))).toBe(403);
    expect(await code(['social.update', 'social.publish'], 'POST', '/posts', save({ id: 'sp_1', version: 'v1' }))).toBe(200);
    expect(await code(['social.delete'], 'DELETE', '/posts/sp_1?version=v1')).toBe(403);
    expect(await code(['social.delete', 'social.publish'], 'DELETE', '/posts/sp_1?version=v1')).toBe(200);
    expect(await code(['social.update', 'social.publish'], 'POST', '/accounts/connect', { network: 'tiktok' })).toBe(403);
  });
  it('asks for statistics access when connecting an account', async () => {
    postForMe({ 'POST /social-accounts/auth-url': { url: 'https://linkedin.com/oauth' } });
    expect((await send('POST', '/accounts/connect', { network: 'linkedin' })).json()).toEqual({ url: 'https://linkedin.com/oauth' });
    expect(writes()[0].body).toEqual({ platform: 'linkedin', permissions: ['posts', 'feeds'], platform_data: { linkedin: { connection_type: 'organization' } } });
  });
  it('explains failures without signing anyone out', async () => {
    postForMe({ 'GET /social-accounts': new Response('{}', { status: 401 }) });
    expect((await send('GET', '/accounts')).statusCode).toBe(503);
    expect((await send('GET', '/accounts', undefined, { ...env, POST_FOR_ME_API_KEY: undefined })).json().message).toContain('isn’t connected');
    postForMe({ 'POST /social-posts': new Response(JSON.stringify({ message: 'Invalid Request', errors: ['caption is required'] }), { status: 400 }) });
    expect((await send('POST', '/posts', save())).json().message).toBe('Post for Me didn’t accept this. caption is required');
  });
});
