import { expect, test } from '@playwright/test';
import { newEvent } from '../../src/admin/editor';
import { button, dialog, portal, visit } from './helpers';

test('the walk-in QR code is created once in production, and only shown elsewhere', async ({ page }) => {
  await portal(page);
  const event = await page.evaluate(async item => (await (await fetch('/api/admin/events', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item),
  })).json() as { id: string }).id, { ...newEvent(), title: 'Walk-in meetup', url: 'https://luma.com/walk-in-meetup' });
  const link = 'https://thirdspaece.com/check-in?code=' + 'a'.repeat(20);
  let production = false;
  let created = 0;
  await page.route('**/attendance/walk-in-code', route => {
    if (route.request().method() === 'POST') created++;
    return route.fulfill({ json: { link: created ? link : null, create: production } });
  });
  await visit(page, '/admin/events/' + event + '/attendance');
  const open = () => button(page, 'Walk-In QR Code').click();
  const modal = dialog(page, 'Walk-In QR Code');

  await open();
  await expect(modal.getByText(/Create it in the portal on thirdspaece\.com/)).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Create QR Code' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  production = true;
  await open();
  await modal.getByRole('button', { name: 'Create QR Code' }).click();
  await expect(modal.getByRole('img', { name: /QR code/ })).toBeVisible();
  await expect(modal.getByText('No Ticket? Check In Here')).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Create QR Code' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');

  await open();
  await expect(modal.getByRole('button', { name: 'Print' })).toBeVisible();
  expect(created).toBe(1);
  // The poster is the only thing on paper.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.attendance-print .walk-in-poster')).toBeVisible();
  await expect(page.locator('.admin')).toBeHidden();
});
