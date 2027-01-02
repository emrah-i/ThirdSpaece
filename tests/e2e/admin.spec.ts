import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
import { newEvent } from '../../src/admin/editor';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { contrast } from './contrast';

const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
/** The preview only keeps links that open other sites in a new tab. */
const staysInside = 'a[href]:not([href^="https://"][target="_blank"])';
const more = (page: Page) => page.getByRole('button', { name: /^More actions for / });

async function choose(page: Page, action: string) {
  await more(page).click();
  await page.locator('.admin-options:popover-open').getByText(action, { exact: true }).click();
}

/** Removing a movable item asks for a second click in the same place. */
async function removeItem(page: Page, name: string) {
  await page.getByRole('button', { name: 'Remove ' + name, exact: true }).click();
  await page.getByRole('button', { name: 'Confirm removing ' + name, exact: true }).click();
}

async function setTimes(scope: Page | Locator, date: string, start: string, end: string) {
  if (date) await scope.getByLabel('Date', { exact: true }).fill(date);
  await scope.getByLabel('Start Time').fill(start);
  await scope.getByLabel('End Time').fill(end);
}

const modal = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
async function answer(page: Page, title: string, action: string) {
  await modal(page, title).getByRole('button', { name: action, exact: true }).click();
  await expect(modal(page, title)).toHaveCount(0);
}
const directoryTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Directory sections' }).getByRole('link', { name, exact: true });

async function verify(page: Page) {
  await page.getByLabel('Verification code').fill('012 345');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
}

test('first login requires enrollment and blocks access until a valid code', async ({ page }) => {
  await page.goto('/admin/hosts');
  await page.getByLabel('Email address').fill('setup@example.test');
  await page.getByLabel('Password').fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByAltText('Authenticator setup QR code')).toBeVisible();
  await page.getByText('Enter a setup key instead').click();
  await expect(page.getByText('TESTONLY')).toBeVisible();
  expect((await page.request.get('/api/admin/workspace')).status()).toBe(401);
  expect((await page.request.get('/admin/hosts', { maxRedirects: 0 })).status()).toBe(302);
  await page.getByLabel('Verification code').fill('999999');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid or expired');
  const submission = page.waitForRequest(req => req.url().endsWith('/api/admin/mfa/verify'));
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Directory' })).toBeVisible();
  await expect(directoryTab(page, 'Hosts')).toHaveAttribute('aria-current', 'page');
  expect((await page.context().cookies()).some(c => c.name === 'ts_mfa')).toBe(false);
  const replay = await page.request.post('/api/admin/mfa/verify', {
    headers: { origin: new URL(page.url()).origin }, data: (await submission).postDataJSON(),
  });
  expect(replay.status()).toBe(401);
});

test('admin portal protects drafts and supports the full event lifecycle', async ({ page, request, isMobile, browserName }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  expect((await request.get('/api/admin/workspace')).status()).toBe(401);
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('/admin');
  const res = await page.goto('/admin');
  expect(res?.headers()['x-robots-tag']).toContain('noindex');
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Upcoming Events' })).toBeVisible();
  await expect(page.locator('.admin-stats span')).toHaveText(['Upcoming Events', 'Scheduled Events', 'Scheduled Posts', 'Recent PostsLast 30 days']);
  const all = link(page, 'All Events');
  await expect(all).toHaveAttribute('href', '/admin/events');
  await expect(all).toHaveCSS('color', 'rgb(248, 249, 252)');
  await expect(all.locator('.icon')).toHaveCSS('color', 'rgb(38, 159, 255)');
  if (!isMobile) {
    await expect(all.locator('.link-label')).toHaveCSS('background-size', '0% 2px');
    await all.hover();
    await expect(all.locator('.link-label')).toHaveCSS('background-size', '100% 2px');
  }
  const stats = page.locator('.admin-stats a');
  expect(await stats.evaluateAll(cards => cards.map(card => card.getAttribute('href'))))
    .toEqual(['/admin/events?status=upcoming', '/admin/events?status=scheduled', '/admin/social?status=Scheduled', '/admin/social']);
  for (const card of await stats.all()) {
    await expect(card).toHaveCSS('background-color', 'rgb(29, 32, 37)');
    expect(await contrast(card, 'border-top-color', page.locator('.admin'), 'background-color')).toBeGreaterThan(2.8);
    await expect(card).toHaveCSS('background-image', 'none');
    const { height } = (await card.boundingBox())!;
    expect(height).toBeGreaterThanOrEqual(44);
    expect(height).toBeLessThan(80);
  }
  await link(page, 'New Event').click({ timeout: 5000 });
  await expect(page.locator('main h1:visible, main h2:visible')).toHaveText([
    'New Event',
    'Event Information',
    'Date and Time',
    'Location',
    'Hosts',
    'Vendors',
    'Collaborators',
    'Speakers',
    'Agenda',
    'Calendar Alerts',
    'Event Photos',
  ]);
  await page.getByLabel('Event title').fill('Coffee and conversation');
  const expectations = page.getByLabel('What to Expect');
  await expectations.fill('Start with introductions.');
  await link(page, 'Preview').click();
  const frame = page.frameLocator('iframe[title="Event layout"]');
  const preview = frame.locator('body');
  await expect(preview).toContainText('Date to be announced');
  await expect(preview).toContainText('No vendors for this event');
  await expect(preview).toContainText('No collaborators for this event');
  await expect(frame.getByRole('button', { name: 'Share Event' })).toBeDisabled();
  await expect(frame.locator('.event-detail')).toHaveCSS('display', isMobile ? 'flex' : 'grid');
  await button('Mobile').click();
  await expect(frame.locator('.event-detail')).toHaveCSS('display', 'flex');
  await button('Desktop').click();
  await expect(frame.locator('.event-detail')).toHaveCSS('display', 'grid');
  await expect(page).toHaveURL(/\/preview\?.*device=desktop/);
  await page.goBack();
  await expect(page.locator('dialog.event-preview')).toHaveCount(0);
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee and conversation');
  await page.goForward();
  await expect(button('Desktop')).toHaveAttribute('aria-pressed','true');
  await button('Close preview').click();
  // The session expires after the first save, so the next one updates the same draft.
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at/);
  await page.context().clearCookies();
  await page.getByLabel('Short summary').fill('Come join us');
  const unlock = page.getByRole('dialog', { name: 'Session expired' });
  await unlock.getByLabel('Email address').fill('editor@example.test');
  await unlock.getByLabel('Password', { exact: true }).fill('fixture-only');
  await unlock.getByRole('button', { name: 'Sign In', exact: true }).click();
  await verify(page);
  await expect(unlock).toHaveCount(0);
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee and conversation');
  await page.getByLabel('Description', { exact: true }).fill('Meet your neighbors.');
  await page.getByLabel('Upload Image').setInputFiles('public/images/coffee-meetup-560.webp');
  await expect
    .poll(() => page.getByAltText('Event poster').evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await setTimes(page, '2030-05-15', '10:00', '12:00');
  for (const kind of ['venue', 'host', 'vendor', 'collaborator', 'speaker']) {
    await link(page, 'Add New ' + kind[0].toUpperCase() + kind.slice(1)).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('New ' + kind[0].toUpperCase() + kind.slice(1));
    await dialog.getByLabel(kind === 'venue' ? 'Venue Name' : 'Name', { exact: true }).fill('Example ' + kind);
    if (kind === 'speaker') {
      await dialog.getByLabel('Biography').fill('Local coffee roaster and café owner.');
      await button('Save and Attach').click();
      await expect(dialog.getByRole('alert')).toHaveText('Upload a portrait.');
      await dialog.getByLabel('Upload Image').setInputFiles('public/images/coffee-meetup-560.webp');
      await expect(dialog.getByAltText('Portrait', { exact: true })).toBeVisible();
    }
    await button('Save and Attach').click();
    await expect(dialog).toHaveCount(0);
  }
  await page.getByLabel('Role for Example collaborator').fill('Videographer');
  await page.getByLabel('Location visibility').selectOption('custom');
  await page.getByLabel('Public location label').fill('Arlington');
  await button('Add Activity').click();
  await page.getByLabel('Activity', { exact: true }).fill('Check in');
  await button('15 Minutes Before').click();
  await expect(page.getByRole('main')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button('Exit').click();
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await page.getByRole('link', { name: /^Preview / }).click();
  await expect(preview.getByRole('heading', { name: 'Coffee and conversation' })).toBeVisible();
  await expect(preview.locator(staysInside)).toHaveCount(0);
  await expect(preview).toContainText('Arlington');
  await expect(preview).not.toContainText('Example venue');
  await expect(preview).toContainText('Check in');
  await expect(preview).toContainText('Example collaborator (Videographer)');
  await expect(preview).toContainText('Start with introductions.');
  await page.keyboard.press('Escape');
  await page.locator('a.admin-name').click();
  await expect(expectations).toHaveValue('Start with introductions.');
  await expectations.fill('');
  await button('Exit').click();
  await page.locator('a.admin-name').click();
  await expect(expectations).toHaveValue('');
  await expectations.fill('Start with introductions.');
  await expect(page.getByLabel('Public location label')).toHaveValue('Arlington');
  await expect(button('Remove 15 minutes before')).toBeVisible();
  for (const kind of ['host', 'vendor', 'collaborator', 'speaker']) await expect(button('Remove Example ' + kind)).toBeVisible();
  await expect(button('Publish')).toHaveCSS('color', 'rgb(74, 227, 167)');
  const fill = (name: string) => button(name).evaluate(el => getComputedStyle(el).backgroundColor);
  expect(await fill('Publish')).toBe(await fill('Schedule'));
  await expect(page.getByRole('group', { name: 'Event actions' }).getByRole('button', { name: 'Publish', exact: true })).toBeVisible();
  // Only the way out stays at the top. Save is last in the toolbar, and Publish sits beside Schedule.
  await expect(page.locator('.admin-topbar').getByRole('button')).toHaveText(['Exit']);
  await expect(page.locator('.admin-save').getByRole('button')).toHaveText(['Save as Template', 'Schedule', 'Publish', 'Save Event']);
  if (!isMobile) {
    const [schedule, publish] = [(await button('Schedule').boundingBox())!, (await button('Publish').boundingBox())!];
    expect(publish.x).toBeGreaterThan(schedule.x + schedule.width);
    expect(publish.y).toBe(schedule.y);
    expect(publish.height).toBe(schedule.height);
    expect(publish.x - schedule.x - schedule.width).toBeLessThan(3);
  }
  await button('Publish').click();
  await expect(modal(page, 'Publish Event')).toContainText('This event will appear on the public calendar now.');
  await answer(page, 'Publish Event', 'Cancel');
  await expect(button('Save Event')).toBeVisible();
  await button('Publish').click();
  await answer(page, 'Publish Event', 'Publish');
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  await more(page).click();
  await button('QR Code').click();
  await expect(page.getByRole('link', {name:'Download SVG'})).toHaveAttribute('href', /^data:image\/svg\+xml/);
  const pixels = await page.getByAltText('Event QR code').evaluate(async (img:HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 300;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img,0,0,300,300);
    return Array.from(ctx.getImageData(0,0,300,300).data);
  });
  expect(jsQR(new Uint8ClampedArray(pixels),300,300)?.data)
    .toBe(new URL(page.url()).origin + '/events/coffee-and-conversation-afe239');
  await button('Close').click();
  await page.getByRole('link', { name: /^Preview / }).click();
  await expect(preview.getByRole('heading', { name: 'Coffee and conversation' })).toBeVisible();
  await expect(preview.locator(staysInside)).toHaveCount(0);
  await expect(preview).toContainText('Arlington');
  await expect(preview).not.toContainText('Example venue');
  await expect(preview).toContainText('Check in');
  await expect(preview).toContainText('Example collaborator (Videographer)');
  await expect(preview).toContainText('Start with introductions.');
  await page.keyboard.press('Escape');
  if (isMobile) await button('Toggle navigation').click();
  await link(page, 'Dashboard').click();
  await expect(page.getByRole('heading', {name:'Featured Events'})).toBeVisible();
  await page.getByLabel('Position 1').click();
  await page.getByRole('option').nth(1).click();
  await expect(page.locator('.feature-save')).toHaveText('Saved');
  await expect.poll(async () => (await (await page.request.get('/api/admin/workspace')).json()).featured.length).toBe(1);
  if (isMobile) await button('Toggle navigation').click();
  await link(page, 'Directory').click();
  await expect(directoryTab(page, 'Hosts')).toHaveAttribute('aria-current', 'page');
  await expect(button('Delete')).toBeDisabled();
  await expect(button('Delete')).toHaveCSS('background-color', 'rgb(255, 77, 79)');
  await page.locator('a.admin-name').click();
  await expect(page.getByRole('dialog')).toContainText('Changes apply to Coffee and conversation.');
  await page.getByLabel('Name', { exact: true }).fill('Coffee club');
  await button('Save Host').click();
  await expect(page.getByRole('heading', { name: 'Coffee club' })).toBeVisible();
  if (isMobile) await button('Toggle navigation').click();
  await link(page, 'Events').click();
  // An event can be kept as a template from its menu, without its dates or registration link.
  await choose(page, 'Save as Template');
  await expect(modal(page, 'Save as Template').getByLabel('Template Name')).toHaveValue('Coffee and conversation');
  await modal(page, 'Save as Template').getByLabel('Template Name').fill('Coffee series');
  await answer(page, 'Save as Template', 'Save Template');
  await expect(page.getByText('Saved “Coffee series” to Templates.')).toBeVisible();
  if (isMobile) await button('Toggle navigation').click();
  await link(page, 'Templates').click();
  await link(page, 'Coffee series').click();
  await expect(button('Remove Coffee club')).toBeVisible();
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee and conversation');
  await expect(expectations).toHaveValue('Start with introductions.');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Registration URL')).toHaveValue('');
  await button('Exit').click();
  await expect(page.getByRole('heading', { name: 'Templates' })).toBeVisible();
  if (isMobile) await button('Toggle navigation').click();
  await link(page, 'Events').click();
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  await page.locator('a.admin-name').click();
  const title = page.getByLabel('Event title');
  await title.fill('Private changes');
  const editing = page.url();
  await page.goBack();
  await answer(page, 'Discard Changes', 'Keep Editing');
  await expect(page).toHaveURL(editing);
  await expect(title).toHaveValue('Private changes');
  // Going back again while the question is open replaces it, and still leads back to the editor.
  await page.goBack();
  await expect(modal(page, 'Discard Changes')).toBeVisible();
  await page.goBack();
  await expect(modal(page, 'Discard Changes')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal(page, 'Discard Changes')).toHaveCount(0);
  await expect(page).toHaveURL(editing);
  await button('Cancel').click();
  await expect(modal(page, 'Discard Changes')).toContainText('Discard unsaved changes');
  await page.keyboard.press('Escape');
  await expect(modal(page, 'Discard Changes')).toHaveCount(0);
  // WebKit does not focus a clicked button, so there is no focus to return.
  if (browserName !== 'webkit') await expect(button('Cancel')).toBeFocused();
  await expect(title).toHaveValue('Private changes');
  // The main actions stay in view at the end of the form. The other actions are centered, with Save at the right edge.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(button('Save Changes')).toBeInViewport({ ratio: 1 });
  await expect(button('Cancel')).toBeInViewport({ ratio: 1 });
  const bar = (await page.locator('.admin-save').boundingBox())!;
  const group = (await page.getByRole('group', { name: 'Event actions' }).boundingBox())!;
  expect(Math.abs(bar.x + bar.width / 2 - group.x - group.width / 2)).toBeLessThan(1);
  const save = (await button('Save Changes').boundingBox())!;
  expect(Math.abs(bar.x + bar.width - save.x - save.width)).toBeLessThan(1);
  if (isMobile) expect(save.y).toBeGreaterThanOrEqual(group.y + group.height);
  else {
    expect(save.x).toBeGreaterThan(group.x + group.width);
    expect(Math.abs(save.y + save.height / 2 - group.y - group.height / 2)).toBeLessThan(1);
  }
  const exit = (await button('Cancel').boundingBox())!;
  expect(Math.abs(bar.x + bar.width - exit.x - exit.width)).toBeLessThan(1);
  await title.fill('Coffee and conversation');
  // Without unsaved changes, Cancel becomes Exit and leaves right away.
  await expect(button('Cancel')).toHaveCount(0);
  await button('Exit').click();
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  await expect(modal(page, 'Discard Changes')).toHaveCount(0);
  await page.locator('a.admin-name').click();
  // A gray button like its neighbors, with the same red text as Delete in the event menu.
  await expect(button('Unpublish')).toHaveCSS('color', 'rgb(255, 77, 79)');
  await expect(button('Unpublish')).toHaveCSS('background-color', 'rgb(71, 79, 91)');
  await button('Unpublish').click();
  await answer(page, 'Unpublish Event', 'Unpublish');
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await more(page).click();
  await button('Delete').click();
  await expect(page.getByRole('dialog')).toContainText('Coffee and conversation');
  await page.keyboard.press('Escape');
  await expect(more(page)).toBeFocused();
  await more(page).click();
  await button('Delete').click();
  await button('Delete Permanently').click();
  await expect(page.getByText('No matching events.')).toBeVisible();
  if (isMobile) await button('Toggle navigation').click();
  await button('Sign Out').click();
  await expect(button('Sign In')).toBeVisible();
  expect(errors).toEqual([]);
});

test('directory entries hold several social links', async ({ page, isMobile }) => {
  await page.goto('/admin/vendors');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await expect(link(page, 'New Vendor').or(link(page, 'New Vendor'))).toBeVisible();
  const dialog = page.getByRole('dialog');
  const add = dialog.getByRole('button', { name: 'Add Social Media' });
  const rows = dialog.locator('.admin-social');
  const remove = (n: number) => dialog.getByRole('button', { name: 'Remove social media ' + n, exact: true });
  const take = async (n: number) => {
    await remove(n).click();
    const confirm = dialog.getByRole('button', { name: 'Confirm removing social media ' + n, exact: true });
    const [yes, no] = [(await confirm.boundingBox())!, (await dialog.getByRole('button', { name: 'Keep social media ' + n, exact: true }).boundingBox())!];
    expect([no.y, no.height]).toEqual([yes.y, yes.height]);
    await confirm.click();
  };
  const enter = async (n: number, platform: string, url: string) => {
    await rows.nth(n).getByLabel('Platform').selectOption(platform);
    await rows.nth(n).getByLabel('Link', { exact: true }).fill(url);
  };
  for (const [kind, label] of [['hosts', 'host'], ['collaborators', 'collaborator'], ['venues', 'venue'], ['speakers', 'speaker']]) {
    await page.goto('/admin/' + kind + '/new');
    await expect(dialog.getByRole('region', { name: 'Social media' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save ' + label })).toBeVisible();
  }

  await page.goto('/admin/vendors/new');
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveCSS('background-color', 'rgb(11, 12, 14)');
  await dialog.getByLabel('Name', { exact: true }).fill('Daybreak');
  // Fields in dialogs look the same as fields on pages.
  await dialog.getByRole('heading').first().click();
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveCSS('border-color', 'rgb(98, 107, 120)');
  await expect(rows).toHaveCount(0);
  for (let i = 0; i < 3; i++) await add.click();
  await expect(rows.nth(2).getByLabel('Platform')).toBeFocused();
  await enter(0, 'Instagram', 'https://www.instagram.com/daybreak');
  await enter(1, 'TikTok', 'https://www.tiktok.com/@daybreak');
  await enter(2, 'Website', 'http://daybreak.example');
  const platform = (await rows.first().getByLabel('Platform').boundingBox())!;
  const url = (await rows.first().getByLabel('Link', { exact: true }).boundingBox())!;
  const cross = (await remove(1).boundingBox())!;
  expect(url.x).toBeGreaterThan(platform.x + platform.width);
  expect(cross.x).toBeGreaterThan(url.x + url.width);
  expect(Math.abs(cross.y + cross.height / 2 - url.y - url.height / 2)).toBeLessThan(2);
  const save = dialog.getByRole('button', { name: 'Save Vendor' });
  await save.click();
  await expect(rows.nth(2).getByLabel('Link', { exact: true })).toBeFocused();
  await enter(2, 'Website', 'https://daybreak.example');
  await dialog.getByLabel('Short Description').fill('Small-batch coffee for early risers.');
  await take(2);
  await expect(remove(2)).toBeFocused();
  await expect(rows.nth(1).getByLabel('Platform')).toHaveValue('website');
  await expect(rows.nth(1).getByLabel('Link', { exact: true })).toHaveValue('https://daybreak.example');
  await save.click();
  await expect(dialog).toHaveCount(0);

  // Closing without saving leaves the entry as it was.
  await link(page, 'Daybreak').click();
  await expect(rows).toHaveCount(2);
  await enter(0, 'X', 'https://x.com/changed');
  await take(2);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await link(page, 'Daybreak').click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first().getByLabel('Platform')).toHaveValue('instagram');
  await expect(rows.first().getByLabel('Link', { exact: true })).toHaveValue('https://www.instagram.com/daybreak');
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.goto('/admin/events/new');
  await page.getByLabel('Event title').fill('Coffee');
  await page.getByLabel('Choose a Vendor').selectOption({ label: 'Daybreak' });
  await link(page, 'Preview').click();
  const preview = page.frameLocator('iframe');
  const vendor = preview.getByRole('button', { name: 'Daybreak' });
  const profile = preview.getByRole('dialog', { name: 'Daybreak' });
  await vendor.click();
  await expect(profile.locator('.profile-bio')).toHaveText('Small-batch coffee for early risers.');
  await expect(profile.getByRole('status')).toHaveText('Past events loaded');
  await expect(profile.locator('.profile-role')).toHaveCount(0);
  await expect(profile.locator('.profile-links a')).toHaveText(['Instagram', 'Website']);
  await expect(preview.locator(staysInside)).toHaveCount(0);
  // Escape closes the profile and leaves the preview open.
  await page.keyboard.press('Escape');
  await expect(profile).toHaveCount(0);
  await expect(vendor).toBeFocused();
  await expect(page.locator('iframe')).toBeVisible();
  await page.context().route('https://www.instagram.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Instagram' }));
  await vendor.click();
  const opened = page.waitForEvent('popup');
  await profile.getByRole('link', { name: 'Instagram' }).click();
  await expect(await opened).toHaveURL('https://www.instagram.com/daybreak');
  await (await opened).close();
  await expect(page.locator('iframe')).toBeVisible();
  await profile.getByRole('button', { name: 'Close profile' }).click();
  await expect(profile).toHaveCount(0);
  if (!isMobile) {
    // Hovering opens the menu, as on the public page.
    await preview.getByRole('heading', { level: 1 }).hover();
    await vendor.hover();
    await expect(preview.locator('.event-options.open a')).toHaveText(['Instagram', 'Website']);
    await preview.getByRole('heading', { level: 1 }).hover();
    await expect(preview.locator('.event-options.open')).toHaveCount(0);
    // The poster downloads from the preview at full size. An unsaved event names the file by its title.
    const download = page.waitForEvent('download');
    await preview.getByRole('button', { name: 'Download Poster' }).click();
    const poster = await download;
    expect(poster.suggestedFilename()).toBe('coffee.png');
    const png = await readFile(await poster.path());
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350]);
  }
  await page.getByRole('button', { name: 'Close preview' }).click();
  await expect(page).toHaveURL(/\/edit$/);

  await page.goto('/admin/vendors');
  await link(page, 'Daybreak').click();
  await take(2);
  await take(1);
  await expect(add).toBeFocused();
  for (let i = 0; i < 10; i++) await add.click();
  await expect(add).toBeDisabled();
  for (let i = 0; i < 10; i++) await take(1);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await link(page, 'Daybreak').click();
  await expect(rows).toHaveCount(0);
});

test('collaborator roles follow the person when reordered and clear on removal', async ({ page }) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await page.getByLabel('Event title').fill('Community night');
  for (const name of ['Alex', 'Jamie']) {
    await link(page, 'Add New Collaborator').click();
    await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Save and Attach' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByLabel('Role for Alex').fill('Video');
  await page.getByRole('button', { name: 'Move Alex down' }).click();
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await page.locator('a.admin-name').click();
  const roles = page.getByLabel(/^Role for /);
  await expect(roles.first()).toHaveAccessibleName('Role for Jamie');
  await expect(roles.first()).toHaveValue('');
  await expect(roles.last()).toHaveValue('Video');
  await removeItem(page, 'Alex');
  await page.getByLabel('Collaborators').selectOption({ label: 'Alex' });
  await expect(page.getByLabel('Role for Alex')).toHaveValue('');
});

test('rejects a bad password and omits password management', async ({ page, isMobile }) => {
  await page.goto('/admin');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('wrong');
  await button('Sign In').click();
  await expect(page.getByRole('alert')).toContainText('Check your email and password');
  await expect(page.getByRole('heading')).toHaveText('Admin Sign In');
  await expect(page.getByText(/forgot password/i)).toHaveCount(0);
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  if (isMobile) await button('Toggle navigation').click();
  await expect(button('Sign Out')).toBeVisible();
  const signOut = (await button('Sign Out').boundingBox())!;
  const lastLink = (await page.locator('.admin nav a').last().boundingBox())!;
  if (isMobile) expect(signOut.y).toBeGreaterThan(lastLink.y + lastLink.height);
  else expect(page.viewportSize()!.height - signOut.y - signOut.height).toBeLessThanOrEqual(40);
  await expect(button('Account')).toHaveCount(0);
  await expect(page.getByText(/change password/i)).toHaveCount(0);
});

test('protected deep links, skeletons, history and past draft archiving', async ({ page, isMobile, request, browserName }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const path of [
    '',
    '/events',
    '/events/archived',
    '/events/example/edit',
    '/hosts',
    '/vendors',
    '/collaborators',
    '/venues',
    '/speakers',
  ]) {
    const res = await request.get('/admin' + path, { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toMatch(/^\/admin\/login/);
  }
  await page.goto('/admin/events/new');
  await expect(page).toHaveURL(/\/admin\/login\?next=/);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/admin/workspace',
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 }
  );
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await expect(page.locator('.admin-skeleton .admin-editor')).toBeVisible();
  release();
  await expect(page).toHaveURL(/\/admin\/events\/new$/);
  await page.getByLabel('Event title').fill('Old meetup');
  await setTimes(page, '2020-05-15', '10:00', '11:00');
  await button('Exit').click();
  await expect(more(page)).toBeVisible();
  await more(page).click();
  await expect(button('Archive')).toBeVisible();
  await expect(button('Delete')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('a.admin-name').click();
  await expect(page).toHaveURL(/\/events\/[^/]+\/edit$/);
  await page.reload();
  await expect(page.getByLabel('Event title')).toHaveValue('Old meetup');
  await page.goBack();
  await expect(more(page)).toBeVisible();
  await page.goForward();
  await expect(page.getByLabel('Event title')).toHaveValue('Old meetup');
  const id = page.url().split('/').at(-2);
  const response = await page.request.delete('/api/admin/events/' + id, {
    headers: { origin: new URL(page.url()).origin },
  });
  expect(response.status()).toBe(409);
  await button('Exit').click();
  await more(page).click();
  await button('Archive').click();
  await button('Cancel').click();
  await more(page).click();
  await button('Archive').click();
  await page.route(
    '**/api/admin/events/*/archive',
    (route) => route.fulfill({ status: 409, json: { message: 'Try again.' } }),
    { times: 1 }
  );
  await button('Archive Event').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Try again.');
  await button('Archive Event').click();
  await expect(more(page)).toHaveCount(0);
  const navigate = async (name: string) => {
    if (isMobile) await button('Toggle navigation').click();
    await (name === 'Sign Out' ? button(name) : link(page, name)).click();
  };
  await link(page, 'Archived').click();
  await expect(page).toHaveURL(/\/admin\/events\/archived$/);
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  await expect(link(page, 'Archived')).toHaveAttribute('aria-current', 'page');
  await expect(link(page, 'Active')).not.toHaveAttribute('aria-current');
  const selected = page.locator('.admin nav a[aria-current=page]');
  await expect(selected).toHaveText('Events');
  await expect(selected).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(selected).toHaveCSS('background-color', /^rgb\((38, 159|56, 168), 255\)$/);
  const status = page.getByLabel('Event status');
  await expect(status).toHaveValue('Archived');
  await page.getByLabel('Search', { exact: true }).fill('old');
  await status.selectOption('Draft');
  await expect(page).toHaveURL('/admin/events?q=old&status=draft');
  await expect(link(page, 'Active')).toHaveAttribute('aria-current', 'page');
  await expect(status).toHaveValue('Draft');
  await expect(page.getByText('No matching events.')).toBeVisible();
  await status.selectOption('Archived');
  await expect(page).toHaveURL('/admin/events/archived?q=old');
  await expect(status).toHaveValue('Archived');
  await page.getByLabel('Search', { exact: true }).fill('');
  await expect(page.locator('.admin-events .admin-status')).toHaveText('Archived');
  await expect(page.locator('.admin-events .admin-tools > .admin-secondary')).toHaveText(['Attendance']);
  const act = async (action: string) => {
    await more(page).click();
    await expect(page.locator('.admin-options:popover-open').locator('button,a')).toHaveText(['Restore', 'Delete']);
    await button(action).click();
  };
  for (const action of ['Restore', 'Delete']) {
    await act(action);
    await answer(page, action + ' Event', 'Cancel');
    await expect(more(page)).toBeFocused();
  }
  // The event page opens in a modal over the list.
  const archived = modal(page, 'Archived Event');
  const row = button('Old meetup');
  for (const leave of ['X', 'Escape', 'Escape in the page']) {
    await row.click();
    await expect(archived.locator('.admin-dialog-body')).toHaveText('');
    const detail = page.frameLocator('iframe[title="Event layout"]');
    await expect(detail.getByRole('heading', { name: 'Old meetup' })).toBeVisible();
    await expect(detail.locator('.event-detail-panel').first()).toContainText('May 15, 2020');
    await expect(detail.locator(staysInside)).toHaveCount(0);
    const box = (await archived.boundingBox())!;
    const view = page.viewportSize()!;
    expect(box.width).toBeLessThanOrEqual(Math.min(960, view.width - 24));
    expect(box.height).toBeLessThan(view.height * .9);
    expect(await detail.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (leave === 'X') await button('Close').click();
    else {
      if (leave !== 'Escape') await detail.locator('body').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('Escape');
    }
    await expect(archived).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/events\/archived$/);
    if (browserName !== 'webkit') await expect(row).toBeFocused();
  }
  await act('Restore');
  await button('Restore Event').click();
  await expect(more(page)).toHaveCount(0);
  await navigate('Events');
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await more(page).click();
  await button('Archive').click();
  await button('Archive Event').click();
  await expect(more(page)).toHaveCount(0);
  await link(page, 'Archived').click();
  await act('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Permanently' }).click();
  await expect(page.getByText('No matching events.')).toBeVisible();
  await page.goto('/admin/login?next=https://example.org/');
  await expect(page).toHaveURL(/\/admin$/);
  await navigate('Sign Out');
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test('Vite also protects nested pages and resumes the requested directory', async ({ page }, info) => {
  const base = info.config.metadata.viteURL as string;
  await page.goto(base + '/admin/venues');
  await expect(page).toHaveURL(/\/admin\/login\?next=/);
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await verify(page);
  await expect(directoryTab(page, 'Venues')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(directoryTab(page, 'Venues')).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(base + '/admin/venues');
});

test('an event opened right after saving shows its new status', async ({ page }) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await verify(page);
  await page.getByLabel('Event title').fill('Quick look');
  await page.getByLabel('Description', { exact: true }).fill('Join us.');
  await page.getByLabel('Location or online label').fill('Library');
  await setTimes(page, '2030-05-15', '10:00', '12:00');
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at/);
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await page.getByLabel(/Publish Date and Time/).fill('2030-05-13T09:00');
  // Hold back the refreshed list so the old row is still on screen.
  await page.route('**/api/admin/workspace', async route => {
    await new Promise(resolve => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.getByRole('button', { name: 'Confirm Schedule', exact: true }).click();
  await page.locator('a.admin-name').click();
  await expect(page.getByRole('button', { name: 'Publish Now', exact: true })).toBeVisible();
});

test('drafts debounce, recover a lost response and preserve newer changes', async ({page}) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', {name: 'Sign In'}).click();
  await verify(page);
  const summary = page.getByLabel('Short summary');
  await expect(summary).toBeVisible();
  const writes: {write_id:string; title:string; summary:string}[] = [];
  await page.route('**/api/admin/events', async route => {
    writes.push(route.request().postDataJSON());
    const response = await route.fetch();
    if (writes.length === 1) return route.abort();
    await route.fulfill({response});
  });
  await summary.fill('Meet');
  await summary.fill('Meet our neighbors');
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', {name: 'Retry'}).click();
  await expect(page).toHaveURL(/\/admin\/events\/[^/]+\/edit$/);
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at [0-9]+:[0-9]{2} [AP]M$/);
  expect(writes).toHaveLength(2);
  expect(writes[0]).toMatchObject({title:'Untitled event',summary:'Meet our neighbors'});
  expect(writes[1]).toEqual(writes[0]);
  await page.getByLabel('Event title').fill('Coffee together');
  await page.getByRole('button', {name:'Exit'}).click();
  await expect(page.locator('.admin-status')).toHaveText(['Draft']);
  await expect(page.locator('.admin-name')).toHaveText('Coffee together');
  await page.reload();
  await page.locator('a.admin-name').click();
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at [0-9]+:[0-9]{2} [AP]M$/);
  await expect(summary).toHaveValue('Meet our neighbors');
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee together');
  await page.route('**/api/admin/events', route => route.fulfill({status:409,json:{message:'Event changed. Reload before saving.'}}));
  await summary.fill('My unsaved edit');
  await page.getByRole('button', {name:'Exit'}).click();
  await answer(page, 'Discard Changes', 'Keep Editing');
  await expect(page.getByText(/Event changed/)).toBeVisible();
  await expect(summary).toHaveValue('My unsaved edit');
});

test('Done waits for the in-flight draft and saves the last edit without duplicating it', async ({ page }) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', {exact:true}).fill('fixture-only');
  await page.getByRole('button', {name:'Sign In'}).click();
  await verify(page);
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const titles: string[] = [];
  await page.route('**/api/admin/events', async route => {
    titles.push(route.request().postDataJSON().title);
    if (titles.length === 1) await hold;
    await route.continue();
  });
  const title = page.getByLabel('Event title');
  await title.fill('First revision');
  await expect.poll(() => titles).toEqual(['First revision']);
  await title.fill('Second revision');
  await page.getByRole('button', {name:'Exit'}).click();
  release();
  await expect(page.locator('.admin-name')).toHaveText(['Second revision']);
  expect(titles).toEqual(['First revision','Second revision']);
});

test('scheduled events autosave valid edits until publication and support rescheduling and cancellation', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await page.getByLabel('Event title').fill('Scheduled meetup');
  await page.getByLabel('Description', { exact: true }).fill('Join us.');
  await page.getByLabel('Location or online label').fill('Library');
  await setTimes(page, '2030-05-15', '10:00', '12:00');
  await button('Schedule').click();
  const date = page.getByLabel(/Publish Date and Time/);
  await date.fill('2030-05-15T11:00');
  await button('Confirm Schedule').click();
  await expect(page.getByRole('dialog')).toContainText('before the event starts');
  await date.fill('2030-05-14T08:00');
  await button('Confirm Schedule').click();
  await expect(page.locator('.admin-status')).toHaveText('Scheduled');
  await expect(page.getByText(/Publishes May 14/)).toContainText('America/New_York');
  await more(page).click();
  await expect(button('QR Code')).toBeVisible();
  await expect(button('Copy Link')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('a.admin-name').click();
  await page.getByLabel('Description', { exact: true }).fill('');
  await expect(page.getByText(/last saved version/)).toBeVisible();
  await expect(page.locator('.draft-status')).toContainText('Couldn’t save');
  await page.getByLabel('Description', { exact: true }).fill('Join us tomorrow.');
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at [0-9]+:[0-9]{2} [AP]M$/);
  await button('Reschedule').click();
  await date.fill('2030-05-13T09:00');
  await button('Confirm Schedule').click();
  await expect(page.getByText(/Publishes May 13/)).toBeVisible();
  await page.locator('a.admin-name').click();
  await button('Cancel Schedule').click();
  await answer(page, 'Cancel Schedule', 'Cancel Schedule');
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await page.locator('a.admin-name').click();
  await button('Schedule').click();
  await date.fill('2030-05-13T09:00');
  await button('Confirm Schedule').click();
  await page.locator('a.admin-name').click();
  await button('Publish Now').click();
  await answer(page, 'Publish Now', 'Publish Now');
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  await more(page).click();
  await expect(page.getByRole('link', { name: 'View Event' })).toHaveAttribute('target', '_blank');
  await expect(button('Copy Link')).toBeVisible();
});

test('an event becomes Ongoing at its start and Past at its end', async ({ page }) => {
  await page.clock.install({ time: new Date('2030-05-15T13:58:00Z') });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const badge = page.locator('.admin-line .admin-status');
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await page.getByLabel('Event title').fill('Morning coffee');
  await page.getByLabel('Description', { exact: true }).fill('Join us.');
  await page.getByLabel('City', { exact: true }).fill('Pittsburgh');
  await setTimes(page, '2030-05-15', '10:00', '12:00');
  await button('Publish').click();
  await answer(page, 'Publish Event', 'Publish');
  await expect(badge).toHaveText('Upcoming');
  const tile = page.locator('.admin-line .admin-tile');
  // The same blue as the main buttons.
  await expect(tile).toHaveCSS('background-color', 'rgb(38, 159, 255)');
  await expect(badge).toHaveCSS('color', 'rgb(38, 159, 255)');
  await expect(tile).toHaveCSS('color', 'rgb(255, 255, 255)');
  const icon = () => tile.locator('path').first().getAttribute('d');
  const calendar = await icon();
  const [square, word, title, row] = (await Promise.all([tile, badge, page.locator('.admin-line .admin-name'), page.locator('.admin-line')].map(l => l.boundingBox()))).map(box => box!);
  expect(square.x - row.x).toBeLessThan(2);
  expect(word.x).toBeGreaterThan(square.x + square.width);
  expect(Math.abs(word.x - title.x)).toBeLessThan(2);
  expect(title.y - word.y - word.height).toBeLessThan(8);
  await page.clock.fastForward(121000);
  await expect(badge).toHaveText('Ongoing');
  expect(await icon()).not.toBe(calendar);
  // The word and the tile are exactly the same color, and both stand out from the card.
  const card = page.locator('.admin-list');
  const colors = new Set<string>();
  for (const tone of ['blue', 'green', 'purple', 'amber', 'red', 'gray']) {
    for (const part of [badge, tile]) await part.evaluate((el, name) => { el.dataset.tone = name; }, tone);
    const color = await tile.evaluate(el => getComputedStyle(el).backgroundColor);
    await expect(badge).toHaveCSS('color', color);
    if (tone === 'amber') expect(color).toBe('rgb(245, 158, 11)');
    colors.add(color);
    expect(await contrast(badge, 'color', card, 'background-color')).toBeGreaterThan(4.5);
  }
  expect(colors.size).toBe(6);

  // A running event stays on the dashboard, but the count matches the list it opens.
  const nav = async (name: string) => {
    if (!await link(page, name).isVisible()) await page.getByRole('button', { name: 'Toggle navigation' }).click();
    await link(page, name).click();
  };
  await nav('Dashboard');
  const upcoming = page.getByRole('region', { name: 'Upcoming Events' });
  await expect(upcoming.locator('.admin-status')).toHaveText('Ongoing');
  await expect(page.locator('.admin-stats a').first()).toHaveText('Upcoming Events0');
  await page.goto('/admin/events?status=ongoing');
  await expect(page.getByLabel('Status')).toHaveValue('Ongoing');
  await expect(link(page, 'Morning coffee')).toBeVisible();
  await page.getByLabel('Status').selectOption('Upcoming');
  await expect(link(page, 'Morning coffee')).toHaveCount(0);
  await page.getByLabel('Status').selectOption('All');
  await page.clock.fastForward(7200000);
  await expect(badge).toHaveText('Past');
});

test('directory images are uploaded, positioned and saved', async ({ page, isMobile }) => {
  await page.goto('/admin/vendors/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await verify(page);
  const dialog = page.getByRole('dialog');
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const image = dialog.getByAltText('Logo', { exact: true });
  const upload = (name: string) => dialog.getByLabel(name, { exact: true }).setInputFiles('public/images/workshop-560.webp');
  await dialog.getByLabel('Name', { exact: true }).fill('Daybreak');
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(dialog.locator('.poster-drop')).toHaveCSS('background-color', 'rgb(11, 12, 14)');
  // Fields, gray buttons and the dialog itself are easy to tell apart.
  const field = dialog.getByLabel('Short Description');
  expect(await contrast(field, 'border-top-color', field, 'background-color')).toBeGreaterThan(3);
  expect(await contrast(field, 'border-top-color', dialog, 'background-color')).toBeGreaterThan(3);
  expect(await contrast(button('Add Social Media'), 'background-color', dialog, 'background-color')).toBeGreaterThan(1.9);
  expect(await contrast(button('Add Social Media'), 'color', button('Add Social Media'), 'background-color')).toBeGreaterThan(4.5);
  await expect(dialog.locator('.poster-drop')).toHaveCSS('border-style', 'dashed');
  await expect(image).toHaveCount(0);
  await dialog.getByLabel('Upload Image').focus();
  await upload('Upload Image');
  // The result shows at once, beside three buttons and without a box. Adjusting it is optional.
  const area = dialog.getByRole('group', { name: 'Logo', exact: true });
  const adjust = button('Adjust Logo');
  const frame = dialog.locator('.crop-frame');
  await expect(image).toBeVisible();
  await expect(dialog.locator('.poster-drop')).toHaveCount(0);
  await expect(area).toHaveCSS('border-top-width', '0px');
  await expect(adjust).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.getByLabel('Zoom')).toHaveCount(0);
  await expect(dialog.getByLabel('Replace Logo')).toBeFocused();
  const box = (await frame.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(96);
  expect(Math.abs(box.width - box.height)).toBeLessThan(1);
  const whole = (await area.boundingBox())!;
  expect(whole.height).toBeLessThan(140);
  // The image is at the left edge, and the buttons end at the right one, across from its middle.
  expect(box.x).toBeCloseTo(whole.x, 0);
  const cross = (await button('Remove Logo').boundingBox())!;
  expect(cross.x + cross.width).toBeCloseTo(whole.x + whole.width, 0);
  expect(cross.y + cross.height / 2).toBeCloseTo(box.y + box.height / 2, 0);
  for (const control of [adjust, button('Remove Logo')]) {
    const place = (await control.boundingBox())!;
    expect(place.x).toBeGreaterThan(box.x + box.width);
    expect(place.y).toBeLessThan(box.y + box.height);
    expect(place.height).toBeCloseTo(44, 0);
  }
  await expect(image).toHaveCSS('object-fit', 'cover');
  await expect(image).toHaveCSS('object-position', '50% 50%');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  // The image moves only while its controls are open. Dragging right shows more of the left side of a wide photo.
  const drag = async () => {
    await frame.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await frame.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + 12, y + height / 2, { steps: 4 });
    await page.mouse.up();
  };
  const across = () => image.evaluate(img => parseInt(getComputedStyle(img).objectPosition));
  await drag();
  expect(await across()).toBe(50);
  await adjust.focus();
  await page.keyboard.press('Enter');
  await expect(adjust).toHaveAttribute('aria-expanded', 'true');
  expect((await area.boundingBox())!.height).toBeLessThan(260);
  // Zoom, the fit and Center share a line wherever they have room.
  const line = await Promise.all([dialog.getByLabel('Zoom'), button('Fill'), button('Center')].map(async control => { const b = (await control.boundingBox())!; return b.y + b.height / 2; }));
  if (!isMobile) expect(Math.max(...line) - Math.min(...line)).toBeLessThan(3);
  // They are below the image and end where the buttons do.
  const center = (await button('Center').boundingBox())!;
  // The dialog grows, so the image has moved.
  const now = (await frame.boundingBox())!;
  expect(center.y).toBeGreaterThan(now.y + now.height);
  expect(center.x + center.width).toBeCloseTo(whole.x + whole.width, 0);
  await drag();
  const dragged = await across();
  expect(dragged).toBeLessThan(50);
  const position = dialog.getByRole('application', { name: 'Position of the logo' });
  await expect(position).toHaveAccessibleDescription('Drag the image or use the arrow keys to move it.');
  await position.press('ArrowLeft');
  expect(await across()).toBeGreaterThan(dragged);
  await dialog.getByLabel('Zoom').fill('2');
  await expect(image).toHaveCSS('scale', '2');
  await button('Center').click();
  await expect(image).toHaveCSS('object-position', '50% 50%');
  await expect(image).toHaveCSS('scale', '1');
  await button('Full').click();
  await expect(button('Full')).toHaveAttribute('aria-pressed', 'true');
  await expect(image).toHaveCSS('object-fit', 'contain');
  await dialog.getByLabel('Zoom').fill('1.5');
  await position.press('ArrowUp');
  const saved = await image.evaluate(img => getComputedStyle(img).objectPosition);
  expect(saved).not.toBe('50% 50%');
  await button('Save Vendor').click();
  await expect(dialog).toHaveCount(0);

  await link(page, 'Daybreak').click();
  await expect(adjust).toHaveAttribute('aria-expanded', 'false');
  await expect(image).toHaveCSS('object-fit', 'contain');
  await expect(image).toHaveCSS('object-position', saved);
  await expect(image).toHaveCSS('scale', '1.5');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Another image starts over, and removing it leaves only the upload area.
  await upload('Replace Logo');
  await expect(image).toHaveCSS('object-fit', 'cover');
  await expect(image).toHaveCSS('object-position', '50% 50%');
  // Removing asks first, in place of the other buttons.
  await button('Remove Logo').click();
  await expect(image).toBeVisible();
  await expect(adjust).toHaveCount(0);
  const confirm = (await button('Confirm removing Logo').boundingBox())!;
  const keep = (await button('Keep Logo').boundingBox())!;
  expect(keep.x).toBeGreaterThan(confirm.x + confirm.width);
  expect([keep.y, keep.height]).toEqual([confirm.y, confirm.height]);
  await button('Keep Logo').click();
  await expect(adjust).toBeVisible();
  await expect(button('Remove Logo')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await button('Remove Logo').click();
  await button('Confirm removing Logo').click();
  await expect(image).toHaveCount(0);
  await expect(dialog.locator('.crop-frame')).toHaveCount(0);
  await expect(dialog.getByLabel('Upload Image')).toBeFocused();
});

test('a venue’s description and photo reach its event only with a public address', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await page.getByLabel('Event title').fill('Coffee');
  await link(page, 'Add New Venue').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Venue Name').fill('Community Hall');
  await dialog.getByLabel('City').fill('Arlington');
  await dialog.getByLabel('Short Description').fill('A bright room by the Metro.');
  await dialog.getByLabel('Upload Image').setInputFiles('public/images/workshop-560.webp');
  await expect(dialog.getByAltText('Photo', { exact: true })).toBeVisible();
  await button('Save and Attach').click();
  await expect(dialog).toHaveCount(0);
  await link(page, 'Preview').click();
  const preview = page.frameLocator('iframe');
  await preview.getByRole('button', { name: 'Community Hall' }).click();
  const profile = preview.getByRole('dialog', { name: 'Community Hall' });
  await expect(profile.locator('.profile-bio')).toHaveText('A bright room by the Metro.');
  await expect(profile.locator('.profile-role')).toHaveCount(0);
  await expect(profile.locator('header img')).toHaveAttribute('src', /^\/api\/media\//);
  await page.keyboard.press('Escape');
  await expect(profile).toHaveCount(0);
  // Chrome drops a second Escape that comes within milliseconds of the first, faster than anyone presses it.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.locator('iframe')).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await page.getByLabel('Location Visibility').selectOption('area');
  await link(page, 'Preview').click();
  await expect(preview.getByRole('heading', { name: 'Coffee', exact: true })).toBeVisible();
  await expect(preview.getByText('Community Hall')).toHaveCount(0);
});

test('publication switches an open editor to manual saving', async ({ page }) => {
  await page.clock.install({ time: new Date('2030-05-13T12:59:30Z') });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await page.getByLabel('Event title').fill('Publication test');
  await page.getByLabel('Description', { exact: true }).fill('Join us.');
  await page.getByLabel('City', { exact: true }).fill('Pittsburgh');
  await setTimes(page, '2030-05-15', '10:00', '12:00');
  await button('Schedule').click();
  await page.getByLabel(/Publish Date and Time/).fill('2030-05-13T09:00');
  await button('Confirm Schedule').click();
  await expect(page.locator('.admin-status')).toHaveText('Scheduled');
  await page.locator('a.admin-name').click();
  await expect(button('Reschedule')).toBeVisible();
  await expect(page.locator('.admin-topbar').getByRole('button')).toHaveText(['Exit']);
  await page.getByLabel('Short summary').fill('Still scheduled');
  await button('Save Event').click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  const [scheduled] = (await (await page.request.get('/api/admin/workspace')).json()).events;
  expect(scheduled).toMatchObject({ summary: 'Still scheduled', published: true, publish_at: '2030-05-13T13:00:00Z' });
  await expect(button('Publish Now')).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(button('Save Changes')).toBeVisible();
  const writes: unknown[] = [];
  page.on('request', req => { if (req.url().endsWith('/api/admin/events')) writes.push(req.postDataJSON()); });
  await page.getByLabel('Event title').fill('Manual update');
  await page.clock.fastForward(2000);
  await expect(page.getByText(/This event is live/)).toBeVisible();
  expect(writes).toHaveLength(0);
  await expect(button('Exit')).toHaveCount(0);
  await button('Save Changes').click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(button('Cancel')).toHaveCount(0);
  // A second save uses the new version.
  await page.getByLabel('Event title').fill('Second update');
  // The message outlasts new edits and leaves on its own after eight seconds.
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await page.clock.fastForward(8500);
  await expect(page.getByText('Changes saved.')).toHaveCount(0);
  await button('Save Changes').click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await button('Exit').click();
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  await expect(link(page, 'Second update')).toBeVisible();
  expect(writes).toMatchObject(['Manual update', 'Second update'].map(title => ({ title, published: true, publish_at: null })));
});

test('area privacy, poster crop, event photos, templates and preview tabs',async({page,isMobile})=>{
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password',{exact:true}).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  await page.getByLabel('Event title').fill('Summer picnic');
  await page.getByLabel('Location or online label').fill('Private hall');
  await page.getByLabel('Street address').fill('Secret street');
  await page.getByLabel('Region',{exact:true}).fill('Northern Virginia');
  await page.getByLabel('City',{exact:true}).fill('Arlington');
  await page.getByLabel('State',{exact:true}).fill('VA');
  await page.getByLabel('Location visibility').selectOption('area');
  const poster=page.getByRole('group',{name:'Event Poster'});
  await expect(poster.getByRole('combobox')).toHaveCount(0);
  await poster.getByLabel('Upload Image').setInputFiles('README.md');
  await expect(poster.getByRole('alert')).toHaveText('Choose a PNG, JPEG or WebP image.');
  await poster.getByLabel('Upload Image').setInputFiles('public/images/workshop-560.webp');
  await expect(poster.getByAltText('Event poster')).toBeVisible();
  const [replace, removeImage] = [(await poster.locator('label').boundingBox())!, (await button('Remove Image').boundingBox())!];
  expect(removeImage.x).toBeGreaterThan(replace.x + replace.width);
  expect(removeImage.y).toBeCloseTo(replace.y, 0);
  await button('Remove Image').click();
  await expect(poster.getByLabel('Upload Image')).toBeFocused();
  await expect(page.locator('.crop-frame')).toHaveCount(0);
  await poster.getByLabel('Upload Image').setInputFiles('public/images/workshop-560.webp');
  await expect(poster.getByLabel('Replace Image')).toBeAttached();
  await expect(page.getByText('Shown Publicly As: Northern Virginia, Arlington, VA')).toBeVisible();
  await page.getByLabel('Poster fit').selectOption('fill');
  await page.getByLabel('Zoom',{exact:true}).press('ArrowRight');
  await expect(page.locator('.crop-frame img')).toHaveCSS('object-fit','cover');
  await page.getByLabel('Add Photos').setInputFiles('public/images/coffee-meetup-560.webp');
  await page.getByLabel('Caption',{exact:true}).fill('An afternoon together');
  await page.getByLabel('Show on homepage').check();
  await expect(button('Move photo 1 up')).toBeDisabled();
  await expect(button('Move photo 1 down')).toBeDisabled();
  await expect(button('Remove photo 1')).toBeVisible();
  await page.getByLabel('Add Photos').setInputFiles('public/images/workshop-560.webp');
  const photos = page.locator('.photo-editor');
  await expect(photos).toHaveCount(2);
  await photos.last().getByLabel('Alternative Text').fill('People around a table');
  await button('Move photo 2 up').click();
  await expect(photos.first().getByLabel('Alternative Text')).toHaveValue('People around a table');
  await expect(photos.last().getByLabel('Caption')).toHaveValue('An afternoon together');
  await expect(photos.last().getByLabel('Show on Homepage')).toBeChecked();
  // Each photo is one compact block with its text beside the image.
  const [block, image, caption] = await Promise.all([photos.first(), photos.first().locator('img'), photos.first().getByLabel('Caption')]
    .map(async (item) => (await item.boundingBox())!));
  expect(block.height).toBeLessThan(isMobile ? 210 : 110);
  expect(caption.x).toBeGreaterThan(image.x + image.width);
  expect(caption.y).toBeLessThan(image.y + image.height / 2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await removeItem(page, 'photo 1');
  await expect(photos).toHaveCount(1);
  await expect(page.getByLabel('Caption', { exact: true })).toHaveValue('An afternoon together');
  await link(page, 'Preview').click();
  const preview=page.frameLocator('iframe').locator('body');
  await expect(preview.locator('.photo-mosaic button')).toHaveCount(1);
  await expect(preview.locator('.image-poster img')).toHaveCSS('object-fit','cover');
  await expect(button('Download Poster')).toHaveCount(0);
  for(const tab of ['Event Page','Homepage','Calendar']){
    await button(tab).click();
    await expect(preview).toContainText('Northern Virginia, Arlington, VA');
    await expect(preview).not.toContainText('Secret street');
    await expect(preview).not.toContainText('Private hall');
    await expect(preview.locator(staysInside)).toHaveCount(0);
  }
  await expect(button('Close preview')).toHaveCSS('border-radius', '10px');
  await button('Close preview').click();
  await button('Save as Template').click();
  const name = modal(page, 'Save as Template').getByLabel('Template name');
  await name.fill('Picnic series');
  await expect(name).toHaveCSS('border-top-color', 'rgb(38, 159, 255)');
  await expect(name).toHaveCSS('box-shadow', /0px 0px 0px 1px/);
  await answer(page, 'Save as Template', 'Save Template');
  await expect(page.getByText('Template saved.').first()).toBeVisible();
  await button('Exit').click();
  await page.locator('a.admin-name').click();
  await expect(page.getByLabel('Caption',{exact:true})).toHaveValue('An afternoon together');
  await button('Exit').click();
  await expect(page.getByRole('heading',{name:'Events',exact:true})).toBeVisible();
  const menu=button('Toggle navigation');
  if(await menu.isVisible()) await menu.click();
  await link(page, 'Templates').click();
  await expect(page.getByRole('heading',{name:'Picnic series'})).toBeVisible();
  await link(page, 'Edit Picnic series').click();
  await expect(page).toHaveURL(/\/admin\/templates\/[^/]+\/edit$/);
  await expect(page.getByRole('heading',{name:'Date and Time'})).toBeVisible();
  await expect(page.getByRole('group',{name:'Event Poster'})).toHaveCount(0);
  await expect(page.locator('.crop-frame')).toHaveCount(0);
  await expect(page.getByLabel('Date',{exact:true})).toHaveCount(0);
  await setTimes(page, '', '11:00', '14:00');
  await expect(page.getByLabel('Time Zone',{exact:true})).toBeVisible();
  await page.getByLabel('Template name').fill('Summer series');
  await button('Save Template').click();
  await expect(page.getByText('Template saved.').first()).toBeVisible();
  await button('Exit').click();
  await expect(page.getByText('Summer series')).toBeVisible();
  const actions = page.locator('.admin-line .admin-tools').locator('a,button');
  await expect(actions).toHaveText(['Edit', 'Duplicate', 'Delete']);
  for (const action of await actions.all()) {
    await expect(action).toHaveCSS('padding-left', isMobile ? '12px' : '16px');
    await expect(action).toHaveCSS('column-gap', isMobile ? '8px' : '9px');
  }
  await expect(more(page)).toHaveCount(0);
  await expect(page.getByText('No summary yet. Edit the template to add one.')).toBeVisible();
  await button('Duplicate Summer series').click();
  await expect(modal(page, 'Duplicate Template').getByLabel('Template Name')).toHaveValue('Summer series (copy)');
  await answer(page, 'Duplicate Template', 'Cancel');
  await expect(button('Duplicate Summer series')).toBeFocused();
  await link(page, 'Summer series').click();
  await expect(page).toHaveURL(/\/admin\/events\/new\?template=/);
  // A template opened by mistake leaves nothing behind.
  await expect(button('Publish')).toBeVisible();
  await expect(page.locator('.admin-topbar').getByRole('button')).toHaveText(['Exit']);
  await page.waitForTimeout(1800);
  await button('Exit').click();
  await expect(page.getByRole('heading',{name:'Templates'})).toBeVisible();
  expect((await (await page.request.get('/api/admin/workspace')).json()).events).toHaveLength(1);
  await link(page, 'Summer series').click();
  await expect(page.getByLabel('Event title')).toHaveValue('Summer picnic');
  await expect(page.getByLabel('Location visibility')).toHaveValue('area');
  await expect(page.getByLabel('Date',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('Start Time')).toHaveValue('11:00');
  await expect(page.getByLabel('End Time')).toHaveValue('14:00');
  await expect(page.getByLabel('Upload Image')).toBeAttached();
  await expect(page.getByLabel('Caption',{exact:true})).toHaveCount(0);
  await button('Save Event').click();
  await expect(page.getByText('Event saved as a private draft.')).toBeVisible();
  await expect(page).toHaveURL(/\/events\/[^/]+\/edit$/);
  const drafts = (await (await page.request.get('/api/admin/workspace')).json()).events;
  expect(drafts.map((e: { published: boolean }) => e.published)).toEqual([false, false]);
  await button('Exit').click();
  await expect(page.locator('.admin-status')).toHaveText(['Draft','Draft']);
});

test('time zone search and people rows', async ({ page, isMobile }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.route('**/api/admin/workspace', async route => {
    const workspace = await (await route.fetch()).json();
    workspace.hosts = ['Coffee Club', 'Book Circle'].map((name, i) => ({ id: `11111111-1111-4111-8111-11111111111${i}`, data: { name } }));
    workspace.venues = [{ id: '22222222-2222-4222-8222-222222222222', data: { name: 'Community Hall', region: 'Northern Virginia',
      street: '123 Main Street', city: 'Arlington', state: 'VA', zip: '22201', socialLinks: [{ platform: 'website', url: 'https://example.test' }] } }];
    await route.fulfill({ json: workspace });
  });
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  // The venue, its visibility and Add share a line, with both versions of the address below.
  const lines = page.locator('.admin-location p');
  await expect(lines).toHaveText(['Shown Publicly As: Not entered']);
  await page.getByRole('combobox', { name: 'Venue', exact: true }).selectOption({ label: 'Community Hall' });
  await page.getByLabel('Location Visibility').selectOption('area');
  await expect(lines).toHaveText(['Venue Address: 123 Main Street, Arlington, VA 22201', 'Shown Publicly As: Northern Virginia, Arlington, VA']);
  await expect(page.getByLabel('Street Address')).toHaveCount(0);
  const location = await Promise.all([page.getByRole('combobox', { name: 'Venue', exact: true }), page.getByLabel('Location Visibility'),
    page.getByRole('link', { name: 'Add New Venue' }), lines.first()].map(async item => (await item.boundingBox())!));
  if (!isMobile) for (let i = 1; i < 3; i++) {
    expect(location[i].y).toBeCloseTo(location[0].y, 0);
    expect(location[i].x).toBeGreaterThan(location[i - 1].x + location[i - 1].width);
  }
  expect(location[3].y).toBeGreaterThan(location[2].y + location[2].height);
  const zone = page.getByRole('combobox', { name: 'Time Zone' });
  await expect(zone).toHaveValue('America/New York');
  await expect(zone).toHaveCSS('background-image', /svg/);
  await setTimes(page, '2030-05-15', '10:00', '12:00');
  await zone.fill('tokyo');
  await expect(page.locator('.zone-field').getByRole('option')).toHaveText(['Asia/Tokyo']);
  await zone.press('Enter');
  await expect(zone).toHaveValue('Asia/Tokyo');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await zone.fill('los ang');
  await page.getByRole('option', { name: 'America/Los Angeles' }).click();
  await expect(zone).toHaveValue('America/Los Angeles');
  await zone.fill('nowhere at all');
  await expect(page.getByText('No matching time zones.')).toBeVisible();
  await zone.press('Escape');
  await expect(zone).toHaveValue('America/Los Angeles');
  await zone.fill('paris');
  await page.getByLabel('Event title').focus();
  await expect(zone).toHaveValue('America/Los Angeles');
  const hosts = page.getByRole('combobox', { name: 'Choose a Host' });
  await hosts.selectOption({ label: 'Coffee Club' });
  await hosts.selectOption({ label: 'Book Circle' });
  const names = page.locator('.admin-person-name');
  // Third Spæce is always the first host, with no buttons.
  await expect(names).toHaveText(['Third Spæce', 'Coffee Club', 'Book Circle']);
  await expect(page.locator('.admin-person').first().getByRole('button')).toHaveCount(0);
  await button('Move Book Circle up').click();
  await expect(names).toHaveText(['Third Spæce', 'Book Circle', 'Coffee Club']);
  await expect(page.locator('.admin-person')).toHaveText([/^1\s*Third Spæce/, /^2\s*Book Circle/, /^3\s*Coffee Club/]);
  const number = (await page.locator('.admin-person-number').first().boundingBox())!;
  expect(number.x + number.width).toBeLessThanOrEqual((await page.locator('.admin-person > div').first().boundingBox())!.x);
  const row = (await page.locator('.admin-person > div').nth(1).boundingBox())!;
  expect((await button('Remove Book Circle').boundingBox())!.x).toBeGreaterThanOrEqual(row.x + row.width);
  await expect(button('Remove Book Circle')).toHaveCSS('background-color', 'rgb(255, 77, 79)');
  if (!isMobile) {
    await button('Remove Book Circle').hover();
    await expect(button('Remove Book Circle')).toHaveCSS('background-color', 'rgb(255, 91, 93)');
  }
  await removeItem(page, 'Book Circle');
  await expect(names).toHaveText(['Third Spæce', 'Coffee Club']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('single and multi-day schedules keep an agenda for each day', async ({ page, isMobile }) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const hours = page.locator('.admin-agenda-times');
  const times = page.locator('.admin-activity').getByLabel('Time', { exact: true });
  const activities = page.getByLabel('Activity', { exact: true });
  await page.getByLabel('Event title').fill('Weekend workshop');
  await expect(button('Single Day')).toHaveAttribute('aria-pressed', 'true');
  await expect(hours).toHaveText('Pick a start time to use the agenda');
  await expect(button('Add Activity')).toBeDisabled();
  await page.getByLabel('Start Time').fill('18:00');
  await expect(hours).toHaveText('Pick an end time to use the agenda');
  await page.getByLabel('End Time').fill('18:00');
  await expect(hours).toHaveText('Pick an end time after the start time');
  await page.getByLabel('End Time').fill('20:00');
  await expect(hours).toHaveText('6:00 PM to 8:00 PM');
  await page.getByLabel('Date', { exact: true }).fill('2030-05-16');
  await button('Add Activity').click();
  await button('Add Activity').click();
  await expect(times.first()).toHaveValue('18:00');
  await expect(times.last()).toHaveValue('18:15');
  await activities.first().fill('Arrive');
  await activities.last().fill('Talks');
  // Out of hours, then moved with the start time.
  await times.last().fill('21:00');
  await expect(page.getByText('Choose a time from 6:00 PM to 8:00 PM.')).toBeVisible();
  await times.last().fill('19:00');
  await expect(page.getByText('Choose a time from')).toHaveCount(0);
  await page.getByLabel('Start Time').fill('17:30');
  await expect(times.first()).toHaveValue('17:30');
  await expect(times.last()).toHaveValue('18:30');
  await expect(page.locator('.admin-activity').first()).toHaveCSS('border-bottom-width', '1px');
  // The time is wide enough for its text and clock button, and the activity keeps the rest.
  const [time, activity] = [(await times.first().boundingBox())!, (await activities.first().boundingBox())!];
  expect(time.width).toBeGreaterThanOrEqual(isMobile ? 140 : 175);
  expect(activity.width).toBeGreaterThan(time.width);
  if (isMobile) {
    expect(activity.y).toBeGreaterThan(time.y + time.height);
    expect((await button('Remove activity 1').boundingBox())!.y).toBeLessThan(time.y + time.height);
  }
  else expect(activity.y).toBe(time.y);
  const zoneAcross = async () => {
    const section = page.locator('section', { has: page.getByRole('heading', { name: 'Date and Time' }) });
    const [heading, length, zone, date] = await Promise.all([section.getByRole('heading', { name: 'Date and Time' }), section.locator('.admin-switch'),
      page.getByRole('combobox', { name: 'Time Zone' }), page.getByLabel('Date', { exact: true }).first()].map(async (item) => (await item.boundingBox())!));
    if (isMobile) expect(length.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    else {
      expect(Math.abs(heading.y + heading.height / 2 - length.y - length.height / 2)).toBeLessThan(2);
      expect(length.x).toBeGreaterThan(heading.x + heading.width);
    }
    // The time zone shares the heading's line, and phones stack all three.
    if (isMobile) {
      expect(zone.y).toBeGreaterThanOrEqual(heading.y + heading.height);
      expect(length.y).toBeGreaterThanOrEqual(zone.y + zone.height);
    } else {
      expect(zone.y).toBeCloseTo(length.y, 0);
      expect(zone.height).toBeCloseTo(length.height, 0);
      expect(zone.x + zone.width).toBeLessThan(length.x);
    }
    expect(date.y).toBeGreaterThan(length.y + length.height);
    return length.x + length.width;
  };
  await zoneAcross();
  await expect(page.locator('.admin-activity').last()).toHaveCSS('border-bottom-width', '0px');
  await page.getByLabel('End Time').fill('01:00');
  await expect(page.getByText('Ends the next day')).toBeVisible();
  await page.getByLabel('End Time').fill('20:00');

  await button('Multi-Day').click();
  const day = (n: number) => page.getByRole('group', { name: 'Day ' + n, exact: true });
  await expect(day(2).getByLabel('Date')).toHaveValue('2030-05-17');
  await expect(day(2).getByLabel('Start Time')).toHaveValue('17:30');
  await setTimes(day(2), '2030-05-25', '09:00', '12:00');
  const right = await zoneAcross();
  const add = (await button('Add Day').boundingBox())!;
  expect(Math.abs(add.x + add.width - right)).toBeLessThan(1);
  expect(add.y).toBeGreaterThan((await day(2).boundingBox())!.y);
  await expect(page.locator('.admin-agenda h3')).toHaveText(['Day 1: Thu, May 16', 'Day 2: Sat, May 25']);
  await expect(hours).toHaveText(['5:30 PM to 8:00 PM', '9:00 AM to 12:00 PM']);
  await button('Add Activity to Day 2').click();
  await expect(times.last()).toHaveValue('09:00');
  await activities.last().fill('Breakfast');
  await button('Add Day').click();
  await expect(day(3).getByLabel('Date')).toHaveValue('2030-05-26');
  await button('Remove Day 3').click();
  await expect(day(3)).toHaveCount(0);
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(day(2).getByLabel('Date')).toHaveValue('2030-05-25');
  await expect(times.last()).toHaveValue('09:00');
  await expect(activities.last()).toHaveValue('Breakfast');
  await link(page, 'Preview').click();
  const preview = page.frameLocator('iframe');
  await expect(preview.locator('.event-days li')).toHaveCount(2);
  await expect(preview.locator('.event-agenda-day')).toHaveText([/May 16/, /May 25/]);
  await button('Close preview').click();

  await button('Remove Day 2').click();
  await expect(modal(page, 'Remove Day 2')).toContainText('1 agenda activity.');
  await answer(page, 'Remove Day 2', 'Cancel');
  await expect(day(2)).toBeVisible();
  await button('Single Day').click();
  await answer(page, 'Switch to Single Day', 'Keep Day 1 Only');
  await expect(button('Single Day')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2030-05-16');
  await expect(activities).toHaveCount(2);
});

test('multi-day templates keep times and fill in the days that follow', async ({ page }) => {
  await page.goto('/admin/templates/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const day = (n: number) => page.getByRole('group', { name: 'Day ' + n, exact: true });
  await page.getByLabel('Template name').fill('Retreat');
  await page.getByLabel('Template Summary').fill('Two-day trips');
  await page.getByLabel('Event title').fill('Retreat');
  await button('Multi-Day').click();
  await expect(page.locator('.admin-agenda-times')).toHaveText(Array(2).fill('Pick a start time to use the agenda'));
  await setTimes(day(1), '', '10:00', '16:00');
  await setTimes(day(2), '', '09:00', '12:00');
  await button('Add Activity to Day 2').click();
  await page.getByLabel('Activity', { exact: true }).fill('Breakfast');
  await button('Save Template').click();
  await expect(page.getByText('Template saved.').first()).toBeVisible();
  const id = page.url().split('/').at(-2);
  await button('Exit').click();
  const row = page.locator('.admin-line');
  await expect(row.locator('p')).toHaveText('Two-day trips');
  await page.getByRole('button', { name: /^Duplicate / }).click();
  await answer(page, 'Duplicate Template', 'Duplicate');
  await expect(row.locator('p')).toHaveText(['Two-day trips', 'Two-day trips']);
  await page.goto('/admin/templates/' + id + '/edit');
  await expect(page.getByLabel('Template Summary')).toHaveValue('Two-day trips');
  await page.goto('/admin/events/new?template=' + id);
  await expect(page.getByLabel('Short Summary')).toHaveValue('');
  await expect(page.getByLabel('Template Summary')).toHaveCount(0);
  await expect(page.locator('.admin-agenda h3')).toHaveText(['Day 1', 'Day 2']);
  await day(1).getByLabel('Date').fill('2030-05-31');
  await expect(day(2).getByLabel('Date')).toHaveValue('2030-06-01');
  await expect(day(2).getByLabel('Start Time')).toHaveValue('09:00');
  await expect(page.locator('.admin-activity').getByLabel('Time', { exact: true })).toHaveValue('09:00');
  await day(2).getByLabel('Date').fill('2030-06-08');
  await day(1).getByLabel('Date').fill('2030-06-01');
  await expect(day(2).getByLabel('Date')).toHaveValue('2030-06-08');
});

test('dashboard row opens the editor and keeps Preview in its menu', async ({ page, isMobile, browserName }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.route('**/api/admin/workspace', async route => {
    const response = await route.fetch();
    const workspace = await response.json();
    workspace.events = [{
      ...newEvent(), id: 'coffee', seed_key: 'sample-upcoming-1', slug: 'coffee-afe239', title: 'Coffee and conversation',
      published: true, start: '2030-05-15T14:00:00Z', end: '2030-05-15T16:00:00Z',
    }];
    await route.fulfill({json:workspace});
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (url: string) => { document.title = url; } },
  }));
  await page.goto('/admin');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', {exact:true}).fill('fixture-only');
  await button('Sign In').click();
  await verify(page);
  const trigger = more(page);
  const edit = page.locator('a.admin-name');
  const copy = button('Copy Link');
  await expect(trigger).toBeVisible();
  const preview = link(page, 'Preview');
  await expect(preview).toBeHidden();
  await expect(edit).toBeVisible();
  await expect(link(page, 'Edit')).toHaveCount(0);
  const target = page.locator('.admin-events .admin-row-target');
  const rect = (await target.boundingBox())!;
  await expect(page.locator('.admin-events .admin-status')).toHaveText('Upcoming');
  const actions = (await link(page, 'Preview Coffee and conversation').boundingBox())!;
  const dots = (await trigger.boundingBox())!;
  if (!isMobile) expect(dots.x - actions.x - actions.width).toBeGreaterThan(0);
  if (!isMobile) expect(Math.abs(dots.y + dots.height / 2 - actions.y - actions.height / 2)).toBeLessThan(1);
  if (actions.y < rect.y + rect.height) {
    expect(actions.x - rect.x - rect.width).toBeGreaterThanOrEqual(10);
    await page.mouse.click(actions.x - 5, actions.y + actions.height / 2);
  } else {
    await page.mouse.click(actions.x + 10, actions.y - 5);
  }
  await expect(page).toHaveURL('/admin');
  await target.click({position:{x:rect.width-6, y:rect.height-6}});
  await expect(page).toHaveURL('/admin/events/coffee/edit');
  await page.goBack();
  await expect(edit).toBeVisible();
  await expect(page.locator('.admin-events .admin-main p')).toHaveText('May 15, 2030 @ 10:00 AM');
  await expect(copy).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (!isMobile) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const action of [link(page, 'New Event')]) {
      await expect(action).toHaveCSS('height', '44px');
      await expect(action).toHaveCSS('transition-duration', '0.1s');
      await expect(action).toHaveCSS('transition-timing-function', 'ease-out');
      const bg = await action.evaluate(el => getComputedStyle(el).backgroundColor);
      await action.hover();
      await expect(action).not.toHaveCSS('background-color', bg);
      await expect(action).toHaveCSS('box-shadow', 'none');
    }
    await page.mouse.move(0, 0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await edit.focus();
    for (const next of [link(page, 'Preview Coffee and conversation'), link(page, 'Attendance for Coffee and conversation'), trigger]) {
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
      await expect(next).toBeFocused();
    }
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('link',{name:'View Event'})).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(copy).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(button('QR Code')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(link(page, 'Create Social Post')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(button('Save as Template')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await trigger.click();
  await expect(copy).toBeVisible();
  const menu = page.locator('.admin-options:popover-open');
  await expect(menu.locator('button,a')).toHaveText([' View Event','Copy Link','QR Code','Create Social Post','Save as Template','Unpublish','Delete']);
  await expect(menu.getByRole('link', {name:'View Event'})).toHaveAttribute('href', new URL(page.url()).origin + '/events/coffee-afe239');
  await expect(menu).toBeInViewport({ratio:1});
  await page.getByRole('heading',{name:'Upcoming Events'}).click();
  await expect(copy).toBeHidden();
  await page.getByRole('link', { name: /^Preview / }).click();
  await expect(page).toHaveURL('/admin/events/coffee/preview');
  await button('Close preview').click();
  await expect(page).toHaveURL('/admin');
  await expect(page.getByRole('link', { name: /^Preview / })).toBeFocused();
  await trigger.click();
  await copy.click();
  await expect(page.getByText('Link copied')).toBeVisible();
  await expect(copy).toBeHidden();
  await expect(page).toHaveTitle(new URL(page.url()).origin + '/events/coffee-afe239');
  await trigger.click();
  await button('Delete').click();
  const confirm = button('Delete Permanently');
  if (!isMobile) {
    const red = await confirm.evaluate(el => getComputedStyle(el).backgroundColor);
    await confirm.hover();
    await expect(confirm).not.toHaveCSS('background-color', red);
  }
  await button('Cancel').click();
  await expect(trigger).toBeFocused();
});

test('featured rows save swaps, show scheduled fallbacks and undo a failed change', async ({page}) => {
  await page.clock.install({time:new Date('2029-01-01T00:00:00Z')});
  await page.route('**/api/admin/workspace', async route => {
    const workspace = await (await route.fetch()).json();
    workspace.events = ['Coffee','Workshop','Panel','Picnic'].map((title,i) => ({
      ...newEvent(), title, id:String(i), published:true, start:'2030-05-1'+i+'T14:00:00Z',
      end:'2030-05-1'+i+'T16:00:00Z', publish_at:i===3?'2029-01-02T00:00:00Z':null,
    }));
    await route.fulfill({json:workspace});
  });
  await page.goto('/admin');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', {exact:true}).fill('fixture-only');
  await page.getByRole('button',{name:'Sign In'}).click();
  await verify(page);
  const rows = page.locator('.feature-row');
  const titles = rows.locator('h3');
  const first = page.getByLabel('Position 1');
  const second = page.getByLabel('Position 2');
  await expect(titles).toHaveText(['Coffee','Workshop','Panel']);
  await expect(rows.locator('.calendar-thumb')).toHaveCount(3);
  // Typing narrows the list, and text that matches nothing changes nothing.
  const options = page.getByRole('option');
  // The fields ignore clicks while the last choice saves.
  const pick = async (field: typeof first, name: string) => { await expect(field).toBeEditable(); await field.click(); await options.filter({ hasText: name }).click(); };
  await expect(first).toHaveValue('Automatic');
  await expect(first).toHaveCSS('background-image', /svg/);
  await first.click();
  await expect(options).toHaveText(['Automatic', 'Coffee (May 10, 2030)', 'Workshop (May 11, 2030)',
    'Panel (May 12, 2030)', 'Picnic (May 13, 2030, scheduled)']);
  await first.fill('nothing like this');
  await expect(page.getByText('No matching events.')).toBeVisible();
  await first.press('Escape');
  await expect(first).toHaveValue('Automatic');
  await first.fill('pan');
  await expect(options).toHaveText(['Panel (May 12, 2030)']);
  await first.press('Enter');
  await expect(titles).toHaveText(['Panel','Coffee','Workshop']);
  await pick(second, 'Workshop');
  const request = page.waitForRequest('**/api/admin/featured');
  await pick(first, 'Workshop');
  expect((await request).postDataJSON()).toEqual(['1','2',null]);
  await expect(titles).toHaveText(['Workshop','Panel','Coffee']);
  await page.route('**/api/admin/featured',r=>r.fulfill({status:409,json:{message:'Save failed'}}),{times:1});
  await pick(first, 'Automatic');
  await expect(page.locator('.admin-message').getByRole('alert')).toHaveText('Save failed');
  await expect(first).toHaveValue('Workshop (May 11, 2030)');
  await expect(titles).toHaveText(['Workshop','Panel','Coffee']);
  await pick(first, 'Picnic');
  await expect(rows.first()).toContainText('Until publication: Coffee');
  await expect(page.locator('.feature-save')).toHaveText('Saved');
  await page.clock.fastForward(86400000);
  await expect(rows.first()).not.toContainText('Until publication');
  await expect(titles).toHaveText(['Picnic','Panel','Coffee']);
  await pick(first, 'Automatic');
  await expect(titles).toHaveText(['Coffee','Panel','Workshop']);
});

test('preview history keeps drafts mounted through autosave, reload and nested forms', async ({page}) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', {exact:true}).fill('fixture-only');
  await page.getByRole('button',{name:'Sign In'}).click();
  await verify(page);
  const title = page.getByLabel('Event title');
  await title.fill('History workshop');
  await link(page,'Preview').click();
  await page.getByRole('button',{name:'Calendar'}).click();
  await page.getByRole('button',{name:'Mobile'}).click();
  await expect(page).toHaveURL(/\/events\/[^/]+\/edit\/preview\?view=calendar&device=mobile$/);
  const saved = page.url().split('/preview')[0];
  await page.goBack();
  await expect(page).toHaveURL(saved);
  await expect(title).toHaveValue('History workshop');
  await page.goForward();
  await expect(page.getByRole('button',{name:'Calendar'})).toHaveAttribute('aria-pressed','true');
  await page.reload();
  await expect(page.getByRole('button',{name:'Mobile'})).toHaveAttribute('aria-pressed','true');
  await expect(page.frameLocator('iframe').locator('body')).toContainText('History workshop');
  await page.frameLocator('iframe').locator('body').press('Escape');
  await expect(page).toHaveURL(saved);
  await link(page,'Add New Host').click();
  await expect(page).toHaveURL(saved + '/hosts/new');
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(title).toHaveValue('History workshop');
  await page.goForward();
  await expect(page.getByRole('button',{name:'Save and Attach'})).toBeVisible();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Exit'}).click();
  await page.getByRole('searchbox').fill('History workshop');
  await page.getByLabel('Event status').selectOption('Draft');
  const list = page.url();
  expect(list).toMatch(/events\?q=History\+workshop&status=draft$/);
  await page.getByRole('link', { name: /^Preview / }).click();
  await page.getByRole('button',{name:'Calendar',exact:true}).click();
  await page.goBack();
  await expect(page).toHaveURL(list);
  await expect(page.getByRole('searchbox')).toHaveValue('History workshop');
  await page.goForward();
  await expect(page.getByRole('button',{name:'Calendar',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Close preview'}).click();
  await page.locator('a.admin-name').click();
  await expect(page).toHaveURL(saved);
  await page.goBack();
  await expect(page).toHaveURL(list);
  await expect(page.getByLabel('Event status')).toHaveValue('Draft');
  await expect(page.locator('.admin-name')).toHaveCount(1);
});

test('the directory switches between tabs and shortens long event lists', async ({ page, isMobile }) => {
  await page.goto('/admin/hosts');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await expect(page.getByText('No matching records.')).toBeVisible();
  await page.evaluate(async (event) => {
    const post = async (path: string, data: unknown) => {
      const response = await fetch('/api/admin/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      if (!response.ok) throw Error(await response.text());
      return (await response.json() as { id: string }).id;
    };
    const host = await post('directory/hosts', { data: { name: 'Coffee Club' } });
    const vendor = await post('directory/vendors', { data: { name: 'Bakery' } });
    for (let i = 1; i <= 7; i++) await post('events', { ...event, title: 'Meetup ' + i, hosts: [host], vendors: i < 6 ? [vendor] : [],
      start: `2030-0${i}-15T14:00:00Z`, end: `2030-0${i}-15T16:00:00Z` });
  }, newEvent());
  await page.reload();
  const row = page.locator('.admin-line');
  await expect(row.locator('p')).toHaveText('Meetup 7, Meetup 6, Meetup 5, Meetup 4, Meetup 3 +2');
  await page.getByLabel('Search', { exact: true }).fill('nobody');
  await expect(row).toHaveCount(0);
  await directoryTab(page, 'Vendors').click();
  await expect(page).toHaveURL('/admin/vendors');
  await expect(page.getByLabel('Search', { exact: true })).toHaveValue('');
  await expect(row.locator('p')).toHaveText('Meetup 5, Meetup 4, Meetup 3, Meetup 2, Meetup 1');
  await expect(link(page, 'New Vendor')).toBeVisible();
  await page.goBack();
  await expect(directoryTab(page, 'Hosts')).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  if (isMobile) await page.getByRole('button', { name: 'Toggle navigation' }).click();
  const sidebar = (await page.locator('.admin aside').boundingBox())!;
  const label = (await page.locator('.admin aside .dev-label').boundingBox())!;
  expect(label.x + label.width).toBeLessThanOrEqual(sidebar.x + sidebar.width - 10);
  const item = (await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Directory' }).boundingBox())!;
  expect(item.x).toBe(sidebar.x);
  // The sidebar has a 1px border on desktop.
  expect(sidebar.width - item.width).toBeLessThanOrEqual(1);
});

test('edits survive a session that expires while a question is open', async ({ page }) => {
  await page.goto('/admin/templates/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await page.getByLabel('Template name').fill('Monthly picnic');
  const editing = page.url();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(modal(page, 'Discard Changes')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('admin-expired')));
  const expired = modal(page, 'Session Expired');
  await expect(expired.getByRole('button', { name: 'Close' })).toHaveCount(0);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await expect(expired).toBeVisible();
  await expired.getByLabel('Email address').fill('editor@example.test');
  await expired.getByLabel('Password', { exact: true }).fill('fixture-only');
  await expired.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await expect(expired).toHaveCount(0);
  await answer(page, 'Discard Changes', 'Keep Editing');
  await expect(page).toHaveURL(editing);
  await expect(page.getByLabel('Template name')).toHaveValue('Monthly picnic');
});

test('editor rows use matching move and remove buttons and tinted alerts', async ({ page }) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await setTimes(page, '', '10:00', '12:00');
  await button('Add Activity').click();
  await button('Add Activity').click();
  await page.getByLabel('Activity', { exact: true }).first().fill('Check in');
  for (const name of ['Move activity 1 up', 'Move activity 1 down', 'Remove activity 1']) {
    const box = (await button(name).boundingBox())!;
    expect([box.width, box.height]).toEqual([44, 40]);
    await expect(button(name)).toHaveCSS('border-top-width', '0px');
  }
  await expect(button('Move activity 1 up')).toBeDisabled();
  await expect(button('Move activity 1 up')).toHaveCSS('opacity', '0.5');
  await expect(button('Move activity 1 down')).toHaveCSS('opacity', '1');
  await button('Move activity 1 down').click();
  await expect(page.getByLabel('Activity', { exact: true }).last()).toHaveValue('Check in');

  // The X turns into Confirm with a gray X on its right, in the same space.
  const order = page.locator('.admin-order').first();
  const before = (await order.boundingBox())!;
  const cross = (await button('Remove activity 1').boundingBox())!;
  await button('Remove activity 1').click();
  await expect(order.getByRole('button')).toHaveText(['Confirm', '']);
  await expect(button('Confirm removing activity 1')).toBeFocused();
  expect(await order.boundingBox()).toEqual(before);
  const confirm = (await button('Confirm removing activity 1').boundingBox())!;
  const keep = (await button('Keep activity 1').boundingBox())!;
  expect(keep.x).toBeCloseTo(cross.x, 0);
  expect(confirm.width).toBeGreaterThan(80);
  expect([keep.y, keep.height]).toEqual([confirm.y, confirm.height]);
  expect(confirm.x).toBeCloseTo(before.x, 0);
  const activities = page.getByLabel('Activity', { exact: true });
  await button('Keep activity 1').click();
  await expect(button('Remove activity 1')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button('Confirm removing activity 1')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(button('Remove activity 1')).toBeFocused();
  // Moving on cancels, and a double-click only asks.
  await button('Remove activity 1').click();
  await activities.last().click();
  await expect(button('Remove activity 1')).toBeVisible();
  await button('Remove activity 1').dblclick();
  await expect(button('Confirm removing activity 1')).toBeVisible();
  await expect(activities).toHaveCount(2);
  await button('Confirm removing activity 1').click();
  await expect(activities).toHaveValue('Check in');
  await expect(button('Remove activity 1')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(activities).toHaveCount(0);
  await expect(button('Add Activity')).toBeFocused();

  await button('15 Minutes Before').click();
  await button('1 Day Before').click();
  const alerts = page.locator('.admin-alert');
  await expect(alerts).toHaveText(['1 day before', '15 minutes before']);
  await expect(alerts.first()).toHaveCSS('background-color', 'rgb(29, 32, 37)');
  const [box, remove] = [(await alerts.first().boundingBox())!, (await button('Remove 1 day before').boundingBox())!];
  expect(remove.x).toBeGreaterThan(box.x + box.width);
  expect([remove.y, remove.height]).toEqual([box.y, box.height]);
  await button('Remove 1 day before').click();
  await expect(alerts).toHaveText(['15 minutes before']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('editor bars never move, registration is a switch and the preview has no social view', async ({ page, isMobile }) => {
  await page.goto('/admin/events/new');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('Event title').fill('Steady bars');
  const registration = page.getByRole('group', { name: 'Registration' });
  await expect(registration.getByRole('button')).toHaveText(['Registration Open', 'Registration Closed']);
  await expect(button('Registration Open')).toHaveAttribute('aria-pressed', 'true');
  if (!isMobile) {
    const heading = (await page.getByRole('heading', { name: 'Event Information' }).boundingBox())!;
    const choice = (await registration.boundingBox())!;
    expect(choice.x).toBeGreaterThan(heading.x + heading.width);
    expect(Math.abs(heading.y + heading.height / 2 - choice.y - choice.height / 2)).toBeLessThan(1);
  }
  await button('Registration Closed').click();
  await expect(button('Registration Closed')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Registration Open')).toHaveAttribute('aria-pressed', 'false');
  await button('Save Event').click();
  await expect(page.getByText('Event saved as a private draft.')).toBeVisible();
  const [saved] = (await (await page.request.get('/api/admin/workspace')).json()).events;
  expect(saved.registrationClosed).toBe(true);

  // Neither bar shifts at the start, middle or end of the page.
  const bars = () => page.evaluate(() => {
    const top = document.querySelector('.admin-topbar')!.getBoundingClientRect().top;
    const { bottom } = document.querySelector('.admin-save')!.getBoundingClientRect();
    // Firefox can round to a negative zero, which is not equal to zero here.
    return [Math.round(top) + 0, Math.round(document.documentElement.clientHeight - bottom) + 0];
  });
  const height = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
  expect(height).toBeGreaterThan(500);
  for (const y of [0, 1, 12, 30, height / 2, height - 30, height - 1, height]) {
    await page.evaluate(to => window.scrollTo({ top: to, behavior: 'instant' }), y);
    expect(await bars()).toEqual([isMobile ? 77 : 0, 0]);
  }
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'none');

  await page.goto(page.url() + '/preview?view=social');
  const views = page.getByRole('group', { name: 'Preview type' }).getByRole('button');
  await expect(views).toHaveText(['Event Page', 'Homepage', 'Calendar']);
  await expect(views.first()).toHaveAttribute('aria-pressed', 'true');
  // Both choices are the same kind of toggle, side by side or stacked.
  const toggles = ['Preview type', 'Preview size'].map(name => page.getByRole('group', { name }));
  for (const toggle of toggles) await expect(toggle).toHaveClass('admin-switch');
  const [type, size] = await Promise.all(toggles.map(async toggle => (await toggle.boundingBox())!));
  expect(type.height).toBe(size.height);
  if (isMobile) {
    expect(size.y).toBeGreaterThanOrEqual(type.y + type.height);
    expect(size.width).toBe(type.width);
  } else expect(size.y).toBe(type.y);
  await views.nth(2).click();
  await expect(views.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(views.nth(2)).toHaveCSS('background-color', 'rgb(71, 79, 91)');
  await expect(page).toHaveURL(/view=calendar/);
});

test('event rows show the main actions and group the rest by purpose', async ({ page, isMobile }) => {
  await page.goto('/admin/events');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  const create = async (title: string, year: number, data: object) => {
    const response = await page.request.post('/api/admin/events', { headers: { origin: new URL(page.url()).origin }, data: {
      ...newEvent(), title, description: 'Join us', address: { city: 'Arlington' }, start: year + '-01-01T10:00:00Z', end: year + '-01-01T12:00:00Z', ...data } });
    expect(response.ok()).toBe(true);
    return (await response.json()).id as string;
  };
  await create('Draft', 2099, {});
  await create('Live', 2099, { published: true });
  await create('Planned', 2099, { published: true, publish_at: '2098-01-01T10:00:00Z' });
  await create('Gone', 2020, { published: true });
  await page.reload();
  const row = (title: string) => page.locator('.admin-line', { has: page.getByRole('heading', { name: title }).or(page.locator('.admin-name', { hasText: title })) });
  const menu = page.locator('.admin-options:popover-open');
  const share = [' View Event', 'Copy Link', 'QR Code', 'Create Social Post'];
  for (const [title, groups] of [
    ['Draft', [['Save as Template'], ['Publish'], ['Delete']]],
    ['Live', [share, ['Save as Template'], ['Unpublish'], ['Delete']]],
    ['Planned', [['QR Code'], ['Save as Template'], ['Publish Now', 'Cancel Schedule'], ['Delete']]],
    ['Gone', [share, ['Save as Template'], ['Unpublish'], ['Archive']]],
  ] as [string, string[][]][]) {
    await expect(row(title).locator('.admin-tools > .admin-secondary')).toHaveText(['Preview', 'Attendance']);
    await page.getByRole('button', { name: 'More actions for ' + title, exact: true }).click();
    const shown = menu.locator(':scope > div:visible');
    await expect(shown).toHaveCount(groups.length);
    for (const [i, items] of groups.entries()) {
      await expect(shown.nth(i).locator('a, button')).toHaveText(items);
      await expect(shown.nth(i)).toHaveCSS('border-top-width', i ? '1px' : '0px');
    }
    await page.keyboard.press('Escape');
    // The buttons and the menu always share one line.
    const [first, dots] = await Promise.all([row(title).getByRole('link', { name: /^Preview / }), row(title).getByRole('button', { name: /^More/ })].map(async (item) => (await item.boundingBox())!));
    expect(Math.abs(first.y + first.height / 2 - dots.y - dots.height / 2)).toBeLessThan(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Attendance for Gone' }).click();
  await expect(page).toHaveURL(/\/attendance$/);
  await page.goBack();
  await page.getByRole('link', { name: 'Draft', exact: true }).click();
  await expect(page).toHaveURL(/\/edit$/);
  // Old links for duplicating an event lead to the list.
  await page.goto('/admin/events/example/duplicate');
  await expect(page).toHaveURL('/admin/events');
});

test('an expired session explains itself briefly, and verification leads back to sign in', async ({ page, isMobile }) => {
  await page.goto('/admin/events');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Events', exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('admin-expired')));
  const notice = page.getByText('Session expired. Sign in again.');
  await expect(notice).toBeVisible();
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Verify Your Identity' })).toBeVisible();
  await expect(notice).toHaveCount(0, { timeout: 7000 });

  const back = page.getByRole('button', { name: 'Back to Sign In' });
  const label = back.locator('.link-label');
  await expect(back).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(back.locator('.icon')).toHaveCSS('color', 'rgb(38, 159, 255)');
  expect((await back.locator('.icon').boundingBox())!.x).toBeLessThan((await label.boundingBox())!.x);
  await expect(label).toHaveCSS('background-size', '0% 2px');
  if (!isMobile) {
    await back.hover();
    await expect(label).toHaveCSS('background-size', '100% 2px');
  }
  await back.click();
  await expect(page.getByRole('heading', { name: 'Admin Sign In' })).toBeVisible();
});
