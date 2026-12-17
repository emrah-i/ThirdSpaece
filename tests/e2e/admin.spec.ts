import { expect, test } from '@playwright/test';

test('admin portal protects drafts and supports the full event lifecycle', async ({ page, request, isMobile }) => {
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
  await expect(page.getByRole('heading', { name: 'Coming Up' })).toBeVisible();
  await expect(page.locator('.admin-stats span')).toHaveText(['Upcoming Events', 'Drafts', 'Past Events']);
  await button('New event').click({ timeout: 5000 });
  await expect(page.locator('main h1, main h2')).toHaveText([
    'New Event',
    'Event Information',
    'Date and Time',
    'Location',
    'People and Partners',
    'Agenda',
    'Calendar Alerts',
  ]);
  await page.getByLabel('Event title').fill('Coffee and conversation');
  await page.context().clearCookies();
  await button('Save draft').click();
  const unlock = page.getByRole('dialog', { name: 'Session expired' });
  await unlock.getByLabel('Email address').fill('editor@example.test');
  await unlock.getByLabel('Password', { exact: true }).fill('fixture-only');
  await unlock.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(unlock).toHaveCount(0);
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee and conversation');
  await page.getByLabel('Description', { exact: true }).fill('Meet your neighbors.');
  await page.getByLabel('Upload image').setInputFiles('public/images/coffee-meetup-560.webp');
  await expect(page.getByAltText('Selected image')).toHaveJSProperty('complete', true);
  await expect
    .poll(() => page.getByAltText('Selected image').evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await page.getByLabel('Start', { exact: true }).fill('2030-05-15T10:00');
  await page.getByLabel('End', { exact: true }).fill('2030-05-15T12:00');
  for (const kind of ['venue', 'host', 'vendor', 'speaker']) {
    await button('+ New ' + kind).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading')).toHaveText('New ' + kind[0].toUpperCase() + kind.slice(1));
    await dialog.getByLabel(kind === 'venue' ? 'Venue name' : 'Name', { exact: true }).fill('Example ' + kind);
    if (kind === 'speaker') {
      await dialog.getByLabel('Biography').fill('Local coffee roaster and café owner.');
      await dialog.getByLabel('Portrait').selectOption({ index: 1 });
    }
    await button('Save and attach').click();
    await expect(dialog).toHaveCount(0);
  }
  await page.getByLabel('Hide venue').check();
  await page.getByLabel('Public location label').fill('Arlington');
  await button('+ Add activity').click();
  await page.getByLabel('Activity', { exact: true }).fill('Check in');
  await button('15 minutes before').click();
  await expect(page.getByRole('main')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button('Save draft').click();
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await button('Edit').click();
  await expect(page.getByLabel('Public location label')).toHaveValue('Arlington');
  await expect(button('Remove 15 minutes before')).toBeVisible();
  for (const kind of ['host', 'vendor', 'speaker']) await expect(button('Remove Example ' + kind)).toBeVisible();
  await button('Publish event').click();
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  if (isMobile) await button('Toggle navigation').click();
  await button('Hosts').click();
  await expect(button('Delete')).toBeDisabled();
  await button('Edit').click();
  await expect(page.getByRole('dialog')).toContainText('Changes apply to Coffee and conversation.');
  await page.getByLabel('Name', { exact: true }).fill('Coffee club');
  await button('Save host').click();
  await expect(page.getByRole('heading', { name: 'Coffee club' })).toBeVisible();
  if (isMobile) await button('Toggle navigation').click();
  await button('Events').click();
  await button('Duplicate').click();
  await expect(button('Remove Coffee club')).toBeVisible();
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee and conversation (copy)');
  await button('Cancel').click();
  await button('Edit').click();
  page.once('dialog', (d) => d.accept());
  await button('Unpublish').click();
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await button('Delete').click();
  await expect(page.getByRole('dialog')).toContainText('Coffee and conversation');
  await page.keyboard.press('Escape');
  await expect(button('Delete')).toBeFocused();
  await button('Delete').click();
  await button('Delete Permanently').click();
  await expect(page.getByText('No matching events.')).toBeVisible();
  if (isMobile) await button('Toggle navigation').click();
  await button('Sign out').click();
  await expect(button('Sign In')).toBeVisible();
  expect(errors).toEqual([]);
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
  if (isMobile) await button('Toggle navigation').click();
  await expect(button('Sign out')).toBeVisible();
  await expect(button('Account')).toHaveCount(0);
  await expect(page.getByText(/change password/i)).toHaveCount(0);
});

test('protected deep links, skeletons, history and past draft archiving', async ({ page, isMobile, request }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const path of [
    '',
    '/events',
    '/events/archived',
    '/events/example/edit',
    '/events/example/duplicate',
    '/hosts',
    '/vendors',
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
  await expect(page.locator('.admin-skeleton main.admin-editor')).toBeVisible();
  release();
  await expect(page).toHaveURL(/\/admin\/events\/new$/);
  await page.getByLabel('Event title').fill('Old meetup');
  await page.getByLabel('Start', { exact: true }).fill('2020-05-15T10:00');
  await page.getByLabel('End', { exact: true }).fill('2020-05-15T11:00');
  await button('Save draft').click();
  await expect(button('Archive')).toBeVisible();
  await expect(button('Delete')).toHaveCount(0);
  await button('Edit').click();
  await expect(page).toHaveURL(/\/events\/[^/]+\/edit$/);
  await page.reload();
  await expect(page.getByLabel('Event title')).toHaveValue('Old meetup');
  await page.goBack();
  await expect(button('Archive')).toBeVisible();
  await page.goForward();
  await expect(page.getByLabel('Event title')).toHaveValue('Old meetup');
  const id = page.url().split('/').at(-2);
  const response = await page.request.delete('/api/admin/events/' + id, {
    headers: { origin: new URL(page.url()).origin },
  });
  expect(response.status()).toBe(409);
  await button('Cancel').click();
  await button('Archive').click();
  await button('Cancel').click();
  await button('Archive').click();
  await page.route(
    '**/api/admin/events/*/archive',
    (route) => route.fulfill({ status: 409, json: { message: 'Try again.' } }),
    { times: 1 }
  );
  await button('Archive Event').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Try again.');
  await button('Archive Event').click();
  await expect(button('Archive')).toHaveCount(0);
  const navigate = async (name: string) => {
    if (isMobile) await button('Toggle navigation').click();
    await button(name).click();
  };
  await navigate('Archived Events');
  await expect(page).toHaveURL(/\/admin\/events\/archived$/);
  await button('View').click();
  await expect(page.getByRole('dialog')).toContainText('Previously a draft');
  await button('Close').click();
  await button('Restore').click();
  await button('Restore Event').click();
  await expect(button('Restore')).toHaveCount(0);
  await navigate('Events');
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await button('Archive').click();
  await button('Archive Event').click();
  await expect(button('Archive')).toHaveCount(0);
  await navigate('Archived Events');
  await button('Delete Permanently').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Permanently' }).click();
  await expect(page.getByText('No matching events.')).toBeVisible();
  await page.goto('/admin/login?next=https://example.org/');
  await expect(page).toHaveURL(/\/admin$/);
  await navigate('Sign out');
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test('Vite also protects nested pages and resumes the requested directory', async ({ page }, info) => {
  const base = info.config.metadata.viteURL as string;
  await page.goto(base + '/admin/venues');
  await expect(page).toHaveURL(/\/admin\/login\?next=/);
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Venues' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Venues' })).toBeVisible();
  await expect(page).toHaveURL(base + '/admin/venues');
});
