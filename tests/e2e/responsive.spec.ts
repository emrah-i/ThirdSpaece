import { expect, test, type Page } from '@playwright/test';
import { brokenImages, layoutProblems, portal, visit } from './helpers';

const widths = [320, 375, 560, 768, 850, 1024, 1200, 1440, 1920];
/** Pictures of these sizes are kept for a person to look through. */
const pictured = [375, 768, 1440];

const sizes = (page: Page, browserName: string, isMobile: boolean, project: string) =>
  browserName === 'chromium' && !isMobile ? widths.map(width => ({ width, height: width < 768 ? 800 : 1000 }))
    // Tablets turn, so check them both ways.
    : project === 'ipad' ? [{ width: 810, height: 1080 }, { width: 1080, height: 810 }] : [page.viewportSize()!];

async function check(page: Page, name: string, size: { width: number; height: number }, project: string, touch: boolean) {
  await page.setViewportSize(size);
  // Container queries and scripts that measure the page need a moment after a resize.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  if (project !== 'chromium' || pictured.includes(size.width))
    await page.screenshot({ path: `playwright-report/screens/${project}/${name}-${size.width}.jpg`, type: 'jpeg', quality: 70, fullPage: true });
  const problems = await layoutProblems(page, touch && size.width < 768);
  return problems.map(problem => `${name} at ${size.width}px: ${problem}`);
}

test('public pages fit every screen', async ({ page, browserName, isMobile }, { project }) => {
  test.setTimeout(240000);
  const { events, pastEvents } = await (await page.request.get('/api/events?include=past')).json();
  const pages = { home: '/', events: '/events', about: '/about', contact: '/contact', privacy: '/privacy', terms: '/terms', confirm: '/confirm', qr: '/qr-code', 'check-in': '/check-in', missing: '/unknown-page',
    'event-upcoming': '/events/' + events[0].slug, 'event-past': '/events/' + pastEvents[0].slug, 'event-people': '/events/socials-ddeeff', 'event-days': '/events/weekend-ddff11', 'event-gallery': '/events/recap-gallery-c7db21' };
  await page.route('**/api/media/*', route => route.fulfill({ path: 'public/images/cafe-friends-560.webp', contentType: 'image/webp' }));
  const problems: string[] = [];
  for (const [name, path] of Object.entries(pages)) {
    await visit(page, path);
    problems.push(...(await brokenImages(page)).map(src => `${name}: ${src} did not load`));
    for (const size of sizes(page, browserName, isMobile, project.name)) problems.push(...await check(page, name, size, project.name, true));
  }
  expect(problems).toEqual([]);
});

test('admin pages fit every screen', async ({ page, browserName, isMobile }, { project }) => {
  test.setTimeout(480000);
  const { pages, overlays } = await portal(page);
  const problems: string[] = [];
  for (const [name, path] of Object.entries({ ...pages, ...overlays })) {
    await visit(page, path);
    if (name in overlays) await expect(page.locator('dialog[open]')).toBeVisible();
    problems.push(...(await brokenImages(page)).map(src => `${name}: ${src} did not load`));
    for (const size of sizes(page, browserName, isMobile, project.name)) problems.push(...await check(page, 'admin-' + name, size, project.name, false));
  }
  expect(problems).toEqual([]);
});
