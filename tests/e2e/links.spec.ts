import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import site from '../../src/content/site.json' with { type: 'json' };
import { pages as sitePages } from '../../src/shared/pages';
import { brokenImages, portal, visit } from './helpers';

const social = (host: string) => /(^|\.)(instagram|tiktok|youtube|x|facebook|linkedin)\.com$/.test(host);
/** Either word keeps the other site from controlling this page. */
const safe = /noopener|noreferrer/;
const publicPages = ['/', '/events', '/about', '/contact', '/privacy', '/terms', '/confirm', '/qr-code', '/check-in', '/unknown-page'];

test('every public link leads somewhere, and other sites open safely', async ({ page, request, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'Links are the same in every browser.');
  test.setTimeout(180000);
  const { events, pastEvents } = await (await request.get('/api/events?include=past')).json();
  const visited = new Set([...publicPages, ...[...events, ...pastEvents].map((event: { slug: string }) => '/events/' + event.slug)]);
  const queue = [...visited];
  const problems: string[] = [];
  const outside = new Set<string>();
  while (queue.length) {
    const path = queue.shift()!;
    await visit(page, path);
    problems.push(...(await brokenImages(page)).map(src => `${path}: ${src} did not load`));
    const links = await page.evaluate(() => [...document.querySelectorAll<HTMLAnchorElement>('a')].map(a => ({
      text: (a.getAttribute('aria-label') ?? a.textContent ?? '').trim().slice(0, 40), raw: a.getAttribute('href'), href: a.href, target: a.target, rel: a.rel,
      missing: !!a.hash && a.origin === location.origin && a.pathname === location.pathname && !document.getElementById(decodeURIComponent(a.hash.slice(1))) })));
    for (const link of links) {
      const where = `${path}: “${link.text}” (${link.raw})`;
      if (!link.raw) { problems.push(where + ' has no address'); continue; }
      const url = new URL(link.href);
      if (link.missing) problems.push(where + ' points to a section that is not on the page');
      if (url.protocol === 'mailto:') {
        if (!link.raw.startsWith('mailto:' + site.email) && !link.raw.startsWith('mailto:?')) problems.push(where + ' is not the site’s email address');
      } else if (url.origin !== new URL(page.url()).origin) {
        outside.add(url.href);
        if (url.protocol !== 'https:') problems.push(where + ' is not secure');
        if (link.target !== '_blank' || !safe.test(link.rel)) problems.push(where + ' does not open safely in a new tab');
      } else if (!visited.has(url.pathname)) {
        visited.add(url.pathname);
        const response = await request.get(url.pathname);
        if (response.status() !== 200) problems.push(`${where} answers ${response.status()}`);
        else if (response.headers()['content-type']?.includes('text/html')) queue.push(url.pathname);
      }
    }
  }
  expect(problems).toEqual([]);
  expect(outside.size).toBeGreaterThan(4);
});

test('social links are the ones in site.json on every page', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'Links are the same in every browser.');
  // These sites block automated visits, so the addresses are compared and never opened.
  const expected = Object.values(site.socials).map(({ url }) => new URL(url).href);
  expect(Object.keys(site.socials)).toEqual(['instagram', 'tiktok', 'youtube', 'x', 'facebook', 'linkedin']);
  for (const { url } of Object.values(site.socials)) expect(social(new URL(url).hostname), url).toBe(true);
  for (const path of publicPages) {
    await visit(page, path);
    expect(await page.locator('.footer-socials a').evaluateAll(all => all.map(a => (a as HTMLAnchorElement).href)), path).toEqual(expected);
    const others = await page.locator('a:not(.footer-socials a)').evaluateAll(all => all.map(a => (a as HTMLAnchorElement).href));
    for (const href of others.filter(href => /^https?:/.test(href) && social(new URL(href).hostname))) expect(expected, path).toContain(href);
  }
});

test('old and unknown addresses are handled', async ({ request, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The server answers every browser the same way.');
  for (const [from, status, to] of [
    ['/partners', 308, '/contact'], ['/partners/?type=host', 308, '/contact?type=host'], ['/event-detail', 302, '/events'],
    ['/QR-code', 308, '/qr-code'], ['/QR-Code?ref=banner', 308, '/qr-code?ref=banner'],
    ['/events/legacy-link', 308, '/events/meetup-fa3902'], ['/events/sample-past-1', 308, '/events/neighborhood-coffee-meetup-a47023'],
  ] as const) {
    const response = await request.get(from, { maxRedirects: 0 });
    expect([response.status(), response.headers().location], from).toEqual([status, to]);
    expect((await request.get(to)).status(), to).toBe(200);
  }
  for (const path of ['/unknown-page', '/events/00000000000000000000000000000000']) expect((await request.get(path)).status(), path).toBe(404);
  const signedOut = await request.get('/admin/events', { maxRedirects: 0 });
  expect(signedOut.status()).toBe(302);
  expect(signedOut.headers().location).toMatch(/^\/admin/);
});

test('the sitemap lists every page meant for search engines', async ({ browserName, isMobile }) => {
  // Previews have an empty sitemap, so read the production build. `npm run test:all` makes one first.
  const file = 'dist/client/sitemap.xml';
  test.skip(browserName !== 'chromium' || isMobile || !existsSync(file), 'Needs a production build.');
  const listed = [...readFileSync(file, 'utf8').matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url);
  const hidden = ['/404', '/confirm', '/qr-code', '/check-in', '/event-detail'];
  expect(listed).toEqual(Object.keys(sitePages).filter(path => !hidden.includes(path)).map(path => new URL(path, site.url).href));
});

test('every admin link leads somewhere', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'Links are the same in every browser.');
  test.setTimeout(240000);
  const { pages } = await portal(page);
  const checked = new Set<string>();
  const problems: string[] = [];
  const found = new Map<string, string>();
  for (const [name, path] of Object.entries(pages)) {
    await visit(page, path);
    for (const link of await page.locator('a').evaluateAll(all => all.map(el => { const a = el as HTMLAnchorElement;
      return { text: (a.getAttribute('aria-label') ?? a.textContent ?? '').trim().slice(0, 40), href: a.href, raw: a.getAttribute('href'), target: a.target, rel: a.rel }; }))) {
      const where = `${name}: “${link.text}” (${link.raw})`;
      if (!link.raw) { problems.push(where + ' has no address'); continue; }
      const url = new URL(link.href);
      // Tests run on this address, and the portal links to the real site’s event pages.
      if (url.origin === site.url || url.origin !== new URL(page.url()).origin) {
        if (/^https?:/.test(url.protocol) && (link.target !== '_blank' || !safe.test(link.rel))) problems.push(where + ' does not open safely in a new tab');
      } else if (!found.has(url.pathname)) found.set(url.pathname, where);
    }
  }
  for (const [path, where] of found) {
    // The fake backend publishes only its own samples, so events made in this test have no public page.
    if (checked.has(path) || path.startsWith('/api/') || path.startsWith('/events/')) continue;
    checked.add(path);
    await page.goto(path);
    await expect(page.locator('.admin main h1, main h1').first(), where).toBeVisible();
    await expect(page.locator('.calendar-skeleton'), where).toHaveCount(0);
    if (/not found/i.test(await page.locator('main').innerText())) problems.push(where + ' leads to a missing page');
    if (await page.locator('main [role=alert]').count()) problems.push(where + ' shows an error: ' + await page.locator('main [role=alert]').first().innerText());
  }
  expect(problems).toEqual([]);
  expect(checked.size).toBeGreaterThan(20);
});
