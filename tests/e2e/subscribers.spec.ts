import { expect, test, type Page } from '@playwright/test';

const id = (n: number) => String(n).padStart(32, 'a');
type Row = { id: string; email_address: string; full_name: string; status: string; [key: string]: unknown };
const dates = { timestamp_signup: '2026-03-01T15:00:00+00:00', timestamp_opt: '2026-03-02T15:00:00+00:00',
  date_added: '2026-03-01T15:00:00+00:00', last_changed: '2026-04-05T15:00:00+00:00' };
const row = (n: number, status: string, full_name = ''): Row => ({ id: id(n), email_address: `person${n}@example.test`, full_name, status, vip: false, ...dates });

/** Stands in for the subscribers API, so no test ever reaches Mailchimp. */
async function mock(page: Page, permissions?: string[]) {
  if (permissions) await page.route('**/api/admin/workspace', async route => {
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ response, json: { ...json, session: { ...json.session, owner: false, permissions } } });
  });
  const rows = [row(1, 'subscribed', 'Jane Rivera'), row(2, 'pending'), row(3, 'unsubscribed', 'Sam Lee'),
    ...Array.from({ length: 57 }, (_, i) => row(i + 10, 'subscribed'))];
  const sent: { method: string; path: string; body: any }[] = [];
  const tags = [{ id: 1, name: 'Third Spæce Events' }];
  await page.route(/\/api\/admin\/subscribers/, async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/admin/subscribers', '');
    const body = request.postData() ? request.postDataJSON() : undefined;
    if (request.method() !== 'GET' && path !== '/search') sent.push({ method: request.method(), path, body });
    if (path === '/counts') return route.fulfill({ json: { subscribed: 58, pending: 1, unsubscribed: 1, cleaned: 0 } });
    if (path === '/search') {
      const members = rows.filter(r => (r.email_address + r.full_name).toLowerCase().includes(body.query.toLowerCase()) && (!body.status || r.status === body.status));
      return route.fulfill({ json: { members, total: members.length } });
    }
    if (path === '' && request.method() === 'GET') {
      const status = url.searchParams.get('status');
      const offset = Number(url.searchParams.get('offset'));
      const found = rows.filter(r => !status || r.status === status);
      return route.fulfill({ json: { members: found.slice(offset, offset + 50), total: found.length } });
    }
    if (path === '') {
      rows.push({ ...row(99, 'pending'), email_address: body.email });
      return route.fulfill({ json: { id: id(99), existing: false } });
    }
    const member = rows.find(r => path.startsWith('/' + r.id))!;
    const action = path.split('/')[2];
    if (request.method() === 'GET') return route.fulfill({ json: {
      member: { ...member, web_id: 42, source: 'API - Generic', merge_fields: { FNAME: member.full_name.split(' ')[0] }, interests: { i1: false },
        stats: { avg_open_rate: 0.425 }, ip_opt: '192.0.2.1', brand_new_field: 'Shown anyway' },
      tags, notes: [], events: [], goals: null, fields: [{ tag: 'FNAME', name: 'First Name', type: 'text' }],
      activity: member.status === 'unsubscribed' ? [{ activity_type: 'unsub', created_at_timestamp: '2026-04-01T15:00:00+00:00' }] : [],
      groups: [{ id: 'c1', title: 'Topics', options: [{ id: 'i1', name: 'Coffee' }] }],
      signupUrl: 'https://example.test/join', mailchimpUrl: 'https://example.test/contact',
    } });
    if (action === 'invite') return route.fulfill({ status: 409, json: { message: 'Mailchimp won’t let this person be invited again.' } });
    if (action === 'archive') member.status = 'archived';
    if (action === 'unsubscribe') member.status = 'unsubscribed';
    if (action === 'delete') rows.splice(rows.indexOf(member), 1);
    if (action === 'tags' && body.active) tags.push({ id: 2, name: body.name });
    if (request.method() === 'PATCH') member.full_name = body.merge_fields.FNAME;
    return route.fulfill({ json: { ok: true } });
  });
  return sent;
}
async function open(page: Page, path = '/admin/subscribers', permissions?: string[]) {
  const sent = await mock(page, permissions);
  await page.goto(path);
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.getByLabel('Verification code').fill('012345');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.locator('.admin main h1')).toBeVisible();
  return sent;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const fact = (page: Page, name: string) => page.locator('.admin-facts > div').filter({ has: page.locator('dt').getByText(name, { exact: true }) }).locator('dd');
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('lists, filters, pages and searches subscribers', async ({ page }) => {
  await open(page);
  const lines = page.locator('.admin-line');
  await expect(lines).toHaveCount(50);
  await expect(lines.first().locator('p')).toHaveText(['Jane Rivera', 'Subscribed Mar 2, 2026']);
  await expect(lines.nth(1)).toContainText('Added Mar 1, 2026');
  await expect(lines.nth(2)).toContainText('Unsubscribed by Apr 5, 2026');
  const filter = page.getByLabel('Status', { exact: true });
  await expect(filter.locator('option')).toHaveText(['All', 'Confirmed (58)', 'Pending (1)', 'Unsubscribed (1)', 'Bounced (0)', 'Archived']);
  await expect(page.getByText('Showing 50 of 60')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await button(page, 'Load More').click();
  await expect(lines).toHaveCount(60);
  await expect(button(page, 'Load More')).toHaveCount(0);

  await filter.selectOption('pending');
  await expect(page).toHaveURL(/\?status=pending$/);
  await expect(lines).toHaveCount(1);
  await expect(filter).toHaveValue('pending');
  await filter.selectOption('');
  await expect(lines).toHaveCount(50);

  // The search survives opening someone and coming back, and never enters the address.
  await page.getByRole('searchbox').fill('jane');
  await expect(lines).toHaveCount(1);
  await page.getByRole('link', { name: 'person1@example.test', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('person1@example.test');
  await button(page, 'Exit').click();
  await expect(page.getByRole('searchbox')).toHaveValue('jane');
  await expect(lines).toHaveCount(1);
  expect(page.url()).not.toContain('jane');
});

test('shows every detail, and says when something is missing', async ({ page }) => {
  await open(page, '/admin/subscribers/' + id(3));
  await expect(page.locator('.admin-topbar .admin-status')).toHaveText('Unsubscribed');
  await expect(fact(page, 'Unsubscribed')).toContainText('Apr 1, 2026');
  await expect(fact(page, 'Unsubscribe Reason')).toHaveText('Not provided');
  await expect(fact(page, 'First Name')).toHaveText('Sam');
  await expect(fact(page, 'Average Open Rate')).toHaveText('42.5%');
  await expect(fact(page, 'Brand New Field')).toHaveText('Shown anyway');
  await expect(page.getByRole('region', { name: 'Activity' }).locator('.admin-warning')).toHaveCount(1);
  expect(await fits(page)).toBe(true);
  // Mailchimp can refuse someone who opted out. Point to the form they can use.
  await button(page, 'Invite Again').click();
  await button(page, 'Send Invitation').click();
  await expect(page.getByRole('alert')).toContainText('won’t let this person');
  await expect(page.getByRole('link', { name: 'Open the Audience’s Sign-Up Form' })).toHaveAttribute('href', 'https://example.test/join');
});

test('adds and edits a subscriber, sending only what changed', async ({ page }) => {
  const sent = await open(page);
  await button(page, 'Add Subscriber').click();
  await page.getByRole('dialog').getByLabel('Email address').fill('new@example.test');
  await page.getByRole('dialog').getByRole('button', { name: 'Add Subscriber' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('new@example.test');
  await expect(page.getByRole('status').filter({ hasText: 'Added as pending' })).toBeVisible();
  await expect(page.locator('.admin-warning').first()).toContainText('Waiting for this person to confirm');

  await button(page, 'Edit Details').click();
  await page.getByLabel('First Name (optional)').fill('Alex');
  await page.getByLabel('Coffee').check();
  await button(page, 'Save Changes').click();
  await expect(fact(page, 'First Name')).toHaveText('Alex');
  await button(page, 'Add Tag').click();
  await page.getByRole('dialog').getByLabel('Tag').fill('Volunteer');
  await button(page, 'Save').click();
  await expect(page.locator('.admin-tag')).toHaveText(['Third Spæce Events', 'Volunteer']);
  expect(sent).toEqual([
    { method: 'POST', path: '', body: { email: 'new@example.test' } },
    { method: 'PATCH', path: '/' + id(99), body: { merge_fields: { FNAME: 'Alex' }, interests: { i1: true } } },
    { method: 'POST', path: `/${id(99)}/tags`, body: { name: 'Volunteer', active: true } },
  ]);
});

test('asks before archiving or deleting, and does nothing when canceled', async ({ page }) => {
  const sent = await open(page, '/admin/subscribers/' + id(1));
  for (const action of ['Unsubscribe', 'Archive', 'Delete Permanently']) {
    await button(page, action).click();
    await expect(page.getByRole('dialog')).toContainText('person1@example.test');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(sent).toEqual([]);
  await button(page, 'Archive').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.locator('.admin-topbar .admin-status')).toHaveText('Archived');
  await expect(button(page, 'Archive')).toHaveCount(0);
  await button(page, 'Delete Permanently').click();
  await expect(page.getByRole('dialog')).toContainText('cannot be undone');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Permanently' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Deleted person1@example.test.' })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/subscribers$/);
  expect(sent.map(call => call.path)).toEqual([`/${id(1)}/archive`, `/${id(1)}/delete`]);
});

test('each row can edit, unsubscribe, archive and delete, and asks first', async ({ page }) => {
  const sent = await open(page);
  const line = (n: number) => page.locator('.admin-line').filter({ hasText: `person${n}@example.test` }).first();
  const choose = async (n: number, action: string) => {
    await button(page, `More actions for person${n}@example.test`).click();
    await page.locator('.admin-options:popover-open').getByText(action, { exact: true }).click();
  };
  const answer = (name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await choose(1, 'Unsubscribe');
  await answer('Cancel');
  expect(sent).toEqual([]);
  await choose(1, 'Unsubscribe');
  await answer('Unsubscribe');
  await expect(line(1).locator('.admin-status')).toHaveText('Unsubscribed');
  await expect(page.getByRole('status').filter({ hasText: 'person1@example.test: Unsubscribed.' })).toBeInViewport();
  await choose(1, 'Archive');
  await answer('Archive');
  await expect(line(1).locator('.admin-status')).toHaveText('Archived');
  await choose(1, 'Delete Permanently');
  await answer('Delete Permanently');
  await expect(page.getByText('Showing 49 of 59')).toBeVisible();
  // Mailchimp refuses this one, and the row stays as it was.
  await choose(3, 'Invite Again');
  await answer('Send Invitation');
  await expect(page.getByRole('alert')).toContainText('won’t let this person');
  await expect(line(3).locator('.admin-status')).toHaveText('Unsubscribed');
  expect(sent.map(call => call.path.split('/')[2])).toEqual(['unsubscribe', 'archive', 'delete', 'invite']);

  await page.getByRole('link', { name: 'Edit person2@example.test' }).click();
  await expect(page.getByRole('dialog')).toContainText('First Name');
  await expect(page).toHaveURL('/admin/subscribers/' + id(2));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The bars stay in view while the details scroll, as in the event editor.
  await page.evaluate(() => scrollTo(0, 400));
  await expect(button(page, 'Exit')).toBeInViewport({ ratio: 1 });
  await expect(button(page, 'Edit Details')).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
  await button(page, 'Exit').click();
  await expect(page).toHaveURL('/admin/subscribers');
});

test('people who can only look see no actions', async ({ page }) => {
  await open(page, '/admin/subscribers', ['subscribers.read']);
  await expect(page.locator('.admin-line')).toHaveCount(50);
  await expect(page.locator('.admin-line').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Edit / })).toHaveCount(0);
  await page.goto('/admin/subscribers/' + id(1) + '?edit');
  await expect(page.getByRole('region', { name: 'Profile' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.admin-save').getByRole('button')).toHaveCount(0);
});
