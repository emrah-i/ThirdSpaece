import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { newEvent } from '../../src/admin/editor';
import { newContent } from '../../src/shared/social';

const image = readFileSync('public/images/cafe-friends-560.webp');
const contact = 'a'.repeat(32);
const longName = 'The Greater Washington Neighborhood Storytelling Collaborative';

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
export const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
export const row = (page: Page, text: string) => page.locator('.admin-line').filter({ hasText: text }).first();
export async function choose(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: 'More actions for ' + name }).first().click();
  await page.locator('.admin-options:popover-open').getByText(action, { exact: true }).click();
}

/** Every Post for Me and Mailchimp request is answered here, so none can reach the real services. */
async function stubServices(page: Page) {
  const accounts = (['instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'x'] as const).map(network => ({ id: 'spc_' + network, network, name: 'thirdspaece', photo: null, connected: network !== 'linkedin' }));
  const post = (id: string, status: string, caption: string, more = {}) => ({ id, version: 'v1', key: '11111111-1111-4111-8111-111111111111', retried: false, status,
    at: null, results: [], content: { ...newContent(), accounts: ['spc_instagram'], caption, kind: 'photos', media: [{ src: '/api/admin/social/media?url=1', alt: 'Friends at a café' }] }, ...more });
  const posts = [
    post('sp_draft', 'Draft', 'Open mic night, with a description long enough to wrap onto a second line on most phones'),
    post('sp_scheduled', 'Scheduled', 'Game night', { at: '2099-03-01T17:00:00.000Z' }),
    post('sp_mixed', 'Partly Posted', 'Sunset social', { at: '2026-12-01T17:00:00.000Z', results: [
      { account: 'spc_instagram', success: true, error: '', url: 'https://www.instagram.com/p/1' },
      { account: 'spc_tiktok', success: false, error: 'The video is too long.', url: '' }] }),
  ];
  const day = (ago: number) => new Date(Date.now() - ago * 86400000).toISOString();
  const items = [3, 8, 20, 40].map((ago, i) => ({ id: String(i), account: 'spc_instagram', network: 'instagram', post: null, url: 'https://www.instagram.com/p/' + i,
    caption: 'Post ' + i, at: day(ago), thumbnail: '/api/admin/social/media?url=1', metrics: { likes: 120 - i * 30, comments: 4, views: 5400 - i * 900 } }));
  await page.route(/\/api\/admin\/social/, route => {
    const path = new URL(route.request().url()).pathname.replace('/api/admin/social', '');
    if (path === '/media') return route.fulfill({ body: image, contentType: 'image/webp' });
    const id = path.split('/')[2];
    const json = path === '/accounts' ? accounts : path === '/feed' ? { items, failed: [], short: [] } : path === '/posts' ? { posts, next: null } : posts.find(p => p.id === id);
    return json ? route.fulfill({ json }) : route.fulfill({ status: 503, json: { message: 'Not part of this test.' } });
  });

  const dates = { timestamp_signup: '2026-03-01T15:00:00+00:00', timestamp_opt: '2026-03-02T15:00:00+00:00', date_added: '2026-03-01T15:00:00+00:00', last_changed: '2026-04-05T15:00:00+00:00' };
  const members = ['subscribed', 'pending', 'unsubscribed', 'cleaned'].map((status, i) => ({ id: i ? String(i).repeat(32) : contact,
    email_address: i ? `person${i}@example.test` : 'a.very.long.address.for.a.subscriber@neighborhood-collective.example.test', full_name: i ? '' : 'Jane Rivera', status, vip: false, ...dates }));
  await page.route(/\/api\/admin\/subscribers/, route => {
    const path = new URL(route.request().url()).pathname.replace('/api/admin/subscribers', '');
    if (path === '/counts') return route.fulfill({ json: { subscribed: 58, pending: 1, unsubscribed: 1, cleaned: 1 } });
    if (!path || path === '/search') return route.fulfill({ json: { members, total: members.length } });
    return route.fulfill({ json: { member: { ...members[0], web_id: 42, merge_fields: { FNAME: 'Jane' }, interests: { i1: true }, stats: { avg_open_rate: .4 } },
      tags: [{ id: 1, name: 'Third Spæce Events' }], notes: [{ id: 7, note: 'Met at the coffee meetup.', created_at: dates.date_added, created_by: 'Owner' }],
      activity: [], events: [], goals: [], fields: [{ tag: 'FNAME', name: 'First Name', type: 'text' }],
      groups: [{ id: 'c1', title: 'Topics', options: [{ id: 'i1', name: 'Coffee' }] }], signupUrl: 'https://example.test/join', mailchimpUrl: 'https://example.test/contact' } });
  });
}

export async function signIn(page: Page, path = '/admin') {
  await page.goto(path);
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button(page, 'Sign In').click();
  await page.getByLabel('Verification code').fill('012345');
  await button(page, 'Verify').click();
  await expect(page.locator('.admin main h1')).toBeVisible();
}

export type Portal = Awaited<ReturnType<typeof portal>>;
/** Signs in as the Owner of a portal that has one of everything, long names included. */
export async function portal(page: Page) {
  await stubServices(page);
  await signIn(page);
  const create = (path: string, data: object) => page.evaluate(async ([path, data]) => {
    const response = await fetch('/api/admin/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok) throw new Error(path + ': ' + await response.text());
    return (await response.json() as { id: string }).id;
  }, [path, data] as const);
  const links = [{ platform: 'instagram', url: 'https://www.instagram.com/example/' }, { platform: 'website', url: 'https://example.com/' }];
  const profile = (name: string, more = {}) => ({ data: { name, bio: 'Bringing neighbors together over coffee, food and conversation.', socialLinks: links, ...more } });
  const people = {
    hosts: [await create('directory/hosts', profile(longName)), await create('directory/hosts', profile('Jane Rivera', { logo: '/images/cafe-friends-560.webp' }))],
    vendors: [await create('directory/vendors', profile('Corner Coffee', { logo: '/images/workshop-560.webp' }))],
    collaborators: [await create('directory/collaborators', profile('Alex Lee'))],
    speakers: [await create('directory/speakers', profile('Sam Okafor', { portrait: '/images/career-chat-560.webp' }))],
  };
  const venue = await create('directory/venues', { data: { name: 'Northline Commons', street: '200 Example Boulevard', city: 'Arlington', region: 'VA', postal: '22201' } });
  const spare = await create('directory/hosts', profile('Unused Host'));
  const base = { ...newEvent(), ...people, summary: 'Meet someone new.', description: 'Meet your neighbors over coffee.', address: { city: 'Washington', region: 'DC' }, photo: 'cafe-friends' };
  const event = (title: string, start: string, more = {}) => create('events', { ...base, title, start: start + 'T15:00:00.000Z', end: start + 'T18:00:00.000Z', ...more });
  const events = {
    upcoming: await event('Coffee and Conversation', '2099-05-01', { published: true, url: 'https://luma.com/example' }),
    long: await event('An Unhurried Evening of Storytelling, Tea and Good Company for People Who Are New to the City', '2099-06-01', { published: true }),
    scheduled: await event('Spring Market', '2099-07-01', { published: true, publish_at: '2099-06-15T15:00:00.000Z' }),
    draft: await event('Pottery Night', '2099-08-01'),
    past: await event('Winter Game Night', '2020-02-01', { published: true }),
    archived: await event('Rooftop Social', '2019-07-01', { published: true }),
  };
  await create('events/' + events.archived + '/archive', {});
  for (const [firstName, lastName] of [['Jane', 'Rivera'], ['Maximiliana', 'Featherstonehaugh-Montgomery']])
    await create('events/' + events.upcoming + '/attendance/attendee', { id: crypto.randomUUID(), create: true, edits: { firstName, lastName, jobTitle: 'Community Manager', company: 'Example Neighborhood Collective' } });
  const template = await create('templates', { name: 'Monthly Coffee', summary: 'Our usual first Saturday morning.', event: { ...base, title: 'Coffee Meetup' } });
  await create('templates', { name: 'Workshop', event: { ...base, title: 'Workshop' } });
  const role = await page.evaluate(async () => (await (await fetch('/api/admin/staff')).json() as { roles: { id: string }[] }).roles[0].id);
  await create('staff', { name: 'Taylor Morgan', email: 'taylor@example.test', role_id: role });
  const edit = '/admin/events/' + events.draft + '/edit';
  /** Every page of the portal, by name. */
  const pages: Record<string, string> = {
    dashboard: '/admin', events: '/admin/events', archived: '/admin/events/archived', 'new-event': '/admin/events/new',
    'edit-draft': edit, 'edit-live': '/admin/events/' + events.upcoming + '/edit', 'edit-scheduled': '/admin/events/' + events.scheduled + '/edit',
    attendance: '/admin/events/' + events.upcoming + '/attendance', 'attendance-empty': '/admin/events/' + events.past + '/attendance',
    templates: '/admin/templates', 'new-template': '/admin/templates/new', 'edit-template': '/admin/templates/' + template + '/edit',
    hosts: '/admin/hosts', vendors: '/admin/vendors', collaborators: '/admin/collaborators', venues: '/admin/venues', speakers: '/admin/speakers',
    subscribers: '/admin/subscribers', subscriber: '/admin/subscribers/' + contact,
    social: '/admin/social', 'new-post': '/admin/social/new', 'edit-post': '/admin/social/sp_draft/edit', analytics: '/admin/social/analytics',
    people: '/admin/access', roles: '/admin/access/roles', settings: '/admin/access/settings',
  };
  /** Pages that open over another one. */
  const overlays: Record<string, string> = {
    'event-preview': '/admin/events/' + events.upcoming + '/preview', 'post-preview': '/admin/social/sp_draft/preview',
    'new-host': '/admin/hosts/new', 'edit-host': '/admin/hosts/' + people.hosts[1] + '/edit', 'edit-venue': '/admin/venues/' + venue + '/edit', 'edit-speaker': '/admin/speakers/' + people.speakers[0] + '/edit',
  };
  return { pages, overlays, events, people, spare, template };
}

/** Goes to a page and waits until its content has replaced the loading state. */
export async function visit(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.locator('.calendar-skeleton, .admin-list-skeleton, .event-skeleton, main [role=status]:text("Loading")')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

/** Lists what is wrong with the layout, in words. */
export const layoutProblems = (page: Page, touch: boolean) => page.evaluate((touch) => {
  const problems: string[] = [];
  const width = document.documentElement.clientWidth;
  const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const label = (el: Element) => el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '') +
    ' “' + (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50) + '”';
  if (document.documentElement.scrollWidth > width + 1) problems.push(`the page scrolls sideways by ${document.documentElement.scrollWidth - width}px`);
  if (top !== document.body && top.scrollWidth > top.clientWidth + 1) problems.push(`the dialog scrolls sideways by ${top.scrollWidth - top.clientWidth}px`);
  const shown = (el: Element) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || el.closest('[inert], [aria-hidden=true], .sr-only, .trap, .skip')) return false;
    const { width, height } = el.getBoundingClientRect();
    return width > 1 && height > 1;
  };
  /** Whether something around it scrolls or crops on purpose, such as a carousel. The page itself also crops, which would hide a real mistake. */
  const contained = (el: Element) => {
    for (let parent = el.parentElement; parent && !parent.matches('body, main, .atmosphere, .site'); parent = parent.parentElement)
      if (getComputedStyle(parent).overflowX !== 'visible') return true;
    return false;
  };
  for (const el of top.querySelectorAll('a, button, input, select, textarea, h1, h2, h3, p, img, summary, label')) {
    if (!shown(el)) continue;
    const box = el.getBoundingClientRect();
    if ((box.left < -1 || box.right > width + 1) && !contained(el)) problems.push(`${label(el)} runs off the screen (${Math.round(box.left)} to ${Math.round(box.right)} of ${width})`);
    const style = getComputedStyle(el);
    if (el.matches('a, button, h1, h2, h3, p, label') && style.overflowX !== 'visible' && style.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1)
      problems.push(`${label(el)} cuts off its text`);
  }
  const controls = [...top.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')].filter(shown);
  /** Bars and menus float over the page, so only compare controls that share the same one. */
  const layer = (el: Element) => {
    for (let node: Element | null = el; node && node !== top; node = node.parentElement)
      if (['fixed', 'sticky'].includes(getComputedStyle(node).position)) return node;
    return top;
  };
  const boxes = controls.map(el => ({ el, box: el.getBoundingClientRect(), layer: layer(el) }));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
    if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el) || a.el.closest('label') && a.el.closest('label') === b.el.closest('label')) return;
    const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
    const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
    if (across > 2 && down > 2) problems.push(`${label(a.el)} overlaps ${label(b.el)}`);
  }));
  if (touch) for (const { el, box } of boxes) {
    if (box.height >= 43.5 || el.matches('p a, li p a, .inline-link, [type=checkbox], [type=radio], [type=file]')) continue;
    // Some targets are larger than they look, so ask what a finger would hit just above and below.
    el.scrollIntoView({ block: 'center' });
    const now = el.getBoundingClientRect();
    const hits = [-21, 21].filter(offset => {
      const hit = document.elementFromPoint(now.left + Math.min(now.width / 2, 40), now.top + now.height / 2 + offset);
      return hit && (hit === el || el.contains(hit) || hit.closest('label')?.contains(el));
    });
    if (hits.length < 2) problems.push(`${label(el)} is only ${Math.round(box.height)}px tall`);
  }
  return [...new Set(problems)];
}, touch);

/** Scrolls through the page so lazy images load, then lists any that failed. */
export async function brokenImages(page: Page) {
  await page.evaluate(async () => {
    for (const img of document.images) if (img.checkVisibility()) { img.loading = 'eager'; }
    await Promise.all([...document.images].filter(img => img.checkVisibility() && !img.complete).map(img => new Promise(done => { img.addEventListener('load', done); img.addEventListener('error', done); })));
  });
  return page.evaluate(() => [...document.images].filter(img => img.checkVisibility() && !img.naturalWidth).map(img => img.currentSrc || img.src));
}
