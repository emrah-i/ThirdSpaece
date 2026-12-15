import { expect, test } from '@playwright/test';

test('event discovery, example listings, FAQ and carousel', async ({ page, browserName }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /^Built for creators, founders/ })).toBeVisible();
  await expect(page.locator('.hero .eyebrow')).toHaveText('Make Plans, Meet People');
  await expect(page.locator('.hero .eyebrow svg')).toHaveCount(0);
  await page.getByRole('link', { name: 'See Upcoming Events' }).click();
  await expect(page).toHaveURL(/#events$/);
  await expect(page.locator('.event-card')).toHaveCount(3);
  const poster = page.locator('.cards .event-card').first();
  await expect(poster.locator('img')).toHaveCSS('aspect-ratio', '2 / 3');
  const details = poster.getByRole('button', {name:'View Details for Coffee meetup'});
  const buttonBox = await details.boundingBox();
  const actionWidth = await poster.locator('.event-action').evaluate(element => {
    const style = getComputedStyle(element);
    return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  expect(Math.abs(buttonBox!.width - actionWidth)).toBeLessThan(1);
  await details.click();
  const dialog = page.getByRole('dialog', {name:'Coffee meetup'});
  await expect(dialog).toContainText('Washington, DC');
  await expect(dialog).toContainText('local preview only');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(details).toBeFocused();
  await details.click();
  await dialog.getByRole('button', {name:'Close'}).click();
  await expect(details).toBeFocused();
  await page.getByText('Can I come on my own?').click();
  await expect(page.getByText(/Absolutely/)).toBeVisible();
  await expect(page.locator('details[open] [data-icon=minus]')).toHaveCSS('opacity', '1');
  const gallery = page.getByRole('region', {name: 'Community photos'});
  await expect(gallery.getByRole('button')).toHaveCount(0);
  await expect(gallery.locator('.indicators')).toHaveCount(0);
  await gallery.press('ArrowRight');
  await expect(page.locator('.slide.current img')).toHaveAttribute('src', /friends-at-the-table/);
  await gallery.press('ArrowLeft');
  await expect(page.locator('.slide.current img')).toHaveAttribute('src', /coffee-meetup/);
  await page.getByRole('link', { name: 'Full Calendar' }).click();
  await expect(page.locator('.calendar:not(.past-calendar) .event-card')).toHaveCount(4);
  const past = page.getByRole('region', { name: 'Past Events' });
  await expect(past.locator('.event-card')).toHaveCount(8);
  const pastFixtures = await page.evaluate(() => Array.from(document.querySelectorAll('.past-calendar .event-card'), row => ({
    link: row.getAttribute('href'),
    title: row.querySelector('h3')?.textContent,
    date: row.querySelector('time')?.dateTime,
    venue: row.querySelector('.event-info p:last-child')?.textContent,
  })));
  for (const key of ['link', 'title', 'date', 'venue'] as const) {
    const values = pastFixtures.map(event => event[key]);
    expect(values.every(Boolean)).toBe(true);
    expect(new Set(values).size).toBe(8);
  }
  await expect(page.locator('.calendar img')).toHaveCount(0);
  await expect(page.locator('.calendar a.event-card')).toHaveCount(12);
  await expect(page.locator('.calendar .row-action').first()).toHaveCSS('color', 'rgb(189, 189, 189)');
  await expect(page.locator('.calendar .row-action svg')).toHaveCount(12);
  await expect(page.locator('.calendar .row-action svg').first()).toHaveAttribute('data-icon', 'arrow-right');
  await expect(past.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Local preview');
  const row = page.locator('.calendar a.event-card').first();
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/events\/sample-upcoming-1$/);
  await expect(page.getByRole('heading', {level:1, name:'Coffee meetup'})).toBeVisible();
  await expect(page.locator('.event-detail .eyebrow')).toHaveCount(0);
  const register = page.locator('.event-actions .luma-action');
  await expect(register).toHaveAccessibleName('Register on Luma');
  await expect(register).toHaveAttribute('href', 'https://luma.com/');
  await expect(register.locator('svg')).toHaveCSS('width', '16px');
  const back = (await page.locator('.event-back').boundingBox())!;
  const button = (await register.boundingBox())!;
  expect(button.x).toBeGreaterThan(back.x + back.width);
  expect(button.y).toBeCloseTo(back.y, 0);
  const calendar = page.getByRole('button', { name: 'Add to Calendar' });
  await calendar.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Google Calendar')).toHaveAttribute('href', /calendar.google.com.*Coffee/);
  await expect(page.getByText('Outlook Calendar')).toHaveAttribute('href', /outlook.live.com.*Coffee/);
  await page.keyboard.press('Escape');
  await expect(calendar).toBeFocused();
  await calendar.click();
  const download = page.waitForEvent('download');
  await page.getByText(/Download .ics/).click();
  expect((await download).suggestedFilename()).toBe('third-spaece.ics');
  await page.getByRole('button', { name: 'Get Directions' }).click();
  const venue = await page.locator('.event-fact p').innerText();
  for (const [label, param] of [['Google Maps', 'destination'], ['Apple Maps', 'daddr']]) {
    const href = await page.getByText(label).getAttribute('href');
    expect(new URL(href!).searchParams.get(param)).toBe(venue);
  }
  await page.locator('.event-facts-header').click();
  await expect(page.getByText('Apple Maps')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Event Description' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', {level:1, name:'Coffee meetup'})).toBeVisible();
  await page.getByRole('link', {name:'Back to Events'}).click();
  await past.locator('a.event-card').first().click();
  await expect(page).toHaveURL(/\/events\/sample-past-1$/);
  await expect(page.getByRole('heading', {level:1, name:'Neighborhood Coffee Meetup'})).toBeVisible();
  await expect(page.getByText('Juniper Reading Room, Washington, DC')).toBeVisible();
  const shell = (await page.locator('.event-detail').boundingBox())!;
  const header = (await page.locator('.header-row').boundingBox())!;
  const media = (await page.locator('.event-detail-photo').boundingBox())!;
  const host = (await page.locator('.event-host').boundingBox())!;
  const body = (await page.locator('.event-detail-heading').boundingBox())!;
  expect(shell.width).toBe(header.width);
  expect(media.width).toBe(host.width);
  expect(media.width).toBe(page.viewportSize()!.width < 768 ? shell.width : 400);
  expect(body.x + body.width).toBeCloseTo(shell.x + shell.width, 0);
  await expect(page.getByText(/swap local recommendations/)).toBeVisible();
  await expect(page.locator('.event-detail .eyebrow')).toHaveCount(0);
  await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toBeVisible();
  await expect(page.locator('.event-detail-facts h3')).toHaveText(['Date and Time', 'Location', 'Vendors']);
  await expect(page.locator('.event-detail-media h2')).toHaveText(['Hosted By', 'Speakers']);
  await expect(page.locator('.event-host .org-separator')).toHaveText(',');
  await expect(page.locator('.event-detail-facts .org-separator')).toHaveText(',');
  const vendor = page.getByRole('link', {name: 'Juniper Reading Room'});
  await expect(vendor).toHaveAttribute('href', 'https://www.instagram.com/');
  await vendor.focus();
  // WebKit uses Option-Tab to include links in keyboard navigation.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.locator('.event-detail-facts a').last()).toBeFocused();
  await expect(page.locator('.event-detail-facts a').last()).toHaveCSS('color', 'rgb(30, 144, 255)');
  await expect(page.locator('.event-host a').last()).toHaveAttribute('href', 'https://www.linkedin.com/');
  await expect(page.locator('.event-speakers img')).toHaveCount(2);
  await expect(page.locator('.event-agenda time')).toHaveCount(3);
  for (const name of ['Hosted By', 'Event Recap', 'Speakers']) {
    await expect(page.getByRole('heading', {name})).toBeVisible();
  }
  const missing = await page.goto('/events/00000000000000000000000000000000');
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole('heading', {level:1,name:'Event Not Found'})).toBeVisible();
  expect(errors).toEqual([]);
});

test('responsive navigation, escape and join link', async ({ page }) => {
  await page.goto('/about');
  const menu = page.getByRole('button', {name: 'Open menu'});
  if (await menu.isVisible()) {
    await expect(menu.locator('svg')).toHaveAttribute('data-icon', 'bars');
    await menu.click();
    await expect(page.getByRole('button', {name:'Close menu'}).locator('svg')).toHaveAttribute('data-icon', 'xmark');
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await menu.click();
  }
  const links = page.getByRole('navigation', {name:'Main'}).getByRole('link');
  await expect(links).toHaveText(['Events', 'About', 'Contact']);
  await page.getByRole('navigation', {name:'Main'}).getByRole('link', {name:'Contact'}).click();
  await expect(page).toHaveURL(/\/contact$/);
  await page.getByRole('banner').getByText('Join Us').click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('heading', {name:'Events in the DMV'})).toBeInViewport();
  const mobile = await menu.isVisible();
  if (mobile) await menu.click();
  const main = page.getByRole('navigation', {name:'Main'});
  await expect(main.getByRole('link', {name:'FAQs'})).toHaveCount(0);
  if (mobile) await page.keyboard.press('Escape');
  const footer = page.getByRole('contentinfo');
  const topRow = footer.locator('.footer-main');
  const bottomRow = footer.locator('.footer-line');
  await expect(topRow.getByRole('link', {name: 'Third Spæce home'})).toHaveAttribute('href', '/');
  await expect(topRow.getByRole('link', {name: 'hello@thirdspaece.com'})).toHaveAttribute('href', 'mailto:hello@thirdspaece.com');
  await expect(bottomRow).toContainText('©');
  await expect(bottomRow.getByRole('link')).toHaveText(['Terms', 'Privacy']);
  await expect(footer.getByRole('link', {name: 'Join Us'})).toHaveCount(0);
  await expect(footer.getByRole('link', {name: 'Events'})).toHaveCount(0);
  const socials = topRow.getByRole('navigation', {name:'Social Media'});
  for (const [name, href] of [
    ['Instagram', 'https://www.instagram.com/'],
    ['TikTok', 'https://www.tiktok.com/'],
    ['LinkedIn', 'https://www.linkedin.com/'],
  ]) {
    const link = socials.getByRole('link', {name});
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveText(name);
    const icon = (await link.locator('svg').boundingBox())!;
    const label = (await link.locator('span').boundingBox())!;
    expect(Math.abs(icon.y + icon.height / 2 - label.y - label.height / 2)).toBeLessThan(1);
    await link.focus();
    await expect(link.locator('span')).toHaveCSS('background-image', 'none');
    await expect(link.locator('span')).toHaveCSS('text-decoration-line', 'none');
    await expect(link.locator('svg')).toHaveCSS('fill', 'rgb(30, 144, 255)');
    await expect(link.locator('span')).toHaveCSS('color', 'rgb(30, 144, 255)');
  }
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    const instagram = socials.getByRole('link', {name: 'Instagram'});
    await instagram.hover();
    await expect(instagram).toHaveCSS('color', 'rgb(30, 144, 255)');
    await expect(instagram.locator('span')).toHaveCSS('background-image', 'none');
  }
  const socialBox = (await socials.boundingBox())!;
  const footerBox = (await footer.boundingBox())!;
  expect(Math.abs(socialBox.x + socialBox.width / 2 - footerBox.x - footerBox.width / 2)).toBeLessThan(1);
  await page.goto('/#faqs');
  await expect(page.locator('#faqs h2')).toBeInViewport();
  await expect(page.getByRole('button', {name: 'Close menu'})).toHaveCount(0);
  await page.locator('.ribbon-link').first().click();
  await expect(page).toHaveURL(/\/events$/);
});

test('subscriber explicitly confirms and preview sends no emails', async ({ page }) => {
  let count = 0;
  page.on('request', req => { if (req.url().endsWith('/api/subscribe/confirm')) count++; });
  await page.goto('/confirm#' + 'A'.repeat(100));
  const confirm = page.getByRole('button', {name:'Confirm Subscription'});
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(/\/confirm$/);
  expect(count).toBe(0);
  await confirm.click();
  await expect(page.getByRole('status')).toContainText('Local preview');
  expect(count).toBe(1);
  await page.goto('/confirm#bad');
  await expect(page).toHaveURL(/\/confirm$/);
  await expect(page.getByRole('link', {name: 'browse events'})).toHaveAttribute('href', '/events');
  await page.reload();
  await expect(page.getByText(/Open the confirmation link/)).toBeVisible();
});

test('host and general inquiries work and preserve input on errors', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', {name:'Host With Us', exact: true}).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  for (const topic of ['venue', 'accessibility']) {
    if (topic !== 'venue') await page.goto('/contact');
    await page.getByLabel('Your Name').fill('Test Visitor');
    await page.getByLabel('Email Address').fill('visitor@example.com');
    const reason = page.getByLabel('Reason for Reaching Out');
    await expect(reason).toHaveValue('');
    await reason.selectOption(topic);
    await page.getByRole('textbox', {name: 'Message'}).fill('A test inquiry');
    const send = page.getByRole('button', {name:'Send Message'});
    let key: string | undefined;
    await page.route('**/api/inquiries', route => {
      key = route.request().postDataJSON().key;
      return route.fulfill({status: 503, json: { message:'Please try again.' }});
    }, {times: 1});
    await send.click();
    await expect(page.getByRole('alert')).toHaveText('Please try again.');
    const pending = page.waitForRequest('**/api/inquiries');
    await send.click();
    const req = await pending;
    expect(req.postDataJSON()).toMatchObject({key, topic, message: 'A test inquiry'});
    await expect(page.getByRole('status')).toContainText('No email was sent');
  }
});

test('calendar rows link to event details and handle empty and unavailable feeds', async ({ page }) => {
  await page.route('**/api/events?include=past', r => r.fulfill({json:{events:[{
    id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', title:'Test gathering', location:'Bethesda', start:'2030-07-04T16:00:00Z', timeZone:'America/New_York', allDay:false, url:'https://luma.com/test',
  }], pastEvents: [{
    id:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', title:'Past coffee meetup', location:'Washington, DC', start:'2020-04-05T16:00:00Z',
    timeZone:'America/New_York', allDay:false, url:'https://luma.com/past-event',
  }]}}), {times:1});
  await page.goto('/events');
  const row = page.getByRole('link', {name:'View Details for Test gathering'});
  await expect(row).toHaveClass('event-card');
  await expect(row).toHaveAttribute('href','/events/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await row.hover();
    await expect(row).toHaveCSS('background-color', 'rgb(36, 36, 36)');
    await expect(row.locator('.row-action')).toHaveCSS('color', 'rgb(30, 144, 255)');
    await expect(row.locator('.row-action svg')).toHaveCSS('color', 'rgb(30, 144, 255)');
  }
  await expect(page.locator('.calendar:not(.past-calendar) .event-card')).toContainText('12:00');
  const past = page.getByRole('region', {name:'Past Events'});
  await expect(past.getByRole('link', {name:'View Details for Past coffee meetup'})).toHaveAttribute('href', '/events/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  const pastRow = past.locator('.event-card');
  const pastAction = past.locator('.row-action');
  await expect(pastAction).toHaveText('View');
  await expect(pastAction).toHaveCSS('color', 'rgb(189, 189, 189)');
  await pastRow.focus();
  await expect(pastAction).toHaveCSS('color', 'rgb(30, 144, 255)');
  await expect(pastAction.locator('svg')).toHaveCSS('color', 'rgb(30, 144, 255)');
  await expect(pastAction).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.calendar img')).toHaveCount(0);
  await page.route('**/api/events?include=past', r=>r.fulfill({json:{events:[]}}), {times:1});
  await page.goto('/events');
  await expect(page.getByText('New Dates Are on the Way')).toBeVisible();
  await expect(past).toHaveCount(0);
  await page.route('**/api/events?include=past', r=>r.fulfill({status:503}));
  await page.reload();
  await expect(page.getByText('We Couldn’t Load the Calendar')).toBeVisible();
  await expect(page.getByText('Please try again shortly.')).toBeVisible();
  await expect(page.getByText('Get Event Updates')).toHaveCount(0);
});

test('all page layouts fit their viewport with prerendered headings', async ({ page, browserName, isMobile }) => {
  const widths = browserName === 'chromium' && !isMobile ? [320,375,680,768,900,1024,1512] : [page.viewportSize()!.width];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width >= 1400 ? 1200 : 850 });
    for (const path of ['/', '/events', '/about', '/contact', '/confirm', '/privacy', '/terms', '/unknown-page']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(path === '/unknown-page' ? 404 : 200);
      expect(response?.headers()['x-robots-tag']).toContain('noindex');
      await expect(page.locator('h1')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      if (path === '/about') {
        await expect(page.locator('.snapshots-left img')).toHaveCount(3);
        await expect(page.locator('.snapshots-right img')).toHaveCount(3);
        await expect(page.locator('h1')).toHaveText('A Place to Belong');
        await expect(page.locator('.mission-story')).toContainText('Islam');
        const about = (await page.locator('.about-page').boundingBox())!;
        expect(about.y + about.height).toBeCloseTo((await page.locator('footer').boundingBox())!.y, 0);
        const story = (await page.locator('.mission-story').boundingBox())!;
        const overlaps = await page.locator('.snapshots img').evaluateAll((photos, box) => photos.some(photo => {
          const rect = photo.getBoundingClientRect();
          return rect.right > box.x && rect.left < box.x + box.width && rect.bottom > box.y && rect.top < box.y + box.height;
        }), story);
        expect(overlaps).toBe(false);
        await expect(page.locator('.snapshots img').first()).toHaveCSS('border-bottom-width', width < 768 ? '20px' : '28px');
        await expect(page.getByRole('heading', { name: 'What We Do' })).toHaveCount(0);
      }
      if (path === '/contact') {
        await expect(page.locator('#contact-form input[name=name]')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path + ' ' + width).toBeLessThanOrEqual(1);
      const mobile = width < 768;
      await expect(page.locator('.header-row')).toHaveCSS('height', mobile ? '60px' : '64px');
      const logo = (await page.locator('.wide-logo').boundingBox())!;
      expect(logo.width).toBeCloseTo(mobile ? Math.min(152, width * .46) : 184, 0);
      await expect(page.locator('.join-link')).toHaveCSS('font-size', '16px');
      await expect(page.locator('.topbar nav')).toHaveCSS('font-size', '16px');
      await expect(page.locator('a[href$="#join"], #join, .subscribe')).toHaveCount(0);
      if (path !== '/contact') await expect(page.locator('input[type=email]')).toHaveCount(0);
      if (width >= 1264) await expect(page.locator('.header-row')).toHaveCSS('width', '1200px');
      const titleSize = path === '/' ? (mobile ? 40 : 60) : (mobile ? 32 : 42);
      await expect(page.locator('h1')).toHaveCSS('font-size', titleSize + 'px');
      await expect(page.locator('h1')).toHaveCSS('font-weight', '700');
      const lead = page.locator('.lead').first();
      if (await lead.count()) await expect(lead).toHaveCSS('font-size', mobile ? '16px' : '18px');
      if (path === '/events') await expect(page.locator('h2').first()).toHaveCSS('font-size', titleSize + 'px');
      if (path === '/contact') await expect(page.locator('h1')).toHaveText('Say Hello');
      if (path === '/') {
        for (const heading of await page.locator('.page-intro h2').all()) {
          await expect(heading).toHaveCSS('font-size', mobile ? '32px' : '42px');
          await expect(heading).toHaveCSS('text-align', 'center');
        }
        await expect(page.locator('.cards h3').first()).toHaveCSS('font-size', mobile ? '20px' : '22px');
        await expect(page.locator('.cards .event-card').first()).toBeVisible();
        await expect(page.locator('.slide.current img')).toHaveCSS('mask-image', /^linear-gradient/);
        await expect(page.locator('.hero-audiences')).toHaveCSS('text-align', 'left');
        await expect(page.locator('.faq summary').first()).toHaveCSS('min-height', mobile ? '56px' : '68px');
        const photo = await page.locator('.slide.current img').boundingBox();
        expect(Math.abs(photo!.x + photo!.width / 2 - width / 2)).toBeLessThan(2);
        expect(photo!.height).toBeGreaterThanOrEqual(mobile ? 260 : 340);
        expect(Math.abs(photo!.width + (mobile ? 10 : 14) - width * (mobile ? .84 : .42))).toBeLessThan(2);
        const neighbors = await page.locator('.slide.adjacent img').evaluateAll(images =>
          images.map(img => img.getBoundingClientRect()).sort((a, b) => a.x - b.x));
        expect(neighbors[0].right).toBeLessThan(photo!.x);
        expect(neighbors[1].left).toBeGreaterThan(photo!.x + photo!.width);
      }
      if (path === '/events') {
        await expect(page.locator('.calendar:not(.past-calendar) .event-card time')).toHaveCount(4);
      }
    }
  }
});

test('desktop photos extend to the fold and fade directly into events', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The gallery fills the remaining viewport height on desktop.');
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[1280,720], [1440,900], [1920,1080], [2560,1440]]) {
    await page.setViewportSize({ width, height });
    const gallery = (await page.locator('.gallery').boundingBox())!;
    const photo = (await page.locator('.slide.current img').boundingBox())!;
    const events = (await page.locator('#events').boundingBox())!;
    expect(gallery.width).toBe(width);
    expect(photo.y + photo.height).toBeCloseTo(height, 0);
    expect(events.y).toBeCloseTo(height, 0);
  }
});

test('keyboard users can skip navigation and reach the gallery', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', {name: 'Skip to content'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.locator('.hero .text-link').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('.gallery')).toBeFocused();
  await expect(page.locator('img:not([alt])')).toHaveCount(0);
  await page.evaluate(() => Promise.all(Array.from(document.images, image => {
    image.loading = 'eager';
    return image.decode();
  })));
});

test('motion-enabled reveal leaves the page usable', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/', {waitUntil:'networkidle'});
  const scrollBehavior = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
  expect(scrollBehavior).toBe('smooth');
  const discoveryBanner = page.locator('.ribbon').first();
  const track = discoveryBanner.locator('.ribbon-track');
  await expect(track).toHaveCSS('animation-name','ribbon-scroll');
  const hostingTrack = page.locator('.ribbon-track').last();
  await expect(track).toHaveCSS('animation-direction', 'normal');
  await expect(hostingTrack).toHaveCSS('animation-direction', 'reverse');
  for (const ribbon of [track, hostingTrack]) {
    const pixelsPerSecond = await ribbon.evaluate(element => {
      const groupWidth = parseFloat(getComputedStyle(element.querySelector('.ribbon-group')!).width);
      return groupWidth / parseFloat(getComputedStyle(element).animationDuration);
    });
    expect(pixelsPerSecond).toBeCloseTo(56, 0);
  }
  await expect(page.locator('.ribbon button')).toHaveCount(0);
  expect(await discoveryBanner.evaluate(element => element.nextElementSibling?.querySelector('h2')?.textContent)).toBe('Meet People You Click With');
  await expect(discoveryBanner.locator('.ribbon-strip')).toHaveCSS('rotate', '-1deg');
  await expect(page.locator('.ribbon-strip').last()).toHaveCSS('rotate', '1deg');
  const discoveryLink = discoveryBanner.getByRole('link');
  await discoveryLink.focus();
  await expect(track).toHaveCSS('animation-play-state','paused');
  await page.keyboard.press('Tab');
  await expect(track).toHaveCSS('animation-play-state','running');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await discoveryLink.hover();
    await expect(track).toHaveCSS('animation-play-state','paused');
  }
  await page.getByRole('link',{name:'Host or sponsor a community event in the DMV'}).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  expect(errors).toEqual([]);
});

test('blue actions and the banner keep white foregrounds and use inline icons', async ({ page }) => {
  const legacyIconRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/icons/')) legacyIconRequests.push(request.url());
  });
  await page.goto('/');
  const mainAction = page.getByRole('link', { name: 'See Upcoming Events' });
  const banner = page.locator('.ribbon-link').first();
  const host = page.locator('.ribbon-link').last();
  const date = page.locator('.cards .date-badge span').first();
  for (const element of [mainAction, banner, host, date]) {
    await expect(element).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(element).toHaveCSS('background-color', 'rgb(30, 144, 255)');
  }
  await expect(banner).toHaveAccessibleName('Discover meetups, workshops and events in the DMV');
  await expect(host).toHaveAccessibleName('Host or sponsor a community event in the DMV');
  for (const ribbon of [banner, host]) {
    await expect(ribbon.locator('svg')).toHaveCount(0);
    await expect(ribbon).toHaveCSS('font-weight', '700');
    await expect(ribbon).toHaveCSS('text-transform', 'uppercase');
  }
  await expect(mainAction.locator('svg')).toHaveAttribute('data-icon', 'calendar-days');
  await expect(mainAction.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await mainAction.focus();
  await expect(mainAction).toHaveCSS('outline-width', '2px');
  await expect(mainAction).not.toHaveCSS('box-shadow', 'none');
  const glow = await mainAction.evaluate(element => getComputedStyle(element).boxShadow);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  const controls = [banner, host, page.locator('.join-link')];
  const menuToggle = page.getByRole('button', {name: 'Open menu'});
  if (await menuToggle.isVisible()) controls.push(menuToggle);
  for (const control of [mainAction, ...controls]) {
    await expect(control).toHaveCSS('transition-duration', '0.1s');
    await expect(control).toHaveCSS('transition-timing-function', 'ease-out');
    await control.focus();
    await expect(control).toHaveCSS('box-shadow', glow);
  }
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await mainAction.hover();
    await expect(mainAction).toHaveCSS('background-color', 'rgb(48, 153, 255)');
    await expect(mainAction).not.toHaveCSS('box-shadow', 'none');
    await expect(mainAction).toHaveCSS('color', 'rgb(255, 255, 255)');
    await banner.hover();
    await expect(banner).toHaveCSS('background-color', 'rgb(48, 153, 255)');
    await expect(banner).toHaveCSS('box-shadow', glow);
    await host.hover();
    await expect(host).toHaveCSS('background-color', 'rgb(48, 153, 255)');
    await expect(host).toHaveCSS('box-shadow', glow);
  }

  await page.goto('/contact');
  await page.route('**/api/inquiries', async route => {
    await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('background-color', 'rgb(30, 144, 255)');
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('box-shadow', 'none');
    await route.fulfill({ json: {accepted: true, preview: true} });
  });
  await page.getByLabel('Your Name').fill('Test Visitor');
  await page.getByLabel('Email Address').fill('visitor@example.com');
  await page.getByLabel('Reason for Reaching Out').selectOption({label: 'General Inquiry'});
  await page.getByLabel('Message').fill('A local test message');
  await page.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByRole('status')).toContainText('No email was sent');

  expect(legacyIconRequests).toEqual([]);
});

test('homepage introductions, audience badges and event highlights', async ({ page, isMobile }) => {
  await page.goto('/');
  const intros = page.locator('.page-intro');
  await expect(intros.locator('.eyebrow + h2')).toHaveText([
    'Upcoming Events', 'Meet People You Click With', 'Good Company, Great Conversations', 'Frequently Asked Questions',
  ]);
  await expect(intros.locator('h2 + .lead')).toHaveCount(4);
  await expect(intros.locator('h2 span')).toHaveText(['Events', 'You Click With', 'Great Conversations', 'Questions']);
  for (const intro of await intros.all()) {
    await expect(intro.locator('.eyebrow')).toHaveCSS('justify-content', 'center');
    await expect(intro.locator('.lead')).toHaveCSS('text-align', 'center');
    await expect(intro.locator('h2 span')).toHaveCSS('color', 'rgb(30, 144, 255)');
  }
  const calendar = page.getByRole('link', { name: 'Full Calendar' });
  await expect(calendar).toHaveCSS('font-size', '18px');
  await expect(calendar.locator('svg')).toHaveCSS('width', '22px');
  await expect(page.locator('.ribbon + section + section + .ribbon')).toHaveCount(1);
  await expect(page.locator('.audience-badges li')).toHaveText(await page.locator('.hero-audiences > span').allTextContents());
  await expect(page.getByText(/Islam’s tradition of hospitality/)).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Our Story' })).toHaveAttribute('href', '/about');
  for (const [selector, count, columns] of [
    ['.audience-badges', 8, isMobile ? 2 : 4], ['.highlights', 6, isMobile ? 2 : 3],
  ] as const) {
    const items = page.locator(selector + ' li');
    await expect(items.locator('svg[aria-hidden=true]')).toHaveCount(count);
    await expect(items.locator('svg').first()).toHaveCSS('fill', 'rgb(255, 255, 255)');
    expect(await items.evaluateAll(list => new Set(list.map(el => el.getBoundingClientRect().left)).size)).toBe(columns);
  }
});

test('banners, animated links and accessible FAQs', async ({ page, isMobile }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Upcoming Events' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Frequently Asked Questions' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Host With Us', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Get Event Updates' })).toHaveCount(0);
  await expect(page.locator('.ribbon-link')).toHaveCount(2);
  await expect(page.locator('.ribbon-link').first()).toHaveCSS('min-height', isMobile ? '56px' : '64px');
  await expect(page.locator('.ribbon-link').last()).toHaveCSS('min-height', isMobile ? '56px' : '64px');
  await expect(page.locator('.ribbon button')).toHaveCount(0);
  await expect(page.locator('.ribbon-track').first()).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');

  const summary = page.locator('summary').first();
  const answer = page.locator('.faq-answer').first();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(answer).toBeVisible();
  await expect(answer).toHaveCSS('animation-name', 'none');
  await expect(summary).toHaveCSS('box-shadow', 'none');
  await expect(summary).toHaveCSS('padding-left', isMobile ? '18px' : '24px');
  await expect(summary.locator('[data-icon=plus]')).toHaveCSS('opacity', '0');
  await page.keyboard.press('Enter');
  await expect(answer).toBeHidden();

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const headingLink = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'About' });
  if (isMobile) await page.getByRole('button', { name: 'Open menu' }).press('Enter');
  await page.mouse.move(0, 0);
  await expect(headingLink.locator('.link-label')).toHaveCSS('background-size', '0% 2px');
  await expect(headingLink.locator('.link-label')).toHaveCSS('transition-duration', '0.1s');
  await headingLink.focus();
  await expect(headingLink.locator('.link-label')).toHaveCSS('background-size', '100% 2px');
  if (isMobile) await page.keyboard.press('Escape');

  for (const name of ['Terms', 'Privacy']) {
    const link = page.getByRole('contentinfo').getByRole('link', { name });
    await expect(link).toHaveAttribute('href', '/' + name.toLowerCase());
    await link.focus();
    await expect(link).toHaveCSS('color', 'rgb(30, 144, 255)');
    await expect(link).toHaveCSS('text-decoration-line', 'none');
    await expect(link.locator('.link-label')).toHaveCount(0);
  }
  const midpoint = () => summary.evaluate((element: HTMLElement) => {
    element.click();
    const content = element.nextElementSibling!;
    const animation = content.getAnimations()[0];
    animation.currentTime = 50;
    return { height: content.getBoundingClientRect().height, duration: animation.effect!.getTiming().duration };
  });
  const opening = await midpoint();
  expect(opening.duration).toBe(100);
  await expect.poll(() => answer.evaluate(el => el.getAnimations().length)).toBe(0);
  const fullHeight = (await answer.boundingBox())!.height;
  expect(opening.height).toBeGreaterThan(0);
  expect(opening.height).toBeLessThan(fullHeight);
  const closing = await midpoint();
  expect(closing.duration).toBe(100);
  expect(closing.height).toBeCloseTo(opening.height, 0);
  await expect(answer).toBeHidden();
  await summary.evaluate((element: HTMLElement) => {
    element.click();
    element.nextElementSibling!.getAnimations()[0].currentTime = 50;
    element.click();
  });
  await expect(answer).toBeHidden();
  await expect(summary.locator('[data-icon=plus]')).toHaveCSS('opacity', '1');
});

test('legacy partners links reach the single contact form with rounded fields', async ({ page }) => {
  const response = await page.goto('/partners/?ref=legacy#inquiry');
  expect(response?.request().redirectedFrom()).not.toBeNull();
  await expect(page).toHaveURL(/\/contact\?ref=legacy$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  const name = page.getByLabel('Your Name');
  const reason = page.getByLabel('Reason for Reaching Out');
  await expect(name).toHaveCSS('border-radius', '10px');
  await expect(reason).toHaveCSS('border-radius', '10px');
  await expect(page.getByLabel('Message')).toHaveCSS('border-radius', '10px');
  await expect(name).toHaveAttribute('placeholder', 'e.g. Avery Johnson');
  await expect(page.getByLabel('Email Address')).toHaveAttribute('placeholder', 'you@example.com');
  await expect(page.getByLabel('Organization (Optional)')).toHaveAttribute('placeholder', 'e.g. Neighborhood Studio');
  await expect(page.getByLabel('Message')).toHaveAttribute('placeholder', 'Tell us how we can help…');
  await expect(reason).toHaveValue('');
  await expect(reason.locator('option')).toHaveText([
    'Choose a Reason', 'Event or Registration Question', 'Accessibility or Accommodations', 'Suggest an Event',
    'Offer a Venue', 'Host an Event', 'Collaborate on a Project', 'Sponsor a Gathering', 'Press or Media', 'General Inquiry',
  ]);
  await reason.focus();
  await expect(reason).toHaveCSS('outline-color', 'rgb(30, 144, 255)');
  await expect(reason).toHaveCSS('border-top-color', 'rgb(30, 144, 255)');
  await expect(reason).toHaveCSS('outline-offset', '-1px');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await name.hover();
    await expect(name).toHaveCSS('outline-color', 'rgb(30, 144, 255)');
  }
  const sitemap = await page.request.get('/sitemap.xml');
  expect(await sitemap.text()).not.toContain('/partners');
});

test('home posters and event details offer the correct live Luma actions', async ({ page, request }) => {
  const event = {
    id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', title: 'Live workshop', location: 'Bethesda', start: '2030-07-04T16:00:00Z',
    timeZone: 'America/New_York', allDay: false, url: 'https://luma.com/live-workshop',
    description: 'Bring a notebook. <b>This remains plain text.</b>',
  };
  await page.route('**/api/events', route => route.fulfill({ json: { events: [event] } }));
  await page.goto('/');
  await expect(page.getByRole('link', {name:'View Details for Live workshop'})).toHaveAttribute('href', event.url);

  const shell = await request.get('/events/sample-upcoming-1');
  expect(shell.ok()).toBeTruthy();
  const html = await shell.text();
  const detailPath = '/events/' + event.id;
  for (const [past, registrationClosed] of [[false, undefined], [true, false], [false, true]] as const) {
    const data = JSON.stringify({ status: 'ready', event: { ...event, registrationClosed }, past, sample: false }).replaceAll('<', '\\u003c');
    await page.route('**' + detailPath, route => route.fulfill({
      contentType: 'text/html',
      body: html.replace(/(<script type="application\/json" id="event-page-data">).*?(<\/script>)/s, (_, open, close) => open + data + close),
    }), {times:1});
    await page.goto(detailPath);
    await expect(page.getByRole('heading', {name:'Live workshop', level:1})).toBeVisible();
    await expect(page.locator('.event-description')).toHaveText(event.description);
    for (const name of ['Agenda', 'Hosted By', 'Event Recap', 'Event Partners', 'Sample Event']) {
      await expect(page.getByText(name, {exact: true})).toHaveCount(0);
    }
    await expect(page.getByText('Add to Calendar')).toHaveCount(past ? 0 : 1);
    if (past || registrationClosed) {
      await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toBeVisible();
      await expect(page.locator('.event-actions .luma-action')).toHaveCount(0);
    } else {
      await expect(page.locator('.event-actions').getByRole('link', {name:'Register on Luma'})).toHaveAttribute('href', event.url);
    }
  }
});

test('gallery advances every 3.5 seconds and pauses during interaction', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const initialTime = new Date('2030-01-02T12:00:00Z');
  await page.clock.install({ time: initialTime });
  await page.clock.pauseAt(new Date(initialTime.getTime() + 1000));
  await page.goto('/');
  const gallery = page.locator('.gallery');
  const current = gallery.locator('.current img');
  await expect(current).toHaveAttribute('src', /coffee-meetup/);
  await expect(current).toHaveCSS('transition-duration', '0.55s');
  await page.clock.runFor(3499);
  await expect(current).toHaveAttribute('src', /coffee-meetup/);
  await page.clock.runFor(1);
  await expect(current).toHaveAttribute('src', /friends-at-the-table/);
  await gallery.focus();
  await page.clock.runFor(5100);
  await expect(current).toHaveAttribute('src', /friends-at-the-table/);
  await page.keyboard.press('Tab');
  await page.clock.runFor(3500);
  await expect(current).toHaveAttribute('src', /laughing/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Wait for the media change event before advancing the browser clock.
  await expect(page.locator('.hero-word-current')).toHaveText('Creators');
  await page.clock.runFor(5100);
  await expect(current).toHaveAttribute('src', /laughing/);
  await gallery.dispatchEvent('wheel', {deltaX: -100});
  await expect(current).toHaveAttribute('src', /friends-at-the-table/);
  await gallery.dispatchEvent('wheel', {deltaX: -30});
  await page.clock.runFor(200);
  await gallery.dispatchEvent('wheel', {deltaY: 100});
  await expect(current).toHaveAttribute('src', /friends-at-the-table/);
});

test('the hero rotates and respects reduced motion without playback buttons', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const initialTime = new Date('2030-01-02T12:00:00Z');
  await page.clock.install({ time: initialTime });
  await page.clock.pauseAt(new Date(initialTime.getTime() + 1000));
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const word = page.locator('.hero-word-current');
  await expect(page.getByRole('button', { name: /play|pause|resume/i })).toHaveCount(0);
  await expect(page.locator('svg:is([data-icon="play"], [data-icon="pause"])')).toHaveCount(0);
  await expect(word).toHaveText('Creators');
  const heading = page.getByRole('heading', {level: 1});
  const initialHeading = await heading.boundingBox();
  const prefix = page.locator('.hero-title > span').first();
  const start = (await prefix.boundingBox())!;
  const center = page.viewportSize()!.width / 2;
  const stacked = page.viewportSize()!.width <= 540;
  let averageCenter = 0;
  for (const expected of ['Founders', 'Students', 'Developers', 'Professionals', 'Designers', 'Freelancers', 'Neighbors', 'Creators']) {
    await page.clock.runFor(2400);
    await expect(word).toHaveText(expected);
    expect(await prefix.boundingBox()).toEqual(start);
    const box = (await word.boundingBox())!;
    if (stacked) {
      expect(Math.abs(box.x + box.width / 2 - center)).toBeLessThan(1);
    } else {
      averageCenter += (start.x + box.x + box.width) / 2;
    }
  }
  if (stacked) expect(Math.abs(start.x + start.width / 2 - center)).toBeLessThan(1);
  else expect(Math.abs(averageCenter / 8 - center)).toBeLessThan(4);
  expect(await heading.boundingBox()).toEqual(initialHeading);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(word).toHaveText('Creators');
  await page.clock.runFor(4800);
  await expect(word).toHaveText('Creators');
});

test('all twelve samples open complete detail pages', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The full fixture set is checked once, with a sample detail checked on every profile.');
  await page.goto('/events');
  const rows = page.locator('.calendar a.event-card');
  await expect(rows).toHaveCount(12);
  const events = await rows.evaluateAll(list => list.map(item => ({
    href: item.getAttribute('href')!, title: item.querySelector('h3')!.textContent!,
    past: !!item.closest('.past-calendar'),
  })));
  const photos = new Set<string>();
  const hosts = new Set<string>();
  const vendors = new Set<string>();
  const recaps = new Set<string>();
  for (const { href, title, past } of events) {
    const response = await page.goto(href);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', {level: 1, name: title})).toBeVisible();
    await expect(page.locator('.event-detail .eyebrow')).toHaveCount(0);
    await expect(page.getByText('Event Partners')).toHaveCount(0);
    await expect(page.locator('.event-agenda time')).toHaveCount(3);
    await expect(page.locator('.event-organizations a[href]')).toHaveCount(4);
    await expect(page.locator('.event-speakers li')).toHaveCount(2);
    await page.locator('.event-speakers img').evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
    await expect(page.locator('.event-detail-facts h2')).toHaveText('Event Details');
    await expect(page.getByRole('heading', { name: 'Registration', exact: true })).toHaveCount(0);
    await expect(page.locator('.event-detail-panel + .event-detail-panel.event-recap h2')).toHaveText(past ? 'Event Recap' : 'Event Description');
    const story = await page.locator('.event-recap p').innerText();
    expect(story).not.toEqual(await page.locator('.event-description').innerText());
    await expect(page.getByText('Add to Calendar')).toHaveCount(past ? 0 : 1);
    await expect(page.getByText('Get Directions')).toBeVisible();
    if (past || href.endsWith('upcoming-4')) {
      await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toBeVisible();
      await expect(page.locator('.event-actions .luma-action')).toHaveCount(0);
    } else {
      await expect(page.locator('.event-actions').getByRole('link', {name:'Register on Luma'})).toBeVisible();
    }
    if (!past) continue;
    photos.add((await page.locator('.event-detail-photo').getAttribute('src'))!);
    hosts.add(await page.locator('.event-host ul').innerText());
    vendors.add(await page.locator('.event-detail-facts ul').innerText());
    recaps.add(story);
  }
  for (const entries of [photos, hosts, vendors, recaps]) expect(entries.size).toBe(8);
});

test('Vite hot reload serves every past event detail and handles feed failures', async ({ page, browserName, isMobile }, testInfo) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The Vite route uses the shared detail view already checked on all profiles.');
  const vite = testInfo.config.metadata.viteURL as string;
  const calendar = vite + '/events';
  const archive = page.locator('.past-calendar .event-card');
  await page.goto(calendar);
  await expect(archive).toHaveCount(8);
  for (let i = 0; i < 8; i++) {
    const row = archive.nth(i);
    const title = await row.locator('h3').innerText();
    const link = await row.getAttribute('href');
    await row.click();
    await expect(page).toHaveURL(vite + link);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.locator('.event-agenda time')).toHaveCount(3);
    await expect(page.getByRole('heading', { name: 'Vendors' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Events' }).click();
  }
  const firstPast = vite + '/events/sample-past-1';
  await page.goto(firstPast);
  await expect(page.getByRole('heading', { name: 'Neighborhood Coffee Meetup' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Neighborhood Coffee Meetup' })).toBeVisible();
  await page.goto(vite + '/events/00000000000000000000000000000000');
  await expect(page.getByRole('heading', { name: 'Event Not Found' })).toBeVisible();
  await page.route('**/api/events?include=past', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto(firstPast);
  await expect(page.getByRole('heading', { name: 'Event Unavailable' })).toBeVisible();
});

test('only homepage posters lift on pointer hover when motion is enabled', async ({ page }) => {
  await page.goto('/');
  if (!(await page.evaluate(() => matchMedia('(hover: hover)').matches))) return;
  const poster = page.locator('.cards .event-card').first();
  await poster.hover();
  await expect(poster).toHaveCSS('translate', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(poster).toHaveCSS('translate', '0px -4px');
  await page.goto('/events');
  const upcoming = page.locator('.calendar:not(.past-calendar) .event-card').first();
  await upcoming.hover();
  await expect(upcoming).toHaveCSS('translate', 'none');
});
