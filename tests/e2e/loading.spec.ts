import { expect, test, type Page } from '@playwright/test';
import { button, portal, visit } from './helpers';

/** Holds matching requests until the returned function is called. */
async function hold(page: Page, url: string | RegExp) {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const handler = async (route: import('@playwright/test').Route) => { await pending; await route.fallback(); };
  await page.route(url, handler);
  return async () => { release(); await page.unroute(url, handler); };
}

/** Admin pages that load their own data, with the request that fills them. */
const adminLoads: [string, RegExp][] = [
  ['dashboard', /\/api\/admin\/workspace/], ['events', /\/api\/admin\/workspace/], ['templates', /\/api\/admin\/workspace/], ['hosts', /\/api\/admin\/workspace/],
  ['attendance', /\/api\/admin\/events\/[^/]+\/attendance$/], ['subscribers', /\/api\/admin\/subscribers(\?|$)/], ['subscriber', /\/api\/admin\/subscribers\/a{32}/],
  ['social', /\/api\/admin\/social\/posts/], ['edit-post', /\/api\/admin\/social\/posts\/sp_draft/], ['analytics', /\/api\/admin\/social\/feed/],
  ['people', /\/api\/admin\/staff$/], ['roles', /\/api\/admin\/staff$/], ['settings', /\/api\/admin\/settings\/name-tag$/],
];

test('admin pages show a skeleton while they load, then their content', async ({ page }) => {
  test.setTimeout(180000);
  const { pages } = await portal(page);
  for (const [name, request] of adminLoads) {
    const release = await hold(page, request);
    await page.goto(pages[name]);
    // The portal has a loading screen of its own. Wait for it to go before looking at the page inside.
    if (!String(request).includes('workspace')) await expect(page.locator('.admin nav')).toBeAttached();
    const skeleton = page.locator('.calendar-skeleton').first();
    await expect.soft(skeleton, name + ' shows a skeleton').toBeVisible();
    if (await skeleton.count()) {
      expect.soft(await skeleton.evaluate(el => !!el.closest('[aria-hidden=true]')), name + ' hides its skeleton from screen readers').toBe(true);
      await expect.soft(page.locator('[role=status], [role=progressbar]').filter({ visible: true }).or(page.locator('.sr-only[role]')).first(), name + ' announces that it is loading').toBeAttached();
      expect.soft(await skeleton.locator('a, button, input').count(), name + ' has nothing to click while loading').toBe(0);
    }
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name + ' fits while loading').toBeLessThanOrEqual(1);
    await release();
    await expect.soft(page.locator('.calendar-skeleton'), name + ' replaces its skeleton').toHaveCount(0);
    await expect.soft(page.locator('.admin main h1').first(), name).toBeVisible();
  }
});

test('admin skeletons have the layout of the page that replaces them', async ({ page }) => {
  test.setTimeout(120000);
  const { pages } = await portal(page);
  /** Where the title, tabs, filters and first row are, and how wide. */
  const layout = () => page.evaluate(() => ['h1', '.admin-views', '.admin-filters', '.attendance-selection', '.admin-line'].map(part => {
    const box = document.querySelector('.admin main ' + part)?.getBoundingClientRect();
    return box ? { part, top: box.top + scrollY, left: box.left, width: part === 'h1' ? 0 : box.width } : { part };
  }));
  for (const name of ['events', 'templates', 'hosts', 'attendance', 'subscribers', 'people', 'roles']) {
    const seen: Record<string, Awaited<ReturnType<typeof layout>>> = {};
    const own = adminLoads.find(([page]) => page === name)![1];
    // First the whole portal, then the page inside it once the portal is there.
    for (const [stage, request] of [['portal', /\/api\/admin\/workspace/], ['page', own]] as const) {
      // Some pages load nothing of their own.
      if (stage === 'page' && String(own).includes('workspace')) continue;
      const release = await hold(page, request);
      await page.goto(pages[name]);
      await page.locator(stage === 'portal' ? '.admin-skeleton' : '.admin nav').waitFor({ state: 'attached' });
      await expect(page.locator('.admin main .admin-line').first()).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
      seen[stage] = await layout();
      await release();
    }
    await visit(page, pages[name]);
    const real = await layout();
    for (const [stage, parts] of Object.entries(seen)) for (const [i, part] of parts.entries()) for (const side of ['top', 'left', 'width'] as const)
      expect.soft(Math.abs((part[side] ?? -1) - (real[i][side] ?? -1)), `${name}: ${side} of ${part.part} in the ${stage} skeleton`).toBeLessThanOrEqual(4);
  }
});

test('admin pages explain a failed load once and offer Retry', async ({ page }) => {
  test.setTimeout(180000);
  const { pages } = await portal(page);
  // Without its data the whole portal shows sign in, and a post that can't be opened returns to the list with the reason.
  for (const [name, request] of adminLoads.filter(([name, request]) => name !== 'edit-post' && !String(request).includes('workspace'))) {
    const fail = (route: import('@playwright/test').Route) => route.fulfill({ status: 503, json: { message: 'The service is unavailable. Try again.' } });
    await page.route(request, fail);
    await page.goto(pages[name]);
    const alerts = page.locator('.admin main [role=alert]');
    await expect.soft(alerts, name + ' shows one error').toHaveCount(1);
    await expect.soft(page.locator('.calendar-skeleton'), name + ' stops loading').toHaveCount(0);
    const box = page.locator('.admin-load-error');
    await expect.soft(box, name + ' uses the shared error').toBeVisible();
    await page.unroute(request, fail);
    await button(page, 'Retry').first().click();
    await expect.soft(alerts, name + ' recovers').toHaveCount(0);
    await expect.soft(page.locator('.calendar-skeleton'), name + ' recovers').toHaveCount(0);
  }
});

test('public pages barely move when their content arrives', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium reports layout shift.');
  await page.addInitScript(() => {
    const shifts: number[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver(list => { for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!entry.hadRecentInput) shifts.push(entry.value); })
      .observe({ type: 'layout-shift', buffered: true });
  });
  for (const path of ['/', '/events', '/about', '/contact', '/events/neighborhood-coffee-meetup-a47023']) {
    const release = await hold(page, /\/api\/events/);
    await page.goto(path);
    await page.waitForTimeout(300);
    await release();
    await visitReady(page);
    await page.waitForTimeout(300);
    // Google counts up to 0.1 as good.
    expect.soft(await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts.reduce((a, b) => a + b, 0)), path).toBeLessThan(.1);
  }
});
const visitReady = (page: Page) => expect(page.locator('.calendar-skeleton')).toHaveCount(0);

test('every image on the homepage, in the mosaic and on About loads', async ({ page }) => {
  for (const path of ['/', '/about']) {
    await visit(page, path);
    const images = page.locator('main img');
    expect(await images.count(), path).toBeGreaterThan(2);
    expect(await images.evaluateAll(all => Promise.all(all.map(async el => {
      const img = el as HTMLImageElement;
      img.loading = 'eager';
      try { await img.decode(); return null; } catch { return img.currentSrc || img.src; }
    }))).then(all => all.filter(Boolean)), path).toEqual([]);
  }
});
