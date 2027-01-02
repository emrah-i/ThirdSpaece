import { expect, test, type Page } from '@playwright/test';

const code = 'a'.repeat(20);
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('a registered guest finds their name and follows their name tag', async ({ page }) => {
  let state = 'waiting';
  let open = false;
  let matches = [{ id: 'one', ref: 'sealed-one', name: 'Jane D.' }, { id: 'two', ref: 'sealed-two', name: 'Janet L.' }];
  const sent: [string, Record<string, string>][] = [];
  await page.route('**/api/check-in/**', route => {
    const path = new URL(route.request().url()).pathname.replace('/api/check-in/', '');
    if (route.request().method() === 'POST') sent.push([path, route.request().postDataJSON()]);
    return route.fulfill(path === 'search' ? { json: { accepted: true, matches, more: false } } : path === 'pick' ? { status: 202, json: { accepted: true } }
      : path.startsWith('status/') ? { json: { state } } : { json: { title: 'Neighborhood Coffee Meetup', open } });
  });
  await page.goto('/check-in?code=' + code);
  const main = page.locator('.check-in-page');
  await expect(main.getByRole('heading', { name: 'Check-In Isn’t Open Yet' })).toBeVisible();
  open = true;
  await main.getByRole('button', { name: 'Try Again' }).click();
  await expect(main.getByText('Neighborhood Coffee Meetup')).toBeVisible();

  await main.getByRole('button', { name: 'Find Me' }).click();
  await expect(main.getByLabel('Name or Email')).toBeFocused();
  await main.getByLabel('Name or Email').fill('Jan');
  await main.getByRole('button', { name: 'Find Me' }).click();
  await expect(main.getByRole('heading', { name: 'Choose Your Name' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await main.getByRole('button', { name: 'Check in Jane D.' }).click();
  await expect(main.getByRole('heading', { name: 'Checking You In…' })).toBeVisible();
  expect(sent.map(([path, { website, token, key, ...body }]) => [path, body])).toEqual([['search', { code, query: 'Jan' }], ['pick', { code, ref: 'sealed-one' }]]);
  state = 'done';
  await expect(main.getByRole('heading', { name: 'You’re Checked In' })).toBeVisible();

  // Nobody found leads to signing up.
  await main.getByRole('button', { name: 'Check In Someone Else' }).click();
  matches = [];
  await main.getByLabel('Name or Email').fill('Nobody');
  await main.getByRole('button', { name: 'Find Me' }).click();
  await main.getByRole('button', { name: 'Sign Up Instead' }).click();
  await expect(main.getByLabel('Full Name')).toBeVisible();
});

test('a new guest signs up, and every sign-up has its own ID', async ({ page }) => {
  const sent: Record<string, string>[] = [];
  await page.route('**/api/check-in/' + code, route => route.fulfill({ json: { title: 'Neighborhood Coffee Meetup', open: true } }));
  await page.route('**/api/check-in', route => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 202, json: { accepted: true } }); });
  await page.route('**/api/check-in/status/*', route => route.fulfill({ json: { state: 'done' } }));
  await page.goto('/check-in?code=' + code);
  const main = page.locator('.check-in-page');
  for (const name of ['Jane Doe', 'Sam Lee']) {
    await main.getByRole('button', { name: 'Sign Up' }).click();
    // Only the selected choice is blue.
    await expect(main.getByRole('button', { name: 'Sign Up' })).toHaveCSS('background-color', 'rgb(38, 159, 255)');
    await expect(main.getByRole('button', { name: 'I’m Registered' })).toHaveCSS('background-color', 'rgb(29, 32, 37)');
    await expect(main.getByLabel('Full Name')).toHaveValue('');
    await main.getByRole('button', { name: 'Check In', exact: true }).click();
    await expect(main.getByLabel('Full Name')).toBeFocused();
    await main.getByLabel('Full Name').fill(name);
    await main.getByLabel('Email Address').fill('guest@example.test');
    await main.getByLabel('Company (Optional)').fill('Studio');
    expect(await fits(page)).toBe(true);
    await main.getByRole('button', { name: 'Check In', exact: true }).click();
    await expect(main.getByRole('heading', { name: 'You’re Checked In' })).toBeVisible();
    await main.getByRole('button', { name: 'Check In Someone Else' }).click();
  }
  expect(sent).toMatchObject([{ code, name: 'Jane Doe', company: 'Studio', id: expect.stringMatching(/^[a-f\d-]{36}$/) }, { name: 'Sam Lee' }]);
  expect(sent[1].id).not.toBe(sent[0].id);
});

test('a link without a valid code asks for another scan', async ({ page }) => {
  await page.goto('/check-in?code=guess');
  await expect(page.getByRole('heading', { name: 'Scan the Code Again' })).toBeVisible();
  await expect(page.locator('.check-in-page form')).toHaveCount(0);
});
