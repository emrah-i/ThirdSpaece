import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { newEvent } from '../../src/admin/editor';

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
  // A wide logo, as company wordmarks usually are.
  const logo = '/images/coffee-meetup-560.webp';
  await page.route('**' + logo, route => route.fulfill({ contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="100"><rect width="600" height="100"/></svg>' }));
  // The previous label size must not outlive the switch to DK-2205.
  await page.addInitScript(() => localStorage.setItem('third-spaece-name-tag-stock', '{"short":60,"long":86,"orientation":"landscape"}'));
  const vendorId = await page.evaluate(async logo => {
    const result = await fetch('/api/admin/directory/vendors', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { name: 'Starbucks', logo } }),
    });
    if (!result.ok) throw new Error(await result.text());
    return (await result.json() as { id: string }).id;
  }, logo);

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
  await expect(page.getByText('2 shown, 0 attended')).toBeVisible();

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
  await expect(john.locator('.admin-status')).toHaveText('Expected');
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
    await expect(dialog.getByAltText('Starbucks')).toBeVisible();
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
    await dialog.getByText('Label Settings (86 × 62 mm)').click();
    const reset = dialog.getByRole('button', { name: 'Reset to DK-2205' });
    const [button, field] = [(await reset.boundingBox())!, (await dialog.getByLabel('Orientation').boundingBox())!];
    expect(button.height).toBeCloseTo(field.height, 0);
    if (!isMobile) expect(button.y).toBeCloseTo(field.y, 0);
    await dialog.getByLabel('Short side (mm)').fill('40');
    await dialog.getByLabel('Orientation').selectOption('Portrait');
    await expect(dialog.getByText('Label Settings (40 × 86 mm)')).toBeVisible();
    await reset.click();
    await expect(dialog.getByText('Label Settings (86 × 62 mm)')).toBeVisible();
    const print = dialog.getByRole('button', { name: 'Print Name Tag' });
    await expect(print.locator('svg:first-child')).toHaveAttribute('data-icon', 'print');
    // The preview is the printed label, only scaled: every part has the same place, size and line breaks.
    await format('Custom').click();
    await printedName.fill('Alexandria Montgomery-Fitzgerald of Washington');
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
    expect(preview).toHaveLength(4);
    preview.forEach((part, i) => part.forEach((value, j) => expect(value).toBeCloseTo(printed[i][j], 2)));
    await format('First Name Only').click();
    await print.click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'true');
    await page.emulateMedia({ media: 'print' });
    const badge = await page.locator('.attendance-print .attendance-tag').boundingBox();
    expect(badge?.width).toBeCloseTo(86 * 96 / 25.4, 0);
    expect(badge?.height).toBeCloseTo(62 * 96 / 25.4, 0);
    if (browserName === 'chromium') {
      const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
      expect(pdf.match(/\/Type\s*\/Page\b/g), 'one label per print').toHaveLength(1);
    }
    await page.emulateMedia({ media: 'screen' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(row.getByRole('heading', { name: name + ' Smith' })).toBeVisible();
  }

  await john.getByRole('button', { name: 'Mark Attended' }).click();
  await expect(page.getByText('2 shown, 1 attended')).toBeVisible();
  await expect(john.getByRole('button')).toHaveText(['Edit', 'Name Tag', 'Delete']);
  await expect(page.getByRole('button', { name: 'Mark Attended' })).toHaveCount(1);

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
  await expect(page.getByText('1 shown, 1 attended')).toBeVisible();
  await page.getByRole('button', { name: /^Name Tag for / }).click();
  await expect(dialog.locator('.attendance-tag-name')).toHaveText('Alex');
  await expect(dialog.getByLabel('Show logo')).toHaveCount(0);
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
