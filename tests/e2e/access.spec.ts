import { expect, test, type Browser, type Page } from '@playwright/test';
import { newEvent } from '../../src/admin/editor';

// Tests share one browser. WebKit slows to a stall when windows from earlier tests stay open.
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map(context => context.close())); });

const exact = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function verify(page: Page) {
  await page.getByLabel('Verification code').fill('012 345');
  await exact(page, 'Verify').click();
}
async function signInAsOwner(page: Page, path = '/admin') {
  await page.goto(path);
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await exact(page, 'Sign In').click();
  await verify(page);
  // The loading skeleton has a heading but no links in its menu.
  await expect(page.locator('nav[aria-label=Administration] a').first()).toBeAttached();
  await expect(page.locator('.admin main h1')).toBeVisible();
}
/** Creates a record through the API as whoever is signed in on this page. */
const create = (page: Page, path: string, data: object) => page.evaluate(async ([path, data]) => {
  const response = await fetch('/api/admin/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() as { id: string } };
}, [path, data] as const);
const openMenu = async (page: Page) => {
  const toggle = page.getByRole('button', { name: 'Toggle navigation' });
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
};
const tabs = async (page: Page) => {
  await openMenu(page);
  return page.getByRole('navigation', { name: 'Administration' }).getByRole('link').allInnerTexts();
};
async function invite(owner: Page, name: string, role: string) {
  await owner.goto('/admin/access');
  await exact(owner, 'Invite Person').click();
  await owner.getByLabel('Name', { exact: true }).fill(name);
  await owner.getByLabel('Email address').fill(name.toLowerCase() + '@example.test');
  await owner.getByRole('dialog').getByLabel('Role').selectOption(role);
  await exact(owner, 'Create Invite').click();
  const url = await owner.getByRole('textbox', { name: 'Link for ' + name }).inputValue();
  await exact(owner, 'Close').click();
  return url;
}
async function join(browser: Browser, url: string, path = '/admin') {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.getByLabel('New password').fill('a long enough password');
  await page.getByLabel('Confirm password').fill('a long enough password');
  await exact(page, 'Continue').click();
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  if (path !== '/admin') await page.goto(path);
  return page;
}

test('the Owner invites someone, who sets a password and authenticator before getting in', async ({ page, browser }) => {
  await signInAsOwner(page);
  expect(await tabs(page)).toContain('Admin');
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible();
  await expect(page.getByText('No one else has access yet.')).toBeVisible();
  const url = await invite(page, 'Jane', 'Viewer');
  expect(new URL(url).pathname).toBe('/admin/invite');
  await expect(page.locator('.admin-line', { hasText: 'Jane' })).toContainText('jane@example.test (Viewer)');
  await expect(page.locator('.admin-line', { hasText: 'Jane' }).locator('.admin-status')).toHaveText('Invited');

  const guest = await (await browser.newContext()).newPage();
  const sent: string[] = [];
  guest.on('request', request => sent.push(request.url()));
  await guest.goto(url);
  await expect(guest.getByRole('heading', { name: 'Set Up Your Account' })).toBeVisible();
  // Opening the page must not spend the link: email scanners open links too.
  expect(sent.some(address => address.includes('/api/admin/'))).toBe(false);
  expect(sent.some(address => address.includes(new URL(url).hash.slice(7, 30)))).toBe(false);
  const set = async (password: string, confirmation = password) => {
    await guest.getByLabel('New password').fill(password);
    await guest.getByLabel('Confirm password').fill(confirmation);
    await exact(guest, 'Continue').click();
  };
  await set('a long enough password', 'something different');
  await expect(guest.getByRole('alert')).toHaveText('The passwords don’t match.');
  await set('password1234');
  await expect(guest.getByRole('alert')).toContainText('too easy to guess');
  await set('a long enough password');
  await expect(guest.getByAltText('Authenticator setup QR code')).toBeVisible();
  expect((await guest.request.get('/api/admin/workspace')).status()).toBe(401);
  await verify(guest);
  await expect(guest).toHaveURL('/admin');
  await expect(guest.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

  const second = await (await browser.newContext()).newPage();
  await second.goto(url);
  await second.getByLabel('New password').fill('a long enough password');
  await second.getByLabel('Confirm password').fill('a long enough password');
  await exact(second, 'Continue').click();
  await expect(second.getByRole('alert')).toContainText('expired or was already used');
  await page.reload();
  await expect(page.locator('.admin-line', { hasText: 'Jane' }).locator('.admin-status')).toHaveText('Active');
});

test('staff see only what their role allows, and never the Admin tab', async ({ page, browser }) => {
  await signInAsOwner(page);
  const vendor = (await create(page, 'directory/vendors', { data: { name: 'Starbucks', socialUrl: 'https://www.instagram.com/starbucks' } })).body.id;
  const event = (await create(page, 'events', { ...newEvent(), title: 'Coffee', vendors: [vendor], description: 'Join us',
    address: { city: 'Arlington' }, start: '2099-01-01T10:00:00Z', end: '2099-01-01T12:00:00Z', published: true })).body.id;
  const viewer = await join(browser, await invite(page, 'Vic', 'Viewer'));
  expect(await tabs(viewer)).toEqual(['Dashboard', 'Events', 'Templates', 'Directory']);
  for (const path of ['access', 'access/roles', 'access/settings']) {
    await viewer.goto('/admin/' + path);
    await expect(viewer.getByRole('alert')).toContainText('don’t have permission');
    await expect(viewer.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(viewer.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);
  }
  expect((await viewer.request.get('/api/admin/staff')).status()).toBe(403);
  await expect(viewer.getByRole('heading', { name: 'Featured Events' })).toHaveCount(0);
  await expect(viewer.getByRole('link', { name: 'New Event' })).toHaveCount(0);

  await viewer.goto('/admin/events');
  await viewer.getByRole('link', { name: 'Coffee', exact: true }).click();
  await expect(viewer.frameLocator('iframe[title="Event layout"]').locator('body')).toContainText('Starbucks');
  await exact(viewer, 'Close preview').click();
  await expect(viewer.locator('.admin-events .admin-tools > a')).toHaveText(['Preview', 'Attendance']);
  await viewer.getByRole('button', { name: 'More actions for Coffee' }).click();
  await expect(viewer.locator('.admin-options:popover-open').locator('button, a')).toHaveText([' View Event', 'Copy Link', 'QR Code']);
  await viewer.goto('/admin/events/' + event + '/edit');
  await expect(viewer.getByRole('alert')).toHaveText('You don’t have permission to edit this event.');
  await viewer.goto('/admin/vendors');
  await expect(viewer.getByRole('link', { name: 'Add New Vendor' })).toHaveCount(0);
  await expect(exact(viewer, 'Delete')).toHaveCount(0);
  await viewer.getByRole('link', { name: 'Starbucks' }).click();
  const dialog = viewer.getByRole('dialog', { name: 'View Vendor' });
  await expect(dialog.getByLabel('Name')).toBeDisabled();
  await expect(dialog.getByLabel('Name')).not.toHaveAttribute('placeholder');
  await expect(dialog.getByLabel('Platform')).toBeDisabled();
  await expect(dialog.getByLabel('Platform')).toHaveValue('instagram');
  await expect(dialog.getByLabel('Link', { exact: true })).toHaveValue('https://www.instagram.com/starbucks');
  await expect(dialog.getByRole('button', { name: /social media/ })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /Save/ })).toHaveCount(0);
  expect((await create(viewer, 'directory/vendors', { data: { name: 'Nope' } })).status).toBe(403);
});

test('an editor drafts without publishing, and keeps their work when their role changes', async ({ page, browser }) => {
  await signInAsOwner(page);
  const editor = await join(browser, await invite(page, 'Eli', 'Event Editor'), '/admin/events/new');
  await editor.getByLabel('Event title').fill('Board games');
  await expect(editor.getByText(/^Saved at/)).toBeVisible();
  for (const name of ['Publish', 'Schedule']) await expect(exact(editor, name)).toHaveCount(0);
  await expect(exact(editor, 'Save Event')).toBeVisible();
  await expect(editor.getByRole('link', { name: 'Attendance' })).toHaveCount(0);
  await expect(editor.getByRole('link', { name: 'Add New Vendor' })).toBeVisible();

  // The Owner narrows the role while the editor still has the draft open.
  await page.goto('/admin/access/roles');
  await exact(page, 'Edit Event Editor').click();
  const role = page.getByRole('dialog', { name: 'Edit Role' });
  await expect(role).toContainText('Changes apply right away to the person with this role.');
  await expect(role.getByLabel('Vendors: Read')).toBeDisabled();
  for (const label of ['Events: Create', 'Events: Update', 'Templates: Create', 'Templates: Update', 'Vendors: Create', 'Vendors: Update'])
    await role.getByLabel(label).uncheck();
  await expect(role.getByLabel('Vendors: Read')).not.toBeChecked();
  await role.getByLabel('Events: Read').check();
  await exact(page, 'Save Role').click();
  await expect(page.getByRole('status')).toHaveText('Saved “Event Editor”.');

  await editor.getByLabel('Event title').fill('Board games night');
  await expect(editor.locator('.draft-status')).toContainText('You don’t have permission');
  await expect(editor.getByLabel('Event title')).toHaveValue('Board games night');
  await openMenu(editor);
  // Vendors was narrowed too, so the Directory opens on what this person can still read.
  await expect(editor.getByRole('link', { name: 'Directory', exact: true })).toHaveAttribute('href', '/admin/hosts');
  await editor.getByRole('link', { name: 'Events', exact: true }).click();
  await exact(editor, 'Discard Changes').click();
  await expect(editor.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  await expect(editor.getByRole('link', { name: 'Board games', exact: true })).toHaveAttribute('href', /\/preview$/);
  await editor.goto('/admin/hosts');
  const sections = editor.getByRole('navigation', { name: 'Directory sections' });
  await expect(sections.getByRole('link')).toHaveText(['Hosts', 'Collaborators', 'Venues', 'Speakers']);
});

test('the Owner resets, disables and deletes accounts and manages roles', async ({ page, browser }) => {
  await signInAsOwner(page);
  const staff = await join(browser, await invite(page, 'Sam', 'Viewer'));
  const row = page.locator('.admin-line', { hasText: 'Sam' });
  const accept = async (title: string, action: string) => {
    await page.getByRole('dialog', { name: title, exact: true }).getByRole('button', { name: action, exact: true }).click();
  };
  await page.reload();

  await exact(page, 'Disable Sam').click();
  await accept('Disable Person', 'Cancel');
  await expect(row.locator('.admin-status')).toHaveText('Active');
  await exact(page, 'Disable Sam').click();
  await accept('Disable Person', 'Disable');
  await expect(row.locator('.admin-status')).toHaveText('Disabled');
  await expect(exact(page, 'Reset access for Sam')).toHaveCount(0);
  expect((await staff.request.get('/api/admin/workspace')).status()).toBe(401);
  await exact(page, 'Enable Sam').click();
  await expect(row.locator('.admin-status')).toHaveText('Active');

  await exact(page, 'Reset access for Sam').click();
  await accept('Reset Access', 'Reset Access');
  await expect(page.getByRole('textbox', { name: 'Link for Sam' })).toHaveValue(/\/admin\/invite#token=/);
  await exact(page, 'Close').click();
  await expect(row.locator('.admin-status')).toHaveText('Invited');

  await page.getByRole('link', { name: 'Roles', exact: true }).click();
  await expect(page).toHaveURL('/admin/access/roles');
  await expect(exact(page, 'Delete Viewer')).toBeDisabled();
  await exact(page, 'New Role').click();
  const role = page.getByRole('dialog', { name: 'New Role' });
  await role.getByLabel('Role name').fill('Door Team');
  await role.getByLabel('Description').fill('No full access here');
  await exact(page, 'Save Role').click();
  await expect(role.getByRole('alert')).toHaveText('Choose at least one permission.');
  await role.getByLabel('Attendees: Update').check();
  for (const label of ['Attendees: Read', 'Events: Read']) {
    await expect(role.getByLabel(label)).toBeChecked();
    await expect(role.getByLabel(label)).toBeDisabled();
  }
  expect(await role.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await exact(page, 'Save Role').click();
  await expect(page.locator('.admin-line', { hasText: 'Door Team' }).locator('p').last()).toHaveText('Some access to Attendees. Can view Events');
  await expect(page.locator('.admin-line', { hasText: 'Door Team' }).locator('strong')).toHaveText('full access');
  await expect(page.locator('.admin-line', { hasText: 'Event Editor' }).getByRole('button', { name: /^Edit/ }).locator('.icon')).toBeVisible();

  await page.getByRole('link', { name: 'People', exact: true }).click();
  await expect(page.locator('.admin-line', { hasText: 'Only you can manage' }).locator('strong')).toHaveText('Full access');
  await expect(exact(page, 'Edit Sam').locator('.icon')).toBeVisible();
  await exact(page, 'Edit Sam').click();
  await page.getByRole('dialog').getByLabel('Role').selectOption('Door Team');
  await exact(page, 'Save Changes').click();
  await expect(row).toContainText('sam@example.test (Door Team)');
  await exact(page, 'Delete Sam').click();
  await accept('Delete Account', 'Delete Permanently');
  await expect(row).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('attendance follows create, update and delete permissions', async ({ page, browser }) => {
  await signInAsOwner(page);
  const event = (await create(page, 'events', { ...newEvent(), title: 'Meetup', description: 'Join us', address: { city: 'Arlington' },
    start: '2099-01-01T10:00:00Z', end: '2099-01-01T12:00:00Z', published: true })).body.id;
  const path = '/admin/events/' + event + '/attendance';
  await create(page, 'events/' + event + '/attendance/attendee', { id: crypto.randomUUID(), create: true, edits: { firstName: 'John', lastName: 'Smith' } });
  const viewer = await join(browser, await invite(page, 'Vic', 'Viewer'), path);
  await expect(viewer.getByRole('heading', { name: 'John Smith' })).toBeVisible();
  for (const name of ['Add Attendee', 'Edit John Smith', 'More actions for John Smith', 'Sync from Luma'])
    await expect(exact(viewer, name)).toHaveCount(0);
  // Printing needs no other permission, but only people who can update guests check them in.
  const marked: string[] = [];
  viewer.on('request', request => { if (request.url().endsWith('/check-in')) marked.push(request.url()); });
  await viewer.evaluate(() => { window.print = () => { document.body.dataset.printed = 'true'; }; });
  await viewer.getByLabel('John Smith', { exact: true }).check();
  await exact(viewer, 'Print Name Tags').click();
  await exact(viewer, 'Print Name Tag').click();
  await expect(viewer.locator('body')).toHaveAttribute('data-printed', 'true');
  await expect(viewer.getByRole('dialog')).toHaveCount(0);
  expect(marked).toEqual([]);
  await page.goto(path);
  await exact(page, 'More actions for John Smith').click();
  await exact(page, 'Delete').click();
  await exact(page, 'Delete Permanently').click();
  await expect(page.getByRole('status').filter({ hasText: 'Deleted John Smith.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'John Smith' })).toHaveCount(0);
});

test('an incomplete invitation explains what to do', async ({ page }) => {
  await page.goto('/admin/invite');
  await expect(page.getByRole('heading', { name: 'Open Your Full Link' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Admin Sign In' })).toBeVisible();
});

test('events are published and unpublished from their menu, always after a question', async ({ page, browser }) => {
  await signInAsOwner(page);
  const vendor = (await create(page, 'directory/vendors', { data: { name: 'Starbucks', socialUrl: 'https://www.instagram.com/starbucks' } })).body.id;
  const ready = { ...newEvent(), description: 'Join us', address: { city: 'Arlington' }, start: '2099-01-01T10:00:00Z', end: '2099-01-01T12:00:00Z' };
  await create(page, 'events', { ...ready, title: 'Coffee', vendors: [vendor], summary: 'Bring a friend' });
  await create(page, 'events', { ...newEvent(), title: 'Half done', description: 'Almost there' });
  await create(page, 'events', { ...ready, title: 'Workshop', published: true, publish_at: '2098-01-01T10:00:00Z' });
  const stored = async (title: string) => (await (await page.request.get('/api/admin/workspace')).json()).events.find((e: { title: string }) => e.title === title);
  const row = (title: string) => page.locator('.admin-line', { hasText: title });
  const menu = page.locator('.admin-options:popover-open');
  const pick = async (title: string, action: string) => {
    await exact(page, 'More actions for ' + title).click();
    await menu.getByRole('button', { name: action, exact: true }).click();
  };
  const reply = (title: string, action: string) => page.getByRole('dialog', { name: title, exact: true }).getByRole('button', { name: action, exact: true }).click();
  await page.goto('/admin/events');

  // The title is larger, sits close to its details, and the whole row still opens the event.
  const title = row('Coffee').locator('.admin-name');
  await expect(title).toHaveCSS('font-size', '20px');
  const name = (await title.boundingBox())!;
  const detail = (await row('Coffee').locator('.admin-main p').boundingBox())!;
  expect(detail.y - name.y - name.height).toBeGreaterThanOrEqual(0);
  expect(detail.y - name.y - name.height).toBeLessThanOrEqual(6);

  await exact(page, 'More actions for Coffee').click();
  await expect(menu.locator('button, a')).toHaveText(['Save as Template', 'Publish', 'Delete']);
  await expect(menu.getByRole('button', { name: 'Publish' })).toHaveCSS('color', 'rgb(16, 185, 129)');
  await page.keyboard.press('Escape');
  await pick('Coffee', 'Publish');
  await expect(page.getByRole('dialog')).toContainText('This event will appear on the public calendar now.');
  await reply('Publish Event', 'Cancel');
  expect((await stored('Coffee')).published).toBe(false);
  await pick('Coffee', 'Publish');
  await reply('Publish Event', 'Publish');
  await expect(page.getByText('Published “Coffee”.')).toBeVisible();
  await expect(row('Coffee').locator('.admin-status')).toHaveText('Upcoming');
  // Publishing from the list keeps everything else about the event.
  expect(await stored('Coffee')).toMatchObject({ published: true, publish_at: null, summary: 'Bring a friend', vendors: [vendor], start: ready.start });
  await exact(page, 'More actions for Coffee').click();
  await expect(menu.getByRole('button', { name: 'Unpublish' })).toHaveCSS('color', 'rgb(255, 77, 79)');
  await expect(menu.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await pick('Coffee', 'Unpublish');
  await reply('Unpublish Event', 'Cancel');
  expect((await stored('Coffee')).published).toBe(true);
  await pick('Coffee', 'Unpublish');
  await reply('Unpublish Event', 'Unpublish');
  await expect(row('Coffee').locator('.admin-status')).toHaveText('Draft');

  await pick('Workshop', 'Publish Now');
  await expect(page.getByRole('dialog')).toContainText('instead of at its scheduled time');
  await reply('Publish Now', 'Cancel');
  await pick('Workshop', 'Cancel Schedule');
  await reply('Cancel Schedule', 'Keep Schedule');
  await expect(row('Workshop').locator('.admin-status')).toHaveText('Scheduled');
  await pick('Workshop', 'Cancel Schedule');
  await reply('Cancel Schedule', 'Cancel Schedule');
  await expect(row('Workshop').locator('.admin-status')).toHaveText('Draft');

  await pick('Half done', 'Publish');
  const unfinished = page.getByRole('dialog', { name: 'Publish Event', exact: true });
  await expect(unfinished).toContainText('This event isn’t ready to publish yet.');
  await expect(unfinished.getByRole('listitem')).toHaveText(['Enter a start and end before publishing.', 'Choose a venue or enter a location.']);
  await expect(unfinished.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
  await unfinished.getByRole('link', { name: 'Edit Event' }).click();
  await expect(page.getByLabel('Event title')).toHaveValue('Half done');
  // The editor points out the same thing before it asks.
  await exact(page, 'Publish').click();
  await expect(page.getByRole('alert')).toHaveText('Enter a start and end before publishing.');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A vendor with one link has a working profile in the preview too.
  await page.goto('/admin/events');
  await page.getByRole('link', { name: 'Preview Coffee' }).click();
  const preview = page.frameLocator('iframe[title="Event layout"]');
  await preview.getByRole('button', { name: 'Starbucks' }).click();
  await expect(preview.getByRole('dialog', { name: 'Starbucks' }).getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://www.instagram.com/starbucks');

  const editor = await join(browser, await invite(page, 'Eli', 'Event Editor'), '/admin/events');
  await exact(editor, 'More actions for Coffee').click();
  await expect(editor.locator('.admin-options:popover-open')).toBeVisible();
  await expect(editor.locator('.admin-options:popover-open').getByText(/ublish/)).toHaveCount(0);
});

test('using the portal renews the session, and an untouched page does not', async ({ page, isMobile }) => {
  await page.clock.install();
  const renewals: number[] = [];
  page.on('response', async response => { if (response.url().endsWith('/session/renew') && (await response.json()).renewed) renewals.push(response.status()); });
  await signInAsOwner(page);
  const token = async () => (await page.context().cookies()).find(cookie => cookie.name === 'ts_session')?.value;
  const heading = page.locator('.admin main h1');
  await heading.click();
  await expect.poll(() => renewals.length).toBe(1);
  const first = await token();
  await heading.click();
  await page.clock.fastForward('20:00');
  await page.waitForTimeout(300);
  expect(renewals).toHaveLength(1);
  await heading.click();
  await expect.poll(() => renewals.length).toBe(2);
  await expect.poll(token).not.toBe(first);
  expect(await page.evaluate(() => document.cookie)).toBe('');

  // The renewed session works, and signing out ends it for good.
  await page.reload();
  await expect(page.locator('nav[aria-label=Administration] a').first()).toBeAttached();
  if (isMobile) await exact(page, 'Toggle navigation').click();
  await exact(page, 'Sign Out').click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  expect((await page.context().cookies()).filter(cookie => cookie.name.startsWith('ts_'))).toEqual([]);
});
