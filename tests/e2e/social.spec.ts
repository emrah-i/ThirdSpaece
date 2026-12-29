import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { newEvent } from '../../src/admin/editor';
import { newContent, type SocialAccount, type SocialContent, type SocialPost, type SocialSave } from '../../src/shared/social';

const image = readFileSync('public/images/cafe-friends-560.webp');
const media = (n = 1) => Array.from({ length: n }, (_, i) => ({ src: '/api/admin/social/media?url=' + i, alt: 'Friends at a café' }));
const account = (network: SocialAccount['network'], connected = true): SocialAccount => ({ id: 'spc_' + network, network, name: 'thirdspaece', photo: null, connected });
const post = (id: string, status: SocialPost['status'], caption: string, more: Partial<SocialPost> = {}, content: Partial<SocialContent> = {}): SocialPost => ({
  id, version: 'v1', key: '11111111-1111-4111-8111-111111111111', retried: false, status, at: null, results: [],
  content: { ...newContent(), accounts: ['spc_instagram'], caption, kind: 'photos', media: media(), ...content }, ...more });
const event = { ...newEvent(), id: 'event-1', slug: '0123456789abcdef', title: 'Coffee and Conversation', summary: 'Meet someone new.', published: true,
  start: '2099-05-01T22:00:00.000Z', end: '2099-05-02T00:00:00.000Z' };

/** Stands in for the social API, so no test ever reaches Post for Me. */
async function mock(page: Page, permissions?: string[]) {
  const posts = [
    post('sp_draft', 'Draft', 'Open mic night'),
    post('sp_later', 'Scheduled', 'Game night', { at: '2099-03-01T17:00:00.000Z' }),
    post('sp_sooner', 'Scheduled', 'Book club', { at: '2099-02-01T17:00:00.000Z' }),
    post('sp_mixed', 'Partly Posted', 'Sunset social', { at: '2026-12-01T17:00:00.000Z', results: [
      { account: 'spc_instagram', success: true, error: '', url: 'https://www.instagram.com/p/1' },
      { account: 'spc_tiktok', success: false, error: 'The video is too long.', url: '' }] }, { accounts: ['spc_instagram', 'spc_tiktok'] }),
  ];
  const sent: SocialSave[] = [];
  await page.route('**/api/admin/workspace', async route => {
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ response, json: { ...json, events: [...json.events, event],
      session: permissions ? { ...json.session, owner: false, permissions } : json.session } });
  });
  await page.route(/\/api\/admin\/social/, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/admin/social', '');
    if (path === '/accounts') return route.fulfill({ json: [account('instagram'), account('facebook'), account('linkedin'), account('tiktok'), account('youtube'), account('x')] });
    if (path === '/accounts/connect') return route.fulfill({ json: { url: 'https://example.test/sign-in' } });
    if (path === '/feed') return route.fulfill({ json: { failed: [], short: [], items: [
      { id: '1', account: 'spc_instagram', network: 'instagram', post: 'sp_mixed', url: '', caption: '', at: '2026-12-01T17:00:00Z', thumbnail: null, metrics: { likes: 1200, comments: 4 } },
      { id: '2', account: 'spc_tiktok', network: 'tiktok', post: null, url: 'https://www.tiktok.com/@x/video/2', caption: 'Made in the app', at: '2026-11-01T17:00:00Z', thumbnail: null, metrics: { views: 9 } }] } });
    if (path === '/media') return route.fulfill({ body: image, contentType: 'image/webp' });
    if (path === '/uploads') return route.fulfill({ json: { upload: '/api/admin/social/stored', src: media()[0].src } });
    if (path === '/stored') return route.fulfill({ body: '' });
    if (path === '/posts' && request.method() === 'GET') return route.fulfill({ json: { posts, next: null } });
    if (path === '/posts') {
      const save = request.postDataJSON() as SocialSave;
      sent.push(save);
      const row = post(save.id ?? 'sp_new', save.intent === 'draft' ? 'Draft' : save.intent === 'schedule' ? 'Scheduled' : 'Publishing', '',
        { at: save.at, version: 'v' + (sent.length + 1), content: save.content });
      const index = posts.findIndex(p => p.id === row.id);
      if (index < 0) posts.push(row); else posts[index] = row;
      return route.fulfill({ json: row });
    }
    const index = posts.findIndex(p => p.id === path.split('/')[2]);
    if (request.method() === 'DELETE') { posts.splice(index, 1); return route.fulfill({ json: { ok: true } }); }
    return index < 0 ? route.fulfill({ status: 404, json: { message: 'This is no longer in Post for Me.' } }) : route.fulfill({ json: posts[index] });
  });
  return sent;
}
async function open(page: Page, path = '/admin/social', permissions?: string[], connected = true) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const sent = connected ? await mock(page, permissions) : [];
  await page.goto(path);
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.getByLabel('Verification code').fill('012345');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.locator('.admin main h1')).toBeVisible();
  return { sent, errors };
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const line = (page: Page, text: string) => page.locator('.admin-line').filter({ hasText: text });
const modal = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const preview = (page: Page) => page.getByRole('dialog', { name: 'Post preview' });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const addPhotos = (page: Page, count = 1) => page.locator('.upload input').setInputFiles(
  Array.from({ length: count }, (_, i) => ({ name: `photo${i}.webp`, mimeType: 'image/webp', buffer: image })));

test('lists every post in order with its results, totals and filters', async ({ page }) => {
  const { errors } = await open(page);
  await expect(line(page, 'Made in the app')).toContainText('(outside the portal)');
  // The portal can’t edit or preview these, so their one button opens the original.
  const original = line(page, 'Made in the app').getByRole('link', { name: /^View Post Made in the app.* on / });
  await expect(original).toHaveAttribute('target', '_blank');
  expect(await original.getAttribute('href')).toBe(await line(page, 'Made in the app').locator('.social-name').getAttribute('href'));
  await expect(page.locator('.social-name')).toHaveText(['Book club', 'Game night', 'Open mic night', 'Sunset social', 'Made in the app']);
  await expect(line(page, 'Book club')).toContainText('Scheduled for Feb 1, 2099 @ 12:00 PM');
  await expect(line(page, 'Sunset social')).toContainText('Likes: 1,200, Comments: 4');
  await expect(line(page, 'Sunset social')).toContainText('TikTok: The video is too long.');
  await expect(line(page, 'Sunset social').getByRole('link', { name: 'Edit Sunset social' })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
  await page.getByLabel('Post status').selectOption('Scheduled');
  await expect(page.locator('.social-name')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.social-name')).toHaveCount(2);
  await page.getByLabel('Post status').selectOption('');
  await page.getByLabel('Network').selectOption('tiktok');
  await expect(page.locator('.social-name')).toHaveText(['Sunset social', 'Made in the app']);
  await page.getByLabel('Search').fill('sunset');
  await expect(page.locator('.social-name')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('writes, customizes, previews and schedules a post, then edits and cancels it', async ({ page }) => {
  const { sent, errors } = await open(page);
  await page.getByRole('link', { name: 'New Post' }).click();
  await expect(page.getByRole('heading', { name: 'New Post' })).toBeVisible();
  await button(page, 'Schedule').click();
  await expect(page.getByRole('alert')).toHaveText('Choose at least one network.');
  for (const name of ['Instagram', 'Facebook', 'LinkedIn', 'TikTok']) await page.getByRole('checkbox', { name: new RegExp('^' + name) }).check();
  const shared = 'Join us for coffee! #community https://thirdspaece.com';
  await page.getByLabel('Shared Description').fill(shared);
  const instagram = page.getByRole('region', { name: 'Instagram options' });
  await expect(instagram).toContainText('Add a photo or video.');
  await addPhotos(page, 2);
  await expect(page.getByRole('group', { name: 'Photo 2' })).toBeVisible();
  await expect(instagram).not.toContainText('Add a photo or video.');
  await page.getByRole('group', { name: 'Photo 1' }).getByLabel('Alternative Text').fill('Friends sharing coffee');
  await instagram.getByRole('button', { name: 'Customize Description' }).click();
  await instagram.getByLabel('Instagram Description').fill('Coffee time, link in bio');
  await expect(instagram).toContainText('24 of 2,200 characters');
  const tiktok = page.getByRole('region', { name: 'TikTok options' });
  await button(page, 'Schedule').click();
  await expect(page.getByRole('alert')).toHaveText('TikTok: Choose who can view the post.');
  await tiktok.getByLabel('Who Can View This Post').selectOption('public');
  await tiktok.getByLabel('Title (Optional)').fill('Coffee Night');
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'Preview' }).click();
  await expect(preview(page).locator('.sp-instagram')).toContainText('Coffee time, link in bio');
  await expect(preview(page).locator('.sp-instagram img').first()).toHaveAttribute('alt', 'Friends sharing coffee');
  await preview(page).getByRole('button', { name: 'Next photo' }).click();
  // Hidden at the last photo.
  await expect(preview(page).getByRole('button', { name: 'Next photo' })).toHaveCount(0);
  await button(page, 'Facebook').click();
  await expect(preview(page).locator('.sp-facebook .sp-grid')).toHaveAttribute('data-count', '2');
  await button(page, 'LinkedIn').click();
  await expect(preview(page).locator('.sp-linkedin')).toContainText(shared);
  await button(page, 'TikTok').click();
  await expect(preview(page).locator('.sp-tiktok .sp-title')).toHaveText('Coffee Night');
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByLabel('Shared Description')).toHaveValue(shared);
  expect(sent).toEqual([]);

  await button(page, 'Schedule').click();
  const dialog = modal(page, 'Schedule Post');
  await dialog.getByLabel(/^Date and Time/).fill('2020-01-01T12:00');
  await button(page, 'Confirm Schedule').click();
  await expect(dialog.getByRole('alert')).toContainText('at least five minutes');
  await dialog.getByLabel(/^Date and Time/).fill('2099-01-15T18:30');
  await expect(dialog).toContainText('Instagram, Facebook, LinkedIn and TikTok');
  await expect(dialog).toContainText('2 photos');
  await expect(dialog).toContainText('Goes out on Jan 15, 2099 @ 6:30 PM (America/New_York)');
  await button(page, 'Confirm Schedule').click();
  await expect(page.getByRole('status').filter({ hasText: 'Scheduled for Jan 15, 2099' })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ intent: 'schedule', at: '2099-01-15T23:30:00Z', content: { kind: 'photos', custom: { instagram: 'Coffee time, link in bio' },
    tiktok: { audience: 'public', title: 'Coffee Night', comment: false } } });

  await expect(page.locator('.social-name').first()).toContainText('Join us for coffee!');
  await line(page, 'Join us for coffee!').getByRole('link', { name: /^Edit/ }).click();
  await expect(page.getByText('Only saved changes will go out.')).toBeVisible();
  await page.getByLabel('Shared Description').fill('Join us for tea!');
  await button(page, 'Save Changes').click();
  await expect(page.getByText('Changes saved. The scheduled time is the same.')).toBeVisible();
  expect(sent[1]).toMatchObject({ id: 'sp_new', version: 'v2', intent: 'schedule', at: '2099-01-15T23:30:00Z' });
  await button(page, 'Cancel Schedule').click();
  await modal(page, 'Cancel Schedule').getByRole('button', { name: 'Cancel Schedule', exact: true }).click();
  await expect(line(page, 'Join us for tea!').locator('.admin-status')).toHaveText('Draft');
  expect(sent[2]).toMatchObject({ intent: 'draft', at: null });
  expect(errors).toEqual([]);
});

test('writes a YouTube Short and an X post, and checks the video’s shape', async ({ page }) => {
  const { sent, errors } = await open(page, '/admin/social/new');
  for (const name of ['YouTube', 'X']) await page.getByRole('checkbox', { name: new RegExp('^' + name + ' ') }).check();
  await page.getByLabel('Shared Description').fill('Join us 👋 https://thirdspaece.com/events/coffee-and-conversation');
  const youtube = page.getByRole('region', { name: 'YouTube options' });
  const x = page.getByRole('region', { name: 'X options' });
  await expect(x).toContainText('34 of 280 characters');
  await expect(youtube).toContainText('Add a video. YouTube doesn’t take photos.');
  await expect(button(page, 'Short')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.upload input').setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video') });
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toBeVisible();
  // No browser here can play every format, so the thumbnail reports the size it would have read.
  const measure = (width: number, height: number, seconds: number) => page.locator('video.admin-thumb').evaluate((video, [videoWidth, videoHeight, duration]) => {
    for (const [name, value] of Object.entries({ videoWidth, videoHeight, duration })) Object.defineProperty(video, name, { value, configurable: true });
    video.dispatchEvent(new Event('loadedmetadata'));
  }, [width, height, seconds]);
  await measure(1920, 1080, 30);
  await expect(youtube).toContainText('Shorts are vertical or square.');
  await youtube.getByLabel('Title').fill('Coffee Night');
  await button(page, 'Publish').click();
  await expect(page.getByRole('alert')).toHaveText('YouTube: Shorts are vertical or square. Choose Video or add a taller one.');
  await youtube.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(youtube.locator('.admin-missing')).toHaveCount(0);
  await measure(1080, 1920, 30);
  await expect(youtube).toContainText('YouTube will show this as a Short');
  await page.getByRole('link', { name: 'Preview' }).click();
  await expect(preview(page).locator('.sp-youtube .sp-title')).toHaveText('Coffee Night');
  await page.keyboard.press('Escape');
  await button(page, 'Short').click();
  await youtube.getByLabel('Who Can Watch').selectOption('unlisted');
  await x.getByLabel('Who Can Reply').selectOption('verified');
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'Preview' }).click();
  await expect(preview(page).locator('.sp-short .sp-title')).toHaveText('Coffee Night');
  await button(page, 'X').click();
  await expect(preview(page).locator('.sp-x')).toContainText('Verified Accounts can reply');
  expect(await preview(page).evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await button(page, 'Save Draft').click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  expect(sent[0]).toMatchObject({ intent: 'draft', content: { kind: 'video', accounts: ['spc_youtube', 'spc_x'],
    youtube: { placement: 'shorts', title: 'Coffee Night', audience: 'unlisted', kids: false }, x: { replies: 'verified' } } });
  await page.reload();
  await expect(youtube.getByLabel('Title')).toHaveValue('Coffee Night');
  await expect(youtube.getByLabel('Who Can Watch')).toHaveValue('unlisted');
  expect(errors).toEqual([]);
});

test('saves drafts, guards unsaved changes and asks before publishing or deleting', async ({ page }) => {
  const { sent } = await open(page, '/admin/social/new');
  await page.getByRole('checkbox', { name: /^LinkedIn/ }).check();
  await page.getByLabel('Shared Description').fill('Volunteers wanted');
  await button(page, 'Cancel').click();
  await button(page, 'Keep Editing').click();
  await button(page, 'Save Draft').click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/social\/sp_new\/edit$/);
  await page.reload();
  await expect(page.getByLabel('Shared Description')).toHaveValue('Volunteers wanted');
  await button(page, 'Publish').click();
  await expect(modal(page, 'Publish Post')).toContainText('Publish to LinkedIn now?');
  expect(sent).toHaveLength(1);
  await modal(page, 'Publish Post').getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(line(page, 'Volunteers wanted').locator('.admin-status')).toHaveText('Publishing');
  expect(sent[1]).toMatchObject({ intent: 'publish', id: 'sp_new' });
  await page.getByRole('button', { name: 'More actions for Open mic night' }).click();
  await page.locator('.admin-options:popover-open').getByText('Delete', { exact: true }).click();
  await button(page, 'Delete Permanently').click();
  await expect(line(page, 'Open mic night')).toHaveCount(0);
});

test('tries only the failed networks again, with the files copied over', async ({ page }) => {
  const { sent } = await open(page);
  await page.getByRole('button', { name: 'More actions for Sunset social' }).click();
  await expect(page.locator('.admin-options:popover-open').getByRole('link', { name: 'Open on Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/p/1');
  await page.locator('.admin-options:popover-open').getByText('Try Again', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /^TikTok/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Instagram/ })).not.toBeChecked();
  await expect(page.getByRole('group', { name: 'Photo 1' })).toBeVisible();
  await button(page, 'Save Draft').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ retry: '11111111-1111-4111-8111-111111111111', content: { accounts: ['spc_tiktok'] } });
  expect(sent[0].id).toBeUndefined();
});

test('starts a post from an event with its poster and link', async ({ page }) => {
  const { sent, errors } = await open(page, '/admin/events');
  await page.getByRole('button', { name: 'More actions for Coffee and Conversation' }).click();
  await page.locator('.admin-options:popover-open').getByText('Create Social Post', { exact: true }).click();
  await expect(page.getByLabel('Shared Description')).toHaveValue(/Coffee and Conversation[\s\S]+Meet someone new\.[\s\S]+\/events\/0123456789abcdef/);
  await expect(page.getByRole('group', { name: 'Photo 1' }).getByLabel('Alternative Text')).toHaveValue('Poster for Coffee and Conversation', { timeout: 15000 });
  await page.getByRole('checkbox', { name: /^YouTube/ }).check();
  await expect(page.getByRole('region', { name: 'YouTube options' }).getByLabel('Title')).toHaveValue('Coffee and Conversation');
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
});

test('owners can connect accounts', async ({ page }) => {
  await open(page);
  await button(page, 'Accounts').click();
  await page.getByRole('button', { name: 'Reconnect Instagram' }).click();
  await expect(modal(page, 'Connected Accounts').getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', 'https://example.test/sign-in');
});

test('the dashboard shows events beside each other and social posts below', async ({ page, isMobile }) => {
  const { errors } = await open(page, '/admin');
  const stats = page.locator('.admin-stats a');
  await expect(stats.nth(2)).toHaveText('Scheduled Posts2');
  // The number depends on today, so only check that one arrived.
  await expect(stats.nth(3)).toHaveText(/^Recent PostsLast 30 days\d+$/);
  const [upcoming, posted] = [page.locator('.social-summary .admin-column').first(), page.locator('.social-summary .admin-column').last()];
  await expect(upcoming.locator('.social-name')).toHaveText(['Book club', 'Game night']);
  await expect(posted.locator('.social-name')).toHaveText(['Sunset social', 'Made in the app']);
  await expect(posted).toContainText('Likes: 1,200, Comments: 4');
  await expect(posted).toContainText('TikTok: The video is too long.');
  await expect(posted.getByRole('link', { name: 'Made in the app' })).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('region', { name: 'Upcoming Events' }).locator('.admin-status').first()).toHaveText('Upcoming');

  const beside = async () => {
    const [a, b, c, d] = await Promise.all([page.locator('.feature-editor'), page.getByRole('region', { name: 'Upcoming Events' }), upcoming, posted].map(async l => (await l.boundingBox())!));
    expect(Math.min(c.y, d.y)).toBeGreaterThan(Math.max(a.y + a.height, b.y + b.height));
    return [Math.abs(a.y - b.y) < 1 && b.x > a.x, Math.abs(c.y - d.y) < 1 && d.x > c.x];
  };
  if (!isMobile) {
    expect(await beside()).toEqual([true, true]);
    const tops = await page.locator('.admin-columns').first().locator('.admin-list').evaluateAll(lists => lists.map(l => l.getBoundingClientRect().top));
    expect(Math.abs(tops[0] - tops[1])).toBeLessThan(1);
    await page.setViewportSize({ width: 1200, height: 900 });
    expect(await beside()).toEqual([true, true]);
    expect(await fits(page)).toBe(true);
    await page.setViewportSize({ width: 1100, height: 900 });
  }
  expect(await beside()).toEqual([false, false]);
  expect(await fits(page)).toBe(true);
  // Long names wrap instead of pushing the page wider.
  await page.locator('.admin-name, .feature-row h3').evaluateAll(names => { for (const name of names) name.textContent = 'Community'.repeat(20); });
  expect(await fits(page)).toBe(true);
  await page.reload();
  await stats.nth(2).click();
  await expect(page.getByLabel('Post status')).toHaveValue('Scheduled');
  await expect(page.locator('.social-name')).toHaveText(['Book club', 'Game night']);
  await page.goBack();
  await upcoming.getByRole('link', { name: 'Book club' }).click();
  await expect(page).toHaveURL('/admin/social/sp_sooner/edit');
  expect(errors).toEqual([]);
});

const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
const item = (id: string, network: SocialAccount['network'], days: number, metrics: object, postId: string | null = null) =>
  ({ id, account: 'spc_' + network, network, post: postId, url: 'https://example.test/' + id, caption: 'Post ' + id, at: ago(days), thumbnail: null, metrics });
const numbers = (page: Page) => page.locator('.social-numbers > div');

test('analytics compares periods, filters by network and shows the best posts', async ({ page, isMobile }) => {
  const { errors } = await open(page);
  const asked: string[] = [];
  await page.route('**/api/admin/social/feed*', route => {
    // The list this page replaces may still be asking for its own posts.
    const { search } = new URL(route.request().url());
    if (search) asked.push(search);
    return route.fulfill({ json: { short: [], failed: ['spc_linkedin'], items: [
      item('one', 'instagram', 1, { likes: 90, comments: 5, saves: 5, views: 1000 }, 'sp_mixed'), item('two', 'facebook', 1, { likes: 50, views: 1000 }, 'sp_mixed'),
      item('three', 'tiktok', 20, { likes: 300, views: 12000 }), item('five', 'linkedin', 5, { likes: 0 }), item('four', 'instagram', 40, { likes: 70, views: 7000 })] } });
  });
  await page.getByRole('navigation', { name: 'Social media sections' }).getByRole('link', { name: 'Analytics' }).click();
  await expect(page).toHaveURL('/admin/social/analytics');
  await expect(numbers(page).locator('dt')).toHaveText(['Views', 'Engagement', 'Engagement Rate', 'Posts Published']);
  await expect(numbers(page).locator('dd:not(.social-change)')).toHaveText(['14K', '450', '3.2%', '3']);
  await expect(numbers(page).locator('.social-change')).toHaveText(['+100% from the 30 days before', '+543% from the 30 days before', '+2.2 points from the 30 days before', '+200% from the 30 days before']);
  await expect(page.locator('.admin-warning')).toContainText('These numbers leave out LinkedIn.');
  await expect(page.locator('.social-top .social-name')).toHaveText(['Post three', 'Post one']);
  await expect(page.locator('.social-top .social-name').first()).toHaveAttribute('href', 'https://example.test/three');
  const table = page.getByRole('region', { name: 'By Network' }).getByRole('table');
  await expect(table.getByRole('row')).toHaveText([/^NetworkPosts/, /Instagram11,00010010%/, /Facebook11,000505%/, /LinkedIn1–0–/, /TikTok112,0003002\.5%/, /YouTube0–––/, /X0–––/]);
  const best = page.getByRole('region', { name: 'Best Day to Post' });
  await expect(best).toContainText('12,000 views per post, based on 1 post');
  await expect(best.getByRole('listitem')).toHaveCount(7);
  if (await page.evaluate(() => innerWidth >= 1200)) {
    const [left, right] = await Promise.all(['Best Day to Post', 'Top Posts'].map(name => page.getByRole('region', { name }).boundingBox()));
    expect(left!.y + left!.height).toBeCloseTo(right!.y + right!.height, 0);
  }
  expect(await fits(page)).toBe(true);

  const chart = page.getByRole('region', { name: 'Views by Publishing Date' });
  await expect(chart.locator('.social-bars > span')).toHaveCount(30);
  const bar = chart.locator('.social-bars > span').nth(9);
  if (isMobile) await bar.tap(); else await bar.hover();
  await expect(chart.locator('.social-tip')).toContainText('12,000 views');
  await expect(chart.locator('.social-tip')).toContainText('1 post');
  const [tip, plot] = await Promise.all([chart.locator('.social-tip').boundingBox(), chart.locator('.social-bars').boundingBox()]);
  expect(tip!.x).toBeGreaterThanOrEqual(plot!.x - 1);
  expect(tip!.x + tip!.width).toBeLessThanOrEqual(plot!.x + plot!.width + 1);
  // LinkedIn may leave views out, which isn’t the same as none.
  const unknown = chart.locator('.social-bars > span').nth(24);
  if (isMobile) await unknown.tap(); else await unknown.hover();
  await expect(chart.locator('.social-tip')).toContainText('No views reported');
  await chart.getByText('Show as Table').click();
  await expect(chart.getByRole('row')).toHaveCount(4);
  await button(page, 'Engagement').click();
  await expect(page.getByRole('region', { name: 'Engagement by Publishing Date' })).toBeVisible();

  await page.getByLabel('Network', { exact: true }).selectOption('tiktok');
  await expect(numbers(page).locator('dd:not(.social-change)').first()).toHaveText('12K');
  await expect(page.locator('.admin-warning')).toHaveCount(0);
  await button(page, '90 Days').click();
  await expect(page.locator('.social-bars > span')).toHaveCount(13);
  await expect(page).toHaveURL('/admin/social/analytics?days=90&network=tiktok');
  await page.reload();
  await expect(button(page, '90 Days')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Network', { exact: true })).toHaveValue('tiktok');
  expect(asked).toEqual(['?days=60', '?days=180', '?days=180']);
  await button(page, '7 Days').click();
  await expect(page.getByRole('region', { name: 'Top Posts' })).toContainText('No posts in this period.');
  expect(errors).toEqual([]);
});

test('the dashboard shows the last 30 days, and says when totals can’t load', async ({ page }) => {
  await open(page, '/admin/events');
  let down = true;
  await page.route('**/api/admin/social/feed*', route => route.fulfill(down ? { status: 503, json: { message: 'Post for Me is unavailable. Try again.' } }
    : { json: { short: [], failed: [], items: [item('one', 'instagram', 1, { likes: 90, views: 1000 })] } }));
  await page.goto('/admin');
  const section = page.getByRole('region', { name: 'Social Analytics' });
  await expect(section.getByRole('alert')).toHaveText('Post for Me is unavailable. Try again.');
  await expect(numbers(page)).toHaveCount(0);
  await expect(page.locator('.social-summary .social-name').first()).toHaveText('Book club');
  down = false;
  await section.getByRole('button', { name: 'Retry' }).click();
  await expect(numbers(page).locator('dd:not(.social-change)')).toHaveText(['1,000', '90', '9%']);
  await expect(numbers(page).locator('.social-change').first()).toHaveText('No earlier number to compare');
  expect(await fits(page)).toBe(true);
  await section.getByRole('link', { name: 'All Analytics' }).click();
  await expect(page).toHaveURL('/admin/social/analytics');
});

test('the dashboard keeps events usable when posts can’t load, and can try again', async ({ page }) => {
  let down = true;
  await open(page, '/admin/events');
  await page.route('**/api/admin/social/posts', route => down ? route.fulfill({ status: 503, json: { message: 'Post for Me isn’t connected.' } }) : route.fallback());
  await page.goto('/admin');
  const section = page.getByRole('region', { name: 'Social Posts' });
  await expect(section.getByRole('alert')).toHaveText('Post for Me isn’t connected.');
  await expect(page.locator('.admin-stats strong').nth(2)).toHaveText('–');
  await expect(page.getByRole('region', { name: 'Upcoming Events' }).getByRole('link', { name: 'Coffee and Conversation', exact: true })).toBeVisible();
  down = false;
  await section.getByRole('button', { name: 'Retry' }).click();
  await expect(section.locator('.social-name').first()).toHaveText('Book club');
});

for (const [name, permissions, labels] of [
  ['events only', ['events.read'], ['Upcoming Events', 'Scheduled Events', 'Drafts', 'Past Events']],
  ['social only', ['social.read'], ['Scheduled Posts', 'Recent PostsLast 30 days']],
] as const) test('the dashboard with ' + name, async ({ page }) => {
  await open(page, '/admin', [...permissions]);
  await expect(page.locator('.admin-stats span')).toHaveText([...labels]);
  await expect(page.getByRole('region', { name: 'Social Posts' })).toHaveCount(name === 'social only' ? 1 : 0);
  await expect(page.getByRole('region', { name: 'Upcoming Events' })).toHaveCount(name === 'social only' ? 0 : 1);
  if (name === 'social only') await expect(page.locator('.social-summary').getByRole('link', { name: 'Book club' })).toHaveAttribute('href', '/admin/social/sp_sooner/preview');
});

test('without an API key, the tab, page and editor still open and say so', async ({ page, isMobile }) => {
  // The test Worker has no key, so this error is its real answer.
  const { errors } = await open(page, '/admin', undefined, false);
  const text = 'Post for Me isn’t connected. Add POST_FOR_ME_API_KEY to the Worker.';
  await expect(page.getByRole('region', { name: 'Social Posts' }).getByRole('alert')).toHaveText(text);
  if (isMobile) await page.locator('.admin-menu').click();
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Social Media' }).click();
  await expect(page.getByRole('heading', { name: 'Social Media', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(text);
  for (const name of ['Accounts', 'Retry']) await expect(button(page, name)).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.getByRole('link', { name: 'New Post' }).click();
  await expect(page.getByRole('heading', { name: 'New Post' })).toBeVisible();
  await expect(page.locator('.admin-editor').getByRole('alert')).toHaveText(text);
  await page.getByLabel('Shared Description').fill('Hello');
  await button(page, 'Retry').click();
  await expect(page.locator('.admin-editor').getByRole('alert')).toHaveText(text);
  await expect(page.getByLabel('Shared Description')).toHaveValue('Hello');
  expect(errors).toEqual([]);
});
