import { expect, test, type Locator } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { newEvent } from '../../src/admin/editor';
import { button, dialog, portal, visit } from './helpers';

test('attendance opens from upcoming and past events, exports, and prints separate vendor badges', async ({ page, request, isMobile, browserName }) => {
  const unauthenticated = await request.get('/admin/events/example/attendance', { maxRedirects: 0 });
  expect(unauthenticated.status()).toBe(302);
  expect(unauthenticated.headers().location).toContain('attendance');
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = 'true'; }; });
  await page.goto('/admin');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.getByLabel('Verification code').fill('012 345');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Upcoming Events' })).toBeVisible();
  // A size remembered by an earlier release must not replace the saved defaults.
  await page.addInitScript(() => localStorage.setItem('third-spaece-name-tag-dk-2205', '{"short":62,"long":86,"orientation":"landscape"}'));
  const vendorId = await page.evaluate(async () => {
    const result = await fetch('/api/admin/directory/vendors', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { name: 'Starbucks', logo: '/images/coffee-meetup-560.webp' } }),
    });
    if (!result.ok) throw new Error(await result.text());
    return (await result.json() as { id: string }).id;
  });

  const createEvent = async (title: string, year: number, url = '') => {
    const draft = {
      ...newEvent(), title, url, vendors: [vendorId], published: true,
      description: 'Meet your neighbors', address: { city: 'Washington' },
      start: year + '-04-10T10:00:00Z', end: year + '-04-10T13:00:00Z',
    };
    return page.evaluate(async item => {
      const response = await fetch('/api/admin/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item),
      });
      if (!response.ok) throw new Error(await response.text());
      return (await response.json() as { id: string }).id;
    }, draft);
  };
  const upcoming = await createEvent('Upcoming badge meetup', 2099, 'https://luma.com/badge-meetup');
  const past = await createEvent('Past badge meetup', 2020);

  await page.goto('/admin');
  await page.getByRole('button', { name: 'More actions for Upcoming badge meetup' }).click();
  await expect(page.locator('.admin-options:popover-open').locator('button, a'))
    .toHaveText([' View Event', 'Copy Link', 'QR Code', 'Create Social Post', 'Save as Template', 'Unpublish', 'Delete']);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Attendance' }).click();
  await expect(page).toHaveURL('/admin/events/' + upcoming + '/attendance');
  await expect(page.locator('main').getByRole('link', { name: /Events/ })).toHaveCount(0);
  const luma = page.getByRole('link', { name: 'luma.com/badge-meetup' });
  await expect(luma).toHaveAttribute('href', 'https://luma.com/badge-meetup');
  await expect(luma).toHaveAttribute('target', '_blank');
  await expect(page.getByLabel(/luma.*url/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sync from Luma' })).toBeVisible();
  await expect(page.getByRole('button', { name: /refresh/i })).toHaveCount(0);
  // The link ends the line with the title and date, and the button is centered beside the heading and that line.
  const intro = page.locator('.attendance-page .admin-main').first();
  await expect(intro.locator('p')).toHaveText(/^Upcoming badge meetup \(.*2099.*\) luma\.com\/badge-meetup$/);
  const centered = async () => {
    const [text, button] = [(await intro.boundingBox())!, (await page.getByRole('button', { name: 'Add Attendee' }).boundingBox())!];
    expect(button.y + button.height / 2).toBeCloseTo(text.y + text.height / 2, 0);
    expect(button.x).toBeGreaterThan(text.x + text.width);
  };
  if (!isMobile) {
    expect((await intro.locator('p').boundingBox())!.height).toBeLessThan(30);
    await centered();
  }
  for (const name of ['John', 'Jane']) {
    await page.getByRole('button', { name: 'Add Attendee' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading')).toHaveText('Add Attendee');
    await expect(dialog.getByLabel('Display name')).toHaveCount(0);
    await expect(dialog.getByLabel(/social/i)).toHaveCount(0);
    // Related fields share a line, and phones keep the same order in one column.
    const fields = ['First name', 'Last name', 'Company', 'Job title', 'Email', 'Event affiliation'];
    const boxes = await Promise.all(fields.map(async field => (await dialog.getByLabel(field).boundingBox())!));
    for (let i = 0; i < boxes.length; i++) {
      if (i && (isMobile || i % 2 === 0)) expect(boxes[i].y).toBeGreaterThan(boxes[i - 1].y + boxes[i - 1].height);
      else if (i) {
        expect(Math.abs(boxes[i].y - boxes[i - 1].y)).toBeLessThan(2);
        expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x + boxes[i - 1].width);
      }
    }
    // Only the first name is required.
    expect(await dialog.locator(':is(input, select):invalid').evaluateAll(all => all.map(field => (field as HTMLInputElement).name))).toEqual(['firstName']);
    await dialog.getByLabel('First name').fill(name);
    await dialog.getByLabel('Last name').fill('Smith');
    await dialog.getByLabel('Job title').fill('Manager');
    await dialog.getByLabel('Event affiliation').selectOption({ label: 'Starbucks (Vendor)' });
    await expect(dialog.getByLabel(/role/i)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Save Attendee' }).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect(page.getByText('2 shown, 0 checked in')).toBeVisible();

  // Email and links from Luma stay with the guest even though the row and form leave them out.
  const john = page.locator('.admin-line').filter({ has: page.getByRole('heading', { name: 'John Smith' }) });
  await page.evaluate(async (event) => {
    const url = '/api/admin/events/' + event + '/attendance';
    const roster = await (await fetch(url)).json() as { attendees: { id: string; overrides?: { firstName?: string } }[] };
    const row = roster.attendees.find(row => JSON.stringify(row).includes('"John"'))!;
    const response = await fetch(url + '/attendee', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.id, create: false, edits: { email: 'john@example.test', socials: 'https://www.linkedin.com/in/example' } }) });
    if (!response.ok) throw new Error(await response.text());
  }, upcoming);
  await page.reload();
  await john.getByRole('button', { name: 'Edit John Smith' }).click();
  await page.getByRole('dialog', { name: 'Edit Attendee' }).getByLabel('Company').fill('Bakery');
  await page.getByRole('button', { name: 'Save Attendee' }).click();
  await expect(john.locator('.admin-main p')).toHaveText(['Manager, Bakery, Starbucks (Vendor)']);
  // The word above the name says who is here.
  await expect(john.locator('.admin-status')).toHaveText('Not Checked In');
  await expect(john.locator('.admin-status')).toHaveCSS('color', 'rgb(255, 77, 79)');
  await expect(john).not.toContainText('example');

  const csvPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = await csvPromise;
  const csvFile = await readFile((await csv.path())!, 'utf8');
  expect(csvFile).toContain('"John Smith","John","Smith","john@example.test"');
  expect(csvFile).toContain('https://www.linkedin.com/in/example');
  const excelPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Excel' }).click();
  const excel = await excelPromise;
  expect(excel.suggestedFilename()).toMatch(/attendance\.xlsx$/);
  expect((await readFile((await excel.path())!)).subarray(0, 4).toString('hex')).toBe('504b0304');

  for (const name of ['John', 'Jane']) {
    const row = page.locator('.admin-line').filter({ has: page.getByRole('heading', { name: name + ' Smith' }) });
    await row.getByRole('button', { name: /^Name Tag for / }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.attendance-tag-name')).toHaveText(name + ' Smith');
    await expect(dialog.locator('.attendance-tag-role')).toHaveText('Vendor');
    // The vendor has a logo, but name tags never print one.
    await expect(dialog.getByLabel('Show logo')).toHaveCount(0);
    await expect(page.locator('.attendance-tag img')).toHaveCount(0);
    await expect(dialog.getByText('In the print dialog')).toHaveCount(0);
    // Full Name and First Name Only are fixed. Custom starts as the full name and keeps what is typed.
    const formats = dialog.getByRole('group', { name: 'Name Format' });
    const format = (text: string) => formats.getByRole('button', { name: text, exact: true });
    const printedName = dialog.getByLabel('Printed name');
    await expect(formats.getByRole('button')).toHaveText(['Custom', 'Full Name', 'First Name Only']);
    await expect(format('Full Name')).toHaveAttribute('aria-pressed', 'true');
    await expect(printedName).toHaveValue(name + ' Smith');
    await expect(printedName).not.toBeEditable();
    const [switchBox, dialogBox] = [(await formats.boundingBox())!, (await dialog.boundingBox())!];
    expect(switchBox.x + switchBox.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width);
    if (!isMobile) expect(switchBox.y).toBeLessThan((await dialog.getByText('Printed Name', { exact: true }).boundingBox())!.y);
    await format('Custom').click();
    await expect(printedName).toHaveValue(name + ' Smith');
    await printedName.fill('Dr. ' + name);
    await expect(dialog.locator('.attendance-tag-name')).toHaveText('Dr. ' + name);
    await format('First Name Only').click();
    await expect(format('Custom')).toHaveAttribute('aria-pressed', 'false');
    await expect(printedName).not.toBeEditable();
    await expect(dialog.locator('.attendance-tag-name')).toHaveText(name);
    await format('Custom').click();
    await expect(printedName).toHaveValue('Dr. ' + name);
    await format('First Name Only').click();
    await dialog.getByLabel('Show job title').check();
    await expect(dialog.locator('.attendance-tag-detail')).toHaveText('Manager');
    await expect(dialog.getByLabel('Printed role')).toHaveCount(0);
    await dialog.getByText('Label and Font Sizes (86 × 60 mm)').click();
    const reset = dialog.getByRole('button', { name: 'Reset to Defaults' });
    const size = (text: string) => dialog.getByLabel(text + ' Font Size (pt)');
    const drawn = (part: string) => dialog.locator('.attendance-tag-' + part).evaluate(el => parseFloat(getComputedStyle(el).fontSize) * 72 / 96);
    expect((await reset.boundingBox())!.height).toBeCloseTo((await dialog.getByLabel('Orientation').boundingBox())!.height, 0);
    // The label is one line and all four font sizes are the next, whatever this tag shows.
    const tops = async (...fields: Locator[]) => Promise.all(fields.map(async field => Math.round((await field.boundingBox())!.y)));
    if (!isMobile) {
      const sides = await tops(dialog.getByLabel('Short Side (mm)'), dialog.getByLabel('Long Side (mm)'), dialog.getByLabel('Orientation'));
      const fonts = await tops(size('Name'), size('Role'), size('Job Title'), size('Company'));
      expect(new Set(sides).size).toBe(1);
      expect(new Set(fonts).size).toBe(1);
      expect(fonts[0]).toBeGreaterThan(sides[0]);
    }
    await expect(size('Name')).toHaveValue('22');
    await size('Name').fill('30');
    await size('Role').fill('12');
    await size('Job Title').fill('14.5');
    expect(await drawn('name')).toBeCloseTo(30, 1);
    expect(await drawn('role')).toBeCloseTo(12, 1);
    expect(await drawn('detail')).toBeCloseTo(14.5, 1);
    await dialog.getByLabel('Short side (mm)').fill('40');
    await dialog.getByLabel('Orientation').selectOption('Portrait');
    await expect(dialog.getByText('Label and Font Sizes (40 × 86 mm)')).toBeVisible();
    await reset.click();
    await expect(dialog.getByText('Label and Font Sizes (86 × 60 mm)')).toBeVisible();
    await expect(size('Name')).toHaveValue('22');
    await expect(size('Job Title')).toHaveValue('9.5');
    const print = dialog.getByRole('button', { name: 'Print Name Tag' });
    await expect(print.locator('svg:first-child')).toHaveAttribute('data-icon', 'print');
    // The preview is the printed label, only scaled: every part has the same place, size and line breaks.
    await format('Custom').click();
    await printedName.fill('Alexandria Montgomery-Fitzgerald of Washington');
    // A long name starts smaller.
    await expect(size('Name')).toHaveValue('16');
    const parts = () => page.evaluate(() => ['.attendance-preview', '.attendance-print'].map(scope => {
      const tag = document.querySelector<HTMLElement>(scope + ' .attendance-tag')!;
      const outer = tag.getBoundingClientRect();
      return Array.from(tag.querySelectorAll<HTMLElement>('.attendance-tag-inner > *'), part => {
        const box = part.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(part);
        return [(box.x - outer.x) / outer.width, (box.y - outer.y) / outer.height, box.width / outer.width, box.height / outer.height,
          new Set(Array.from(range.getClientRects(), line => Math.round(line.y))).size];
      });
    }));
    // The print copy is hidden on screen, so show it only while measuring.
    const shown = await page.addStyleTag({ content: '.attendance-print { display: block !important; position: fixed; top: 0; left: 0; }' });
    const [preview, printed] = await parts();
    await shown.evaluate(style => (style as HTMLElement).remove());
    expect(preview).toHaveLength(3);
    preview.forEach((part, i) => part.forEach((value, j) => expect(value).toBeCloseTo(printed[i][j], 2)));
    await format('First Name Only').click();
    await print.click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
    await page.emulateMedia({ media: 'print' });
    const badge = await page.locator('.attendance-print .attendance-tag').boundingBox();
    expect(badge?.width).toBeCloseTo(86 * 96 / 25.4, 0);
    expect(badge?.height).toBeCloseTo(60 * 96 / 25.4, 0);
    if (browserName === 'chromium') {
      const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
      expect(pdf.match(/\/Type\s*\/Page\b/g), 'one label per print').toHaveLength(1);
    }
    await page.emulateMedia({ media: 'screen' });
    // Checking the guest in moves them to the other list.
    await button(page, 'Mark Checked In').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: / checked in\.$/ })).toBeVisible();
    await expect(row).toHaveCount(0);
  }
  await page.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Checked In' });
  await expect(page.getByText('2 shown, 2 checked in')).toBeVisible();
  await expect(john.getByRole('button').filter({ visible: true })).toHaveText(['Edit', 'Name Tag', '']);

  await page.goto('/admin/events');
  const dates = page.locator('.admin-events .admin-main p');
  await expect(dates.filter({ hasText: '2099' })).toHaveText(/^Apr 10, 2099 @ .+ \(2 signups\)$/);
  await expect(dates.filter({ hasText: '2020' })).toHaveText(/^Apr 10, 2020 @ .+ \(0 attendees\)$/);
  await page.goto('/admin/events?status=past');
  await page.getByRole('link', { name: 'Attendance' }).click();
  await expect(page).toHaveURL('/admin/events/' + past + '/attendance');
  await expect(page.getByText('To sync guests, add a Luma registration URL to this event.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync from Luma' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Attendee' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('First name').fill('Alex');
  await dialog.getByRole('button', { name: 'Save Attendee' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('1 shown, 1 checked in')).toBeVisible();
  await page.getByRole('button', { name: /^Name Tag for / }).click();
  await expect(dialog.locator('.attendance-tag-name')).toHaveText('Alex');
  await dialog.getByRole('button', { name: 'Close' }).click();
  // The list is up to date without a reload, also once the event is archived. The dashboard leaves counts out.
  await page.goBack();
  await expect(dates).toHaveText(/\(1 attendee\)$/);
  expect(await page.evaluate(async id => (await fetch('/api/admin/events/' + id + '/archive', { method: 'POST' })).ok, past)).toBe(true);
  await page.goto('/admin/events/archived');
  await expect(dates).toHaveText(/\(1 attendee\)$/);
  await page.goto('/admin');
  await expect(dates).toHaveText(/^Apr 10, 2099 @ [^(]+$/);

  // A long title wraps beside the button instead of pushing it down.
  const long = await createEvent('A long evening of coffee, conversation and new friends '.repeat(3).trim(), 2098, 'https://luma.com/long-evening');
  await page.goto('/admin/events/' + long + '/attendance');
  await expect(page.getByRole('button', { name: 'Add Attendee' })).toBeEnabled();
  if (!isMobile) await centered();
});

test('the Owner sets name tag defaults on the Settings page', async ({ page }) => {
  const { pages } = await portal(page);
  await page.goto(pages.people);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(pages.settings);
  const save = button(page, 'Save Changes');
  await expect(page.getByLabel('Short Side (mm)')).toHaveValue('60');
  await expect(page.getByLabel('Long Side (mm)')).toHaveValue('86');
  await expect(save).toBeDisabled();
  await page.getByLabel('Name Font Size (pt)').fill('28');
  await page.getByLabel('Role Font Size (pt)').fill('11');
  await button(page, 'First Name Only').click();
  await page.getByLabel('Show Job Title').check();
  await page.getByLabel('Show Role').uncheck();
  await expect(page.locator('.attendance-tag-inner > *')).toHaveText(['Alex', 'Event Manager']);
  await page.getByLabel('Short Side (mm)').fill('50');
  // The sample follows, and unsaved changes aren't lost by accident.
  expect(await page.locator('.attendance-tag-name').evaluate(el => parseFloat(getComputedStyle(el).fontSize) * 72 / 96)).toBeCloseTo(28, 1);
  await page.getByRole('link', { name: 'Roles', exact: true }).click();
  await button(page, 'Keep Editing').click();
  await expect(page).toHaveURL(pages.settings);
  await page.getByLabel('Long Side (mm)').fill('40');
  await save.click();
  await expect(page.getByRole('alert')).toHaveText('The short side can’t be longer than the long side.');
  await page.getByLabel('Long Side (mm)').fill('86');
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Name tag defaults saved.');
  await expect(save).toBeDisabled();

  await page.goto(pages.attendance);
  await button(page, 'Name Tag for Jane Rivera').click();
  const tag = dialog(page, 'Name Tag');
  await tag.getByText('Label and Font Sizes (86 × 50 mm)').click();
  await expect(tag.getByLabel('Name Font Size (pt)')).toHaveValue('28');
  await expect(button(page, 'First Name Only')).toHaveAttribute('aria-pressed', 'true');
  await expect(tag.locator('.attendance-tag-name')).toHaveText('Jane');
  await button(page, 'Close').click();

  // Name tags still work while the defaults can't be read.
  await page.route('**/api/admin/settings/name-tag', route => route.fulfill({ status: 503, json: { message: 'Unavailable' } }));
  await page.reload();
  await expect(page.getByText('Your name tag defaults could not load.')).toBeVisible();
  await button(page, 'Name Tag for Jane Rivera').click();
  await expect(tag.getByText('Label and Font Sizes (86 × 60 mm)')).toBeVisible();
});

test('guests are selected by clicking, printed together and checked in', async ({ page, browserName, isMobile }) => {
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = 'true'; }; });
  const { pages, events } = await portal(page);
  await page.evaluate(async event => {
    const response = await fetch('/api/admin/events/' + event + '/attendance/attendee', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: crypto.randomUUID(), create: true, edits: { firstName: 'Omar', lastName: 'Haddad' } }) });
    if (!response.ok) throw new Error(await response.text());
  }, events.upcoming);
  await page.goto(pages.attendance);
  const guest = (name: string) => page.locator('.attendance-roster .admin-line').filter({ hasText: name });
  const pick = (name: string) => page.getByRole('checkbox', { name: new RegExp('^' + name) });
  const bulk = button(page, 'Print Name Tags');
  await expect(bulk).toBeDisabled();
  await expect(bulk.locator('svg:first-child')).toHaveAttribute('data-icon', 'print');
  await expect(bulk).toHaveCSS('background-color', 'rgb(38, 159, 255)');

  // The whole row selects, from its left edge to just before the first button.
  const row = guest('Jane Rivera');
  await row.scrollIntoViewIfNeeded();
  const box = (await row.boundingBox())!;
  const edit = (await row.getByRole('button', { name: 'Edit' }).boundingBox())!;
  const top = isMobile ? 24 : box.height / 2;
  for (const [x, on] of [[14, true], [(isMobile ? box.width : edit.x - box.x) - 16, false], [box.width / 3, true]] as const) {
    await row.click({ position: { x, y: top } });
    await expect(pick('Jane')).toBeChecked({ checked: on });
  }
  await expect(page.getByText('1 selected')).toBeVisible();
  // The color fills the box from edge to edge, inside its 1px border.
  const list = (await page.locator('.attendance-roster').boundingBox())!;
  expect((await row.boundingBox())!.x - list.x).toBeCloseTo(1, 0);
  expect((await row.boundingBox())!.width).toBeCloseTo(list.width - 2, 0);
  // Searching keeps the selection, and the keyboard works too.
  await page.getByLabel('Search Guests').fill('Omar');
  await expect(row).toHaveCount(0);
  await pick('Omar').focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.getByLabel('Search Guests').fill('');
  await expect(pick('Jane')).toBeChecked();
  await button(page, 'Clear').click();
  await expect(bulk).toBeDisabled();
  await page.getByLabel('Select All').check();
  await expect(page.getByText('3 selected')).toBeVisible();

  // One set of settings for every tag.
  await bulk.click();
  const tags = dialog(page, 'Name Tags');
  await expect(tags.getByRole('group', { name: 'Name Format' }).getByRole('button')).toHaveText(['Full Name', 'First Name Only']);
  await expect(tags.locator('.attendance-tag-name')).toHaveText('Jane Rivera');
  await expect(tags.getByText('1 of 3')).toBeVisible();
  await expect(button(page, 'Previous Name Tag')).toBeDisabled();
  await tags.getByLabel('Show Job Title').check();
  await tags.getByText('Label and Font Sizes (86 × 60 mm)').click();
  await tags.getByLabel('Name Font Size (pt)').fill('30');
  const print = button(page, 'Print 3 Name Tags');
  const [last, action] = [(await tags.locator('.attendance-label-settings').boundingBox())!, (await print.boundingBox())!];
  expect(action.y - last.y - last.height).toBeGreaterThanOrEqual(24);
  await button(page, 'Next Name Tag').click();
  await expect(tags.locator('.attendance-tag-name')).toHaveText('Maximiliana Featherstonehaugh-Montgomery');
  const printed = page.locator('.attendance-print .attendance-tag');
  await expect(printed).toHaveCount(3);
  // The long name shrinks, and Omar has no job title to show.
  expect(await printed.locator('.attendance-tag-name').evaluateAll(all => all.map(el => (el as HTMLElement).style.fontSize))).toEqual(['30pt', '21.5pt', '30pt']);
  await expect(printed.nth(2).locator('.attendance-tag-detail')).toHaveCount(0);

  // Nobody is checked in without an answer, and only the two buttons close the question.
  const sent: string[] = [];
  page.on('request', request => { if (request.url().endsWith('/check-in')) sent.push(request.url()); });
  await print.click();
  const question = dialog(page, 'Check In Guests');
  await expect(tags).toHaveCount(0);
  await expect(question).toContainText('Mark these 3 guests as checked in?');
  await expect(question.getByRole('button')).toHaveText(['Not Checked In', 'Mark Checked In']);
  await expect(question.locator('button > svg:first-child')).toHaveCount(2);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(question).toBeVisible();
  const [no, yes] = [(await button(page, 'Not Checked In').boundingBox())!, (await button(page, 'Mark Checked In').boundingBox())!];
  const area = (await question.locator('.attendance-question').boundingBox())!;
  expect(no.y).toBeCloseTo(yes.y, 0);
  expect(no.x).toBeCloseTo(area.x, 0);
  expect(yes.x + yes.width).toBeCloseTo(area.x + area.width, 0);
  await expect(button(page, 'Mark Checked In')).toHaveCSS('background-color', 'rgb(38, 159, 255)');
  await button(page, 'Not Checked In').click();
  await expect(question).toHaveCount(0);
  await expect(page.getByText('3 shown, 0 checked in')).toBeVisible();
  await expect(page.getByText('3 selected')).toBeVisible();
  expect(sent).toEqual([]);

  // A failed check-in can be tried again without printing twice.
  await bulk.click();
  await page.route('**/check-in', route => route.fulfill({ status: 503, json: { message: 'Admin service unavailable. Try again.' } }), { times: 1 });
  await print.click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
  await expect(tags).toHaveCount(0);
  if (browserName === 'chromium') {
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g), 'one label per guest').toHaveLength(3);
  }
  await button(page, 'Mark Checked In').click();
  await expect(page.getByRole('alert')).toContainText('3 people aren’t checked in yet.');
  await button(page, 'Retry').click();
  // Every guest has a message and an Undo of their own.
  const messages = page.locator('.admin-message-row:not([inert]) .admin-message');
  const arrived = messages.filter({ hasText: / checked in\.$/ });
  await expect(arrived).toHaveCount(3);
  await expect(arrived.filter({ hasText: 'Jane Rivera checked in.' })).toHaveCount(1);
  await expect(page.locator('.attendance-print')).toHaveCount(0);
  await expect(page.getByText('No guests in this view.')).toBeVisible();
  await expect(page.getByText('0 selected')).toBeVisible();
  for (const left of [2, 1, 0]) {
    await arrived.first().getByRole('button', { name: 'Undo' }).click();
    await expect(arrived).toHaveCount(left);
    await expect(messages.filter({ hasText: '’s check-in undone.' })).toHaveCount(3 - left);
  }
  await expect(page.getByText('3 shown, 0 checked in')).toBeVisible();

  // Marking by hand is in the menu. Only taking someone back out asks first.
  const items = page.locator('.admin-options:popover-open').locator('button');
  await button(page, 'More actions for Jane Rivera').click();
  await expect(items).toHaveText(['Mark Attended', 'Delete']);
  await expect(items.first()).toHaveCSS('color', 'rgb(16, 185, 129)');
  await expect(page.locator('.admin-options:popover-open > div').nth(1)).toHaveCSS('border-top-width', '1px');
  await items.first().click();
  await expect(page.getByRole('status').filter({ hasText: 'Marked Jane Rivera as attended.' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Checked In' });
  await expect(guest('Jane Rivera').locator('.admin-status')).toHaveText('Checked In');
  await expect(guest('Jane Rivera').locator('.admin-status')).toHaveCSS('color', 'rgb(16, 185, 129)');
  await button(page, 'More actions for Jane Rivera').click();
  await expect(items).toHaveText(['Mark Unattended', 'Delete']);
  await expect(items.first()).toHaveCSS('color', 'rgb(255, 77, 79)');
  await items.first().click();
  await dialog(page, 'Mark Unattended').getByRole('button', { name: 'Mark Unattended' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Marked Jane Rivera as not attended.' })).toBeVisible();
  await expect(guest('Jane Rivera')).toHaveCount(0);
});

test('messages pop up over the page, stack, count down and can be kept or undone', async ({ page }) => {
  await page.clock.install();
  const { pages } = await portal(page);
  await visit(page, pages.attendance);
  const box = page.locator('.admin-message-row:not([inert]) .admin-message');
  const text = box.locator('p');
  const row = (name: string) => page.locator('.attendance-roster .admin-line').filter({ hasText: name });
  const heading = page.getByRole('heading', { name: 'Attendance' });
  const before = (await heading.boundingBox())!;
  const mark = async (name: string) => {
    await button(page, 'More actions for ' + name).click();
    // The menu takes its place in the next frame.
    await page.clock.runFor(50);
    await page.locator('.admin-options:popover-open button').first().click();
  };
  const other = 'Maximiliana Featherstonehaugh-Montgomery';
  await page.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'All Guests' });
  // Time only moves when the test says so.
  await page.clock.pauseAt(new Date(Date.now() + 60000));

  // The newest is on top, and nothing on the page moves.
  await mark('Jane Rivera');
  await expect(text).toHaveText(['Marked Jane Rivera as attended.']);
  await page.clock.runFor(3000);
  await mark(other);
  await expect(text).toHaveText(['Marked ' + other + ' as attended.', 'Marked Jane Rivera as attended.']);
  await page.evaluate(() => scrollTo(0, 0));
  expect((await heading.boundingBox())!.y).toBeCloseTo(before.y, 0);
  await expect(box.first()).toHaveCSS('background-color', 'rgb(29, 32, 37)');
  await expect(page.locator('.admin-message-ring')).toHaveCount(2);

  // The oldest leaves first, and a kept one stays until its timer resumes.
  await page.mouse.move(0, 0);
  await box.first().getByRole('button', { name: 'Keep Message' }).click();
  await page.mouse.move(0, 0);
  await page.clock.runFor(6000);
  await expect(text).toHaveText(['Marked ' + other + ' as attended.']);
  await page.clock.runFor(30000);
  await expect(box).toHaveCount(1);
  await box.getByRole('button', { name: 'Resume Timer' }).click();
  await page.mouse.move(0, 0);
  await page.clock.runFor(9000);
  await expect(page.locator('.admin-message')).toHaveCount(0);

  // Each Undo takes back its own change. The same words can show twice.
  const unmark = async (name: string) => {
    await mark(name);
    await page.getByRole('dialog').getByRole('button', { name: 'Mark Unattended' }).click();
  };
  await unmark('Jane Rivera');
  await expect(text).toHaveText(['Marked Jane Rivera as not attended.']);
  await unmark(other);
  await expect(box).toHaveCount(2);
  await box.last().getByRole('button', { name: 'Undo' }).click();
  await expect(text).toHaveText(['Marked Jane Rivera as attended.', 'Marked ' + other + ' as not attended.']);
  await expect(row('Jane Rivera').locator('.admin-status')).toHaveText('Checked In');
  await expect(row(other).locator('.admin-status')).toHaveText('Not Checked In');

  // An error has no timer and stays until it is dismissed.
  await page.route('**/check-in', route => route.fulfill({ status: 503, json: { message: 'Admin service unavailable. Try again.' } }), { times: 1 });
  await mark(other);
  const error = box.filter({ has: page.getByRole('alert') });
  await expect(error).toContainText('Admin service unavailable. Try again.');
  await expect(error.getByRole('button')).toHaveCount(1);
  await page.clock.runFor(30000);
  await expect(text).toHaveText(['Admin service unavailable. Try again.']);
  await error.getByRole('button', { name: 'Dismiss' }).click();
  await page.clock.runFor(300);
  await expect(page.locator('.admin-message')).toHaveCount(0);

  // Printing one name tag names the guest.
  await page.evaluate(() => { window.print = () => { window.dispatchEvent(new Event('afterprint')); }; });
  await button(page, 'Name Tag for ' + other).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Print/ }).click();
  await button(page, 'Mark Checked In').click();
  await expect(text).toHaveText([other + ' checked in.']);
  await box.getByRole('button', { name: 'Undo' }).click();
  await expect(text).toHaveText([other + '’s check-in undone.']);
});
