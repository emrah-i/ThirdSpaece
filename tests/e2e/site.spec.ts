import { expect, test } from '@playwright/test';

test('event discovery, example listings, FAQ and carousel', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /^Built for creators, founders/ })).toBeVisible();
  await expect(page.locator('.hero .eyebrow')).toHaveText('Make Plans. Meet People.');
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
  await expect(page.locator('details[open] summary svg')).toHaveAttribute('data-icon', 'chevron-down');
  const next = page.getByRole('button', { name: 'Next photo' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('2 / 7')).toBeVisible();
  await expect(page.locator('.slide.current img')).toHaveAttribute('src', /friends-at-the-table/);
  await page.getByRole('button', { name: 'Previous photo' }).click();
  await expect(page.getByText('1 / 7')).toBeVisible();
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
  await expect(page.locator('.calendar .row-action svg')).toHaveCount(0);
  await expect(past.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Local preview');
  const row = page.locator('.calendar a.event-card').first();
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/events\/sample-upcoming-1$/);
  await expect(page.getByRole('heading', {level:1, name:'Coffee meetup'})).toBeVisible();
  await expect(page.getByText('Sample Event', {exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name:'Register on Luma'})).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', {level:1, name:'Coffee meetup'})).toBeVisible();
  await page.getByRole('link', {name:'Back to Events'}).click();
  await past.locator('a.event-card').first().click();
  await expect(page).toHaveURL(/\/events\/sample-past-1$/);
  await expect(page.getByRole('heading', {level:1, name:'Neighborhood Coffee Meetup'})).toBeVisible();
  await expect(page.getByText('Juniper Reading Room, Washington, DC')).toBeVisible();
  await expect(page.getByText(/swap local recommendations/)).toBeVisible();
  await expect(page.getByText('Past Event', {exact:true})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'This Event Has Ended'})).toBeVisible();
  await expect(page.locator('.event-agenda time')).toHaveCount(3);
  for (const name of ['Hosted By', 'Event Recap', 'Event Partners']) {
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
  await expect(page).toHaveURL(/\/#join$/);
  await expect(page.getByLabel('Email Address')).toBeInViewport();
  const mobile = await menu.isVisible();
  if (mobile) await menu.click();
  const main = page.getByRole('navigation', {name:'Main'});
  await expect(main.getByRole('link', {name:'FAQs'})).toHaveCount(0);
  if (mobile) await page.keyboard.press('Escape');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('navigation', {name:'Footer'}).getByRole('link')).toHaveText(['Events', 'About', 'Contact']);
  const socials = footer.getByRole('navigation', {name:'Social Media'});
  for (const [name, href] of [
    ['Instagram', 'https://www.instagram.com/'],
    ['TikTok', 'https://www.tiktok.com/'],
    ['LinkedIn', 'https://www.linkedin.com/'],
  ]) {
    const link = socials.getByRole('link', {name});
    await expect(link).toHaveAttribute('href', href);
    await expect(link.locator('svg')).toHaveCount(1);
  }
  const socialBox = (await socials.boundingBox())!;
  const footerBox = (await footer.boundingBox())!;
  expect(Math.abs(socialBox.x + socialBox.width / 2 - footerBox.x - footerBox.width / 2)).toBeLessThan(1);
  await page.goto('/#faqs');
  await expect(page.locator('#faqs h2')).toBeInViewport();
  await expect(page.getByRole('button', {name: 'Close menu'})).toHaveCount(0);
  await page.locator('.ribbon-link').first().click();
  await expect(page.getByLabel('Email Address')).toBeInViewport();
});

test('subscriber explicitly confirms and preview sends no emails', async ({ page }) => {
  await page.goto('/#join');
  await page.getByLabel('Email Address').fill('visitor@example.com');
  await page.getByRole('button', {name:'Get Event Updates'}).click();
  await expect(page.getByRole('status')).toContainText('No email was sent');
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
  await expect(page.getByText(/request another invitation/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/request another invitation/)).toBeVisible();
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

test('calendar rows link to event details and preserve signup and failure states', async ({ page }) => {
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
  await expect(pastAction).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.calendar img')).toHaveCount(0);
  await page.route('**/api/events?include=past', r=>r.fulfill({json:{events:[]}}), {times:1});
  await page.goto('/events');
  await expect(page.getByText('New Dates Are on the Way.')).toBeVisible();
  await expect(past).toHaveCount(0);
  await page.route('**/api/events?include=past', r=>r.fulfill({status:503}));
  await page.reload();
  await expect(page.getByText('We Couldn’t Load the Calendar.')).toBeVisible();
  await page.getByRole('link', {name:'Get Event Updates'}).click();
  await expect(page.getByLabel('Email Address')).toBeInViewport();
});

test('all page layouts fit their viewport with prerendered headings', async ({ page, browserName, isMobile }) => {
  const widths = browserName === 'chromium' && !isMobile ? [320,375,680,768,900,1024,1512] : [page.viewportSize()!.width];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of ['/', '/events', '/about', '/contact', '/confirm', '/privacy', '/terms', '/unknown-page']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(path === '/unknown-page' ? 404 : 200);
      expect(response?.headers()['x-robots-tag']).toContain('noindex');
      await expect(page.locator('h1')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      if (path === '/about') {
        await expect(page.locator('.snapshots img')).toHaveCount(4);
        await expect(page.locator('.snapshots img').first()).toHaveCSS('border-bottom-width', width < 768 ? '20px' : '28px');
        await expect(page.getByRole('heading', { name: 'What We Do' })).toHaveCount(0);
      }
      if (path === '/contact') {
        await expect(page.locator('#contact-form input[name=name]')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path + ' ' + width).toBeLessThanOrEqual(1);
      const mobile = width < 768;
      await expect(page.locator('.header-row')).toHaveCSS('height', mobile ? '60px' : '64px');
      await expect(page.locator('.wide-logo')).toHaveCSS('width', mobile ? '144px' : '168px');
      const titleSize = path === '/' ? (mobile ? 36 : 52) : (mobile ? 30 : 36);
      await expect(page.locator('h1')).toHaveCSS('font-size', titleSize + 'px');
      if (path === '/') {
        await expect(page.locator('.cards .event-card').first()).toBeInViewport();
        const photo = await page.locator('.slide.current img').boundingBox();
        expect(Math.abs(photo!.x + photo!.width / 2 - width / 2)).toBeLessThan(2);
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

test('keyboard users can skip navigation and reach every signup control', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', {name: 'Skip to content'}).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  const signup = page.locator('#join');
  await signup.getByLabel('Email Address').focus();
  await expect(signup.getByRole('textbox')).toBeFocused();
  await expect(signup.getByRole('button', {name: 'Get Event Updates'})).toBeEnabled();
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
  const signup = page.locator('.ribbon').first();
  const track = signup.locator('.ribbon-track');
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
  expect(await signup.evaluate(element => element.nextElementSibling?.querySelector('h2')?.textContent)).toBe('Come as You Are');
  await expect(signup.locator('.ribbon-strip')).toHaveCSS('rotate', '-1deg');
  await expect(page.locator('.ribbon-strip').last()).toHaveCSS('rotate', '1deg');
  const signupLink = signup.getByRole('link');
  await signupLink.focus();
  await expect(track).toHaveCSS('animation-play-state','paused');
  await page.keyboard.press('Tab');
  await expect(track).toHaveCSS('animation-play-state','running');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await signupLink.hover();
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
  await expect(banner).toHaveAccessibleName('Get updates on DMV meetups and workshops');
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
  const controls = [banner, host, page.getByRole('button', {name: 'Next photo'}), page.getByRole('button', {name: 'Pause Audience Rotation'})];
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

  await page.route('**/api/subscribe', async route => {
    await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('background-color', 'rgb(30, 144, 255)');
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('box-shadow', 'none');
    await route.fulfill({ json: {accepted: true, preview: true} });
  });
  await page.getByLabel('Email Address').fill('visitor@example.com');
  await page.getByRole('button', { name: 'Get Event Updates' }).click();
  await expect(page.getByRole('status')).toContainText('No email was sent');

  expect(legacyIconRequests).toEqual([]);
});

test('taller banners, title case, white badge icons, and animated links and FAQs', async ({ page, isMobile }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Upcoming Events' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Frequently Asked Questions' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Host With Us', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Join Us' })).toBeVisible();
  await expect(page.locator('.ribbon-link')).toHaveCount(2);
  await expect(page.locator('.ribbon-link').first()).toHaveCSS('min-height', isMobile ? '56px' : '64px');
  await expect(page.locator('.ribbon-link').last()).toHaveCSS('min-height', isMobile ? '56px' : '64px');
  await expect(page.locator('.ribbon button')).toHaveCount(0);
  await expect(page.locator('.ribbon-track').first()).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
  for (const icon of await page.locator('.community li svg').all()) await expect(icon).toHaveCSS('color', 'rgb(255, 255, 255)');

  const summary = page.locator('summary').first();
  const answer = page.locator('.faq-answer').first();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(answer).toBeVisible();
  await expect(answer).toHaveCSS('animation-name', 'none');
  await expect(summary).toHaveCSS('box-shadow', 'none');
  await expect(summary).toHaveCSS('padding-left', '0px');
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

  const footerLink = page.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name: 'Contact' });
  await footerLink.focus();
  await expect(footerLink.locator('.link-label')).toHaveCSS('background-size', '100% 2px');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(answer).toHaveCSS('animation-name', 'faq-open');
  await expect(answer).toHaveCSS('animation-duration', '0.1s');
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
  for (const past of [false, true]) {
    const data = JSON.stringify({ status: 'ready', event, past, sample: false }).replaceAll('<', '\\u003c');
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
    await expect(page.getByRole('link', {name:past ? 'View on Luma' : 'Register on Luma'})).toHaveAttribute('href', event.url);
    if (past) await expect(page.getByRole('link', {name:'Register on Luma'})).toHaveCount(0);
  }
});

test('the hero rotates, wraps, and respects pause and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const initialTime = new Date('2030-01-02T12:00:00Z');
  await page.clock.install({ time: initialTime });
  await page.clock.pauseAt(new Date(initialTime.getTime() + 1000));
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const control = page.getByRole('button', { name: 'Pause Audience Rotation' });
  const word = page.locator('.hero-word-current');
  await expect(control).toBeEnabled();
  await expect(word).toHaveText('Creators');
  const heading = page.getByRole('heading', {level: 1});
  const initialHeading = await heading.boundingBox();
  for (const expected of ['Founders', 'Students', 'Developers', 'Professionals', 'Designers', 'Freelancers', 'Neighbors', 'Creators']) {
    await page.clock.runFor(2400);
    await expect(word).toHaveText(expected);
  }
  expect(await heading.boundingBox()).toEqual(initialHeading);
  await control.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', {name: 'Resume Audience Rotation'})).toBeFocused();
  await page.clock.runFor(4800);
  await expect(word).toHaveText('Creators');
  await page.keyboard.press('Enter');
  await page.clock.runFor(2400);
  await expect(word).toHaveText('Founders');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(control).toBeHidden();
  await expect(word).toHaveText('Creators');
  await page.clock.runFor(4800);
  await expect(word).toHaveText('Creators');
});

test('each past sample opens a complete detail page', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The full fixture set is checked once, with a sample detail checked on every profile.');
  const archive = page.locator('.past-calendar .event-card');
  await page.goto('/events');
  await expect(archive).toHaveCount(8);
  const events = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLAnchorElement>('.past-calendar .event-card'),
    item => ({ href: item.href, title: item.querySelector('h3')!.textContent! })));
  const photos = new Set<string>();
  const hosts = new Set<string>();
  const partners = new Set<string>();
  const recaps = new Set<string>();
  for (const { href, title } of events) {
    const response = await page.goto(href);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', {level: 1, name: title})).toBeVisible();
    await expect(page.getByText('Sample Event', {exact: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'This Event Has Ended'})).toBeVisible();
    await expect(page.getByRole('link', { name: 'Register on Luma' })).toHaveCount(0);
    await expect(page.locator('.event-agenda time')).toHaveCount(3);
    photos.add((await page.locator('.event-detail-photo').getAttribute('src'))!);
    hosts.add(await page.locator('.event-host p').innerText());
    partners.add(await page.locator('.event-partners p').innerText());
    recaps.add(await page.locator('.event-recap p').innerText());
  }
  for (const entries of [photos, hosts, partners, recaps]) expect(entries.size).toBe(8);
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
