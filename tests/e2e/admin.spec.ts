import { expect, test, type Page } from '@playwright/test';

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
  await expect(page.getByRole('heading', { name: 'Hosts' })).toBeVisible();
  expect((await page.context().cookies()).some(c => c.name === 'ts_mfa')).toBe(false);
  const replay = await page.request.post('/api/admin/mfa/verify', {
    headers: { origin: new URL(page.url()).origin }, data: (await submission).postDataJSON(),
  });
  expect(replay.status()).toBe(401);
});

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
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Coming Up' })).toBeVisible();
  await expect(page.locator('.admin-stats span')).toHaveText(['Upcoming Events', 'Scheduled Events', 'Drafts', 'Past Events']);
  await button('New event').click({ timeout: 5000 });
  await expect(page.locator('main h1:visible, main h2:visible')).toHaveText([
    'New Event',
    'Event Information',
    'Date and Time',
    'Location',
    'People and Partners',
    'Agenda',
    'Calendar Alerts',
  ]);
  await page.getByLabel('Event title').fill('Coffee and conversation');
  const expectations = page.getByLabel('What to Expect');
  await expectations.fill('Start with introductions.');
  await button('Preview').click();
  const frame = page.frameLocator('iframe[title="Event layout"]');
  const preview = frame.locator('body');
  await expect(preview).toContainText('Date to be announced');
  await expect(frame.getByRole('button', { name: 'Share Event' })).toBeDisabled();
  await expect(frame.locator('.event-detail')).toHaveCSS('display', isMobile ? 'flex' : 'grid');
  await button('Mobile').click();
  await expect(frame.locator('.event-detail')).toHaveCSS('display', 'flex');
  await button('Desktop').click();
  await expect(frame.locator('.event-detail')).toHaveCSS('display', 'grid');
  await button('Close preview').click();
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
  await button('Done').click();
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await button('Preview').click();
  await expect(preview.getByRole('heading', { name: 'Coffee and conversation' })).toBeVisible();
  await expect(preview.locator('a[href]')).toHaveCount(0);
  await expect(preview).toContainText('Arlington');
  await expect(preview).not.toContainText('Example venue');
  await expect(preview).toContainText('Check in');
  await expect(preview).toContainText('Start with introductions.');
  await page.keyboard.press('Escape');
  await button('Edit').click();
  await expect(expectations).toHaveValue('Start with introductions.');
  await expectations.fill('');
  await button('Done').click();
  await button('Edit').click();
  await expect(expectations).toHaveValue('');
  await expectations.fill('Start with introductions.');
  await expect(page.getByLabel('Public location label')).toHaveValue('Arlington');
  await expect(button('Remove 15 minutes before')).toBeVisible();
  for (const kind of ['host', 'vendor', 'speaker']) await expect(button('Remove Example ' + kind)).toBeVisible();
  await button('Publish event').click();
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  await button('Preview').click();
  await expect(preview.getByRole('heading', { name: 'Coffee and conversation' })).toBeVisible();
  await expect(preview.locator('a[href]')).toHaveCount(0);
  await expect(preview).toContainText('Arlington');
  await expect(preview).not.toContainText('Example venue');
  await expect(preview).toContainText('Check in');
  await expect(preview).toContainText('Start with introductions.');
  await page.keyboard.press('Escape');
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
  await expect(expectations).toHaveValue('Start with introductions.');
  await button('Done').click();
  await button('Edit').click();
  const title = page.getByLabel('Event title');
  await title.fill('Private changes');
  const warning = page.waitForEvent('dialog').then(async dialog => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  await button('Cancel').click();
  expect(await warning).toContain('Discard unsaved changes');
  await expect(title).toHaveValue('Private changes');
  await title.fill('Coffee and conversation');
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
  await verify(page);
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
  await verify(page);
  await expect(page.locator('.admin-skeleton main.admin-editor')).toBeVisible();
  release();
  await expect(page).toHaveURL(/\/admin\/events\/new$/);
  await page.getByLabel('Event title').fill('Old meetup');
  await page.getByLabel('Start', { exact: true }).fill('2020-05-15T10:00');
  await page.getByLabel('End', { exact: true }).fill('2020-05-15T11:00');
  await button('Done').click();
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
  await button('Done').click();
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
  await verify(page);
  await expect(page.getByRole('heading', { name: 'Venues' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Venues' })).toBeVisible();
  await expect(page).toHaveURL(base + '/admin/venues');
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
  await page.getByRole('button', {name:'Done'}).click();
  await expect(page.locator('.admin-status')).toHaveText(['Draft']);
  await expect(page.locator('.admin-name')).toHaveText('Coffee together');
  await page.reload();
  await page.getByRole('button', {name:'Edit',exact:true}).click();
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at [0-9]+:[0-9]{2} [AP]M$/);
  await expect(summary).toHaveValue('Meet our neighbors');
  await expect(page.getByLabel('Event title')).toHaveValue('Coffee together');
  await page.route('**/api/admin/events', route => route.fulfill({status:409,json:{message:'Event changed. Reload before saving.'}}));
  await summary.fill('My unsaved edit');
  page.once('dialog', d => d.dismiss());
  await page.getByRole('button', {name:'Done'}).click();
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
  await page.getByRole('button', {name:'Done'}).click();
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
  await page.getByLabel('Start', { exact: true }).fill('2030-05-15T10:00');
  await page.getByLabel('End', { exact: true }).fill('2030-05-15T12:00');
  await button('Schedule').click();
  const date = page.getByLabel(/Publish date and time/);
  await date.fill('2030-05-15T11:00');
  await button('Confirm schedule').click();
  await expect(page.getByRole('dialog')).toContainText('before the event starts');
  await date.fill('2030-05-14T08:00');
  await button('Confirm schedule').click();
  await expect(page.locator('.admin-status')).toHaveText('Scheduled');
  await expect(page.getByText(/Publishes May 14/)).toContainText('America/New_York');
  await expect(button('Copy Link')).toHaveCount(0);
  await button('Edit').click();
  await page.getByLabel('Description', { exact: true }).fill('');
  await expect(page.getByText(/last saved version/)).toBeVisible();
  await expect(page.locator('.draft-status')).toContainText('Couldn’t save');
  await page.getByLabel('Description', { exact: true }).fill('Join us tomorrow.');
  await expect(page.locator('.draft-status')).toHaveText(/^Saved at [0-9]+:[0-9]{2} [AP]M$/);
  await button('Reschedule').click();
  await date.fill('2030-05-13T09:00');
  await button('Confirm schedule').click();
  await expect(page.getByText(/Publishes May 13/)).toBeVisible();
  await button('Edit').click();
  page.once('dialog', dialog => dialog.accept());
  await button('Cancel schedule').click();
  await expect(page.locator('.admin-status')).toHaveText('Draft');
  await button('Edit').click();
  await button('Schedule').click();
  await date.fill('2030-05-13T09:00');
  await button('Confirm schedule').click();
  await button('Edit').click();
  await button('Publish now').click();
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  await expect(page.getByRole('link', { name: 'View Event' })).toHaveAttribute('target', '_blank');
  await expect(button('Copy Link')).toBeVisible();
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
  await page.getByLabel('Start', { exact: true }).fill('2030-05-15T10:00');
  await page.getByLabel('End', { exact: true }).fill('2030-05-15T12:00');
  await button('Schedule').click();
  await page.getByLabel(/Publish date and time/).fill('2030-05-13T09:00');
  await button('Confirm schedule').click();
  await expect(page.locator('.admin-status')).toHaveText('Scheduled');
  await button('Edit').click();
  await expect(button('Reschedule')).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(button('Save changes')).toBeVisible();
  const writes: unknown[] = [];
  page.on('request', req => { if (req.url().endsWith('/api/admin/events')) writes.push(req.postDataJSON()); });
  await page.getByLabel('Event title').fill('Manual update');
  await page.clock.fastForward(2000);
  await expect(page.getByText(/This event is live/)).toBeVisible();
  expect(writes).toHaveLength(0);
  await button('Save changes').click();
  await expect(page.locator('.admin-status')).toHaveText('Upcoming');
  expect(writes).toMatchObject([{ title: 'Manual update', published: true, publish_at: null }]);
});
