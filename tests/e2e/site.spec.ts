import { expect, test } from '@playwright/test';

test('event discovery, example listings, FAQ and carousel', async ({ page, browserName }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Built for students, creators, founders, entrepreneurs, professionals, newcomers and everyone' })).toBeVisible();
  await expect(page.locator('.hero .eyebrow')).toHaveText('A shared space in an individual world');
  await expect(page.locator('.hero .eyebrow svg')).toHaveCount(0);
  await expect(page.locator('.hero .lead')).toHaveCSS('margin-top', '0px');
  await expect(page.locator('footer img')).toHaveAttribute('loading', 'lazy');
  await page.getByRole('link', { name: 'See Upcoming Events' }).click();
  await expect(page).toHaveURL(/#events$/);
  await expect(page.locator('.event-card')).toHaveCount(3);
  const poster = page.locator('.cards .event-card').first();
  await expect(poster).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(poster.locator('.poster-art')).toHaveAttribute('loading', 'lazy');
  await expect(poster.locator('.sample-poster')).toHaveCSS('aspect-ratio', '4 / 5');
  await expect(poster.locator('.poster-art')).toHaveAttribute('src', '/posters/coffee.svg');
  const cover = (await poster.locator('.sample-poster').boundingBox())!;
  const badge = (await poster.locator('.date-badge').boundingBox())!;
  const next = (await poster.locator('.next-event-label').boundingBox())!;
  expect(badge.x - cover.x).toBeCloseTo(14, 0);
  expect(badge.y - cover.y).toBeCloseTo(14, 0);
  expect(cover.x + cover.width - next.x - next.width).toBeCloseTo(14, 0);
  expect(next.y - cover.y).toBeCloseTo(14, 0);
  await expect(poster).toHaveAccessibleName('View Details for Coffee meetup');
  const details = poster.locator('.button');
  const buttonBox = await details.boundingBox();
  const actionWidth = await poster.locator('.event-action').evaluate(element => {
    const style = getComputedStyle(element);
    return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  expect(Math.abs(buttonBox!.width - actionWidth)).toBeLessThan(1);
  await expect(poster).toHaveAttribute('href', '/events/sample-upcoming-1');
  await page.getByText('Can I come on my own?').click();
  await expect(page.getByText(/Absolutely/)).toBeVisible();
  await expect(page.locator('details[open] [data-icon=minus]')).toHaveCSS('opacity', '1');
  const gallery = page.getByRole('region', {name: 'Community photos'});
  await expect(gallery.getByRole('button')).toHaveCount(0);
  await expect(gallery.locator('.indicators')).toHaveCount(0);
  await expect(gallery.locator('.slide:is(.current, .adjacent) img[loading=eager]')).toHaveCount(3);
  await expect(gallery.locator('.slide img[loading=lazy]')).toHaveCount(4);
  await gallery.press('ArrowLeft');
  await expect(gallery.locator('.slide:last-child.current img')).toHaveAttribute('loading', 'eager');
  await expect(gallery.locator('.slide:nth-last-child(2) img')).toHaveAttribute('loading', 'eager');
  await gallery.press('ArrowRight');
  await gallery.press('ArrowRight');
  await expect(page.locator('.slide.current img')).toHaveAttribute('src', /friends-at-the-table/);
  await gallery.press('ArrowLeft');
  await expect(page.locator('.slide.current img')).toHaveAttribute('src', /coffee-meetup/);
  await page.getByRole('link', { name: 'Full Calendar' }).click();
  await expect(page.locator('.calendar:not(.past-calendar) .event-card')).toHaveCount(4);
  const past = page.getByRole('region', { name: 'Past Events' });
  await expect(past.getByRole('link')).toHaveCount(3);
  await past.getByRole('button', {name: 'Show More (5)'}).click();
  await expect(past.getByRole('link')).toHaveCount(8);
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
  await page.mouse.move(0, 0);
  await expect(page.locator('.calendar .row-action').first()).toHaveCSS('color', 'rgb(189, 189, 189)');
  await expect(page.locator('.calendar .row-action svg')).toHaveCount(12);
  await expect(page.locator('.calendar .row-action svg').first()).toHaveAttribute('data-icon', 'arrow-right');
  await past.getByRole('button', { name: 'Show Less' }).click();
  await expect(past.getByRole('link')).toHaveCount(3);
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
  await expect(register).toHaveAttribute('target', '_blank');
  await expect(register).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(register.locator('svg')).toHaveCSS('width', '16px');
  const back = (await page.locator('.event-back').boundingBox())!;
  const share = (await page.getByRole('button', { name: 'Share Event' }).boundingBox())!;
  const button = (await register.boundingBox())!;
  expect(button.x - (share.x + share.width)).toBeGreaterThan(0);
  expect(button.x - (share.x + share.width)).toBeLessThanOrEqual(20);
  expect(share.y).toBeCloseTo(button.y, 0);
  if (page.viewportSize()!.width < 768) {
    await expect(page.locator('.registration-bar')).toHaveCSS('position', 'fixed');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(register).toBeInViewport();
    expect((await page.locator('footer').boundingBox())!.y + (await page.locator('footer').boundingBox())!.height).toBeLessThanOrEqual(button.y);
  } else {
    expect(button.x).toBeGreaterThan(back.x + back.width);
    expect(button.y).toBeCloseTo(back.y, 0);
  }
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
  await page.getByRole('button', { name: 'View on Map' }).click();
  const venue = await page.locator('.event-fact p').innerText();
  for (const [label, base] of [['Google Maps', 'https://www.google.com/maps/search/?api=1&query='], ['Apple Maps', 'https://maps.apple.com/?q=']]) {
    const link = page.getByRole('link', { name: label });
    await expect(link).toHaveAttribute('href', base + encodeURIComponent(venue));
    await expect(link).toHaveAttribute('target', '_blank');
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
  await expect(page.locator('.event-detail-facts').getByText('Juniper Reading Room, Washington, DC')).toBeVisible();
  const shell = (await page.locator('.event-detail').boundingBox())!;
  const header = (await page.locator('.header-row').boundingBox())!;
  const media = (await page.locator('.event-detail-photo').boundingBox())!;
  const host = (await page.locator('.event-host').boundingBox())!;
  const facts = (await page.locator('.event-detail-facts').boundingBox())!;
  const summary = (await page.locator('.event-description').boundingBox())!;
  expect(summary.x).toBeCloseTo(facts.x, 0);
  expect(summary.width).toBeCloseTo(facts.width, 0);
  expect(shell.width).toBe(header.width);
  if (page.viewportSize()!.width < 768) expect(media.y + media.height).toBeLessThan(facts.y);
  expect(media.width).toBe(host.width);
  expect(media.width).toBe(page.viewportSize()!.width < 768 ? shell.width : 400);
  expect(facts.x + facts.width).toBeCloseTo(shell.x + shell.width, 0);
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
  for (const link of await page.locator('.event-organizations a[href]').all()) {
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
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
  await page.getByRole('banner').getByText('Find Events').click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('heading', {name:'Events in the DMV and PA'})).toBeInViewport();
  const mobile = await menu.isVisible();
  if (mobile) await menu.click();
  const main = page.getByRole('navigation', {name:'Main'});
  await expect(main.getByRole('link', {name:'FAQs'})).toHaveCount(0);
  if (mobile) await page.keyboard.press('Escape');
  await expect(page.locator('main [aria-busy]').first()).toHaveAttribute('aria-busy', 'false');
  const footer = page.getByRole('contentinfo');
  const topRow = footer.locator('.footer-main');
  const bottomRow = footer.locator('.footer-line');
  await expect(topRow.getByRole('link', {name: 'Third Spæce home'})).toHaveAttribute('href', '/');
  await expect(topRow.getByRole('link', {name: 'hello@thirdspaece.com'})).toHaveAttribute('href', 'mailto:hello@thirdspaece.com');
  await expect(bottomRow).toContainText('©');
  await expect(bottomRow.locator('.footer-legal a')).toHaveText(['Privacy', 'Terms']);
  await expect(footer.getByRole('link', {name: 'Find Events'})).toHaveCount(0);
  await expect(footer.getByRole('link', {name: 'Events'})).toHaveCount(0);
  const socials = topRow.getByRole('navigation', {name:'Social Media'});
  for (const [name, handle, href] of [
    ['Instagram', '@thirdspaece', 'https://www.instagram.com/thirdspaece/'],
    ['TikTok', '@thirdspaece', 'https://www.tiktok.com/@thirdspaece'],
    ['Facebook', 'Third Spæce', 'https://www.facebook.com/people/Third-Spæce/61597466467659/'],
    ['LinkedIn', '/third-spaece', 'https://www.linkedin.com/company/third-spaece/'],
  ]) {
    const link = socials.getByRole('link', {name});
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveText(handle);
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

test('homepage newsletter validates, retries and requests confirmation', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('#faqs + .newsletter-section');
  await expect(section).toHaveCSS('border-top-width', '1px');
  const email = section.getByLabel('Newsletter email address');
  const heading = section.getByRole('heading', { name: 'Stay Updated on New Events', exact: true });
  await expect(heading).toHaveCSS('text-align', 'center');
  const lead = section.locator('.lead');
  await expect(lead).toContainText('Get an email when we announce');
  const submit = section.getByRole('button', { name: 'Subscribe' });
  await expect(section.getByText(/Stay in the Loop|Get upcoming events and community updates/i)).toHaveCount(0);
  const field = (await email.boundingBox())!;
  const subheader = (await lead.boundingBox())!;
  expect(subheader.y + subheader.height).toBeLessThan(field.y);
  const action = (await submit.boundingBox())!;
  expect(action.x).toBeGreaterThan(field.x + field.width);
  expect(action.y + action.height / 2).toBeCloseTo(field.y + field.height / 2, 0);
  const signup = (await section.locator('.subscribe').boundingBox())!;
  expect(signup.x + signup.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);
  await email.fill('invalid');
  await submit.click();
  await expect(email).toBeFocused();
  await email.fill('visitor@example.com');
  await page.route('**/api/subscribe', route => route.fulfill({ status: 503, json: { message: 'Try again.' } }), { times: 1 });
  await submit.click();
  await expect(section.getByRole('alert')).toHaveText('Try again.');
  await expect(email).toHaveValue('visitor@example.com');
  await submit.click();
  await expect(section.getByRole('status')).toContainText('No email was sent');
  await page.reload();
  await page.route('**/api/subscribe', route => route.fulfill({ json: { accepted: true } }));
  await email.fill('visitor@example.com');
  await submit.click();
  await expect(section.getByRole('status')).toContainText('confirm your subscription');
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
  await page.route('**/api/subscribe/confirm', route => route.fulfill({ json: { accepted: true, unsubscribed: false } }));
  await page.goto('/');
  await page.goto('/confirm#' + 'B'.repeat(100));
  await confirm.click();
  await expect(page.getByRole('status')).toContainText('unsubscribe from all our marketing emails');
  await page.goto('/confirm#bad');
  await expect(page).toHaveURL(/\/confirm$/);
  await expect(page.getByRole('link', {name: 'Browse Events'})).toHaveAttribute('href', '/events');
  await page.reload();
  await expect(page.getByRole('heading', {name: 'Request a New Confirmation Link'})).toBeVisible();
});

test('host and general inquiries work and preserve input on errors', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', {name:'Partner With Us', exact: true}).click();
  await expect(page).toHaveURL(/\/contact\?topic=partnership$/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  for (const topic of ['venue', 'accessibility']) {
    if (topic !== 'venue') await page.goto('/contact');
    await page.getByLabel('Your Name').fill('Test Visitor');
    await page.locator('#contact-form').getByLabel('Email Address').fill('visitor@example.com');
    const reason = page.getByLabel('Reason for Reaching Out');
    await expect(reason).toHaveValue(topic === 'venue' ? 'partnership' : '');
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

test('Events shows four non-interactive skeleton rows while the feed is pending', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/events?include=past', async route => {
    await pending;
    await route.continue();
  });
  await page.goto('/events');
  const skeleton = page.locator('[aria-busy=true] .calendar-skeleton');
  await expect(skeleton).toHaveAttribute('aria-hidden', 'true');
  await expect(skeleton.locator('.event-card')).toHaveCount(4);
  await expect(skeleton.locator('a, button')).toHaveCount(0);
  await expect(skeleton.locator('span').first()).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(skeleton.locator('span').first()).toHaveCSS('animation-name', 'calendar-shimmer');
  release();
  await expect(page.locator('.calendar a.event-card').first()).toBeVisible();
  await expect(page.locator('.calendar-skeleton')).toHaveCount(0);
});

test('homepage fills partial event lists and shows a message for an empty calendar', async ({ page }) => {
  const { events } = await (await page.request.get('/api/events')).json();
  for (const count of [1, 2, 3, 0]) {
    await page.route('**/api/events', route => route.fulfill({ json: { events: events.slice(0, count) } }), { times: 1 });
    await page.goto('/');
    if (!count) await expect(page.getByText('There are no upcoming events.')).toBeVisible();
    await expect(page.locator('.cards .event-card')).toHaveCount(count ? 3 : 0);
    await expect(page.locator('.cards a')).toHaveCount(count);
    await expect(page.locator('.cards .date-badge')).toHaveCount(count);
    for (const [index, event] of events.slice(0, count).entries()) {
      const date = new Date(event.start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: event.timeZone });
      await expect(page.locator('.cards .date-badge').nth(index)).toHaveText(date.replace(' ', ''));
    }
    if (count) {
      const next = page.locator('.cards .event-card').first();
      await expect(next).toHaveCSS('outline-style', 'none');
      await expect(next).toHaveCSS('box-shadow', 'none');
    }
    await expect(page.getByText('Up Next', { exact: true })).toHaveCount(count ? 1 : 0);
    await expect(page.locator('.cards h3')).toHaveText(count
      ? [...events.slice(0, count).map((event: { title: string }) => event.title), ...Array(3 - count).fill('Coming Soon')]
      : []);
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
  await expect(page.getByText('There are no upcoming events.')).toBeVisible();
  await expect(page.locator('.empty-calendar')).toHaveCSS('background-color', 'rgb(22, 22, 22)');
  await expect(past).toHaveCount(0);
  await page.getByRole('link', {name:'Get Event Updates'}).click();
  await expect(page.locator('#newsletter')).toBeInViewport();
  await page.route('**/api/events?include=past', r=>r.fulfill({status:503}));
  await page.reload();
  await expect(page.getByText('We Couldn’t Load the Calendar')).toBeVisible();
  await expect(page.locator('.empty-calendar')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.empty-calendar')).toHaveCSS('border-top', '1px solid rgb(89, 89, 89)');
  await expect(page.getByText('Please try again shortly.')).toBeVisible();
  await expect(page.getByText('Get Event Updates')).toHaveCount(0);
  await page.unroute('**/api/events?include=past');
  await page.getByRole('button', { name: 'Try Again' }).click();
  await expect(page.locator('.calendar a.event-card').first()).toBeVisible();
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
      await expect(page.locator('.eyebrow')).toHaveCount(path === '/' || path === '/unknown-page' ? 1 : 0);
      if (path === '/about') {
        await expect(page.locator('h1')).toHaveText('A Shared Space in an Individual World');
        await expect(page.locator('.mission-story strong')).toContainText('Islam');
        const strips = page.locator('.photo-strip');
        await expect(strips).toHaveCount(2);
        const story = (await page.locator('.mission-story').boundingBox())!;
        const button = (await page.locator('.mission-story .button').boundingBox())!;
        const body = (await page.locator('.mission-story > p').last().boundingBox())!;
        const gapAbove = button.y - (body.y + body.height);
        const gapBelow = story.y + story.height - (button.y + button.height);
        expect(gapAbove).toBeGreaterThanOrEqual(19);
        expect(gapBelow).toBeCloseTo(gapAbove, 0);
        expect(story.x + story.width / 2).toBeCloseTo(width / 2, 0);
        for (const [index, strip] of (await strips.all()).entries()) {
          await expect(strip.locator('img')).toHaveCount(4);
          const box = (await strip.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          expect(box.height).toBeGreaterThan(box.width);
          expect(Math.abs(box.y - story.y)).toBeLessThan(10);
          expect(Math.abs(box.y + box.height - (story.y + story.height))).toBeLessThan(10);
          if (index === 0) expect(box.x + box.width).toBeLessThan(story.x);
          else expect(box.x).toBeGreaterThan(story.x + story.width);
        }
        await expect(page.getByRole('heading', { name: 'What We Do' })).toHaveCount(0);
      }
      if (path === '/contact') {
        await expect(page.locator('#contact-form')).toHaveCSS('border-width', '0px');
        await expect(page.locator('#contact-form input[name=name]')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path + ' ' + width).toBeLessThanOrEqual(1);
      const mobile = width < 768;
      await expect(page.locator('.header-row')).toHaveCSS('height', mobile ? '60px' : '64px');
      const logo = (await page.locator('.wide-logo').boundingBox())!;
      expect(logo.width).toBeCloseTo(mobile ? Math.min(152, width * .46) : 184, 0);
      await expect(page.locator('.join-link')).toHaveCSS('font-size', '16px');
      await expect(page.locator('.topbar nav')).toHaveCSS('font-size', '16px');
      await expect(page.locator('a[href$="#join"], #join')).toHaveCount(0);
      const footerLogo = page.locator('footer img');
      await footerLogo.scrollIntoViewIfNeeded();
      await expect.poll(() => footerLogo.evaluate((img: HTMLImageElement) => new URL(img.currentSrc, location.href).pathname))
        .toBe(width <= 940 ? '/brand/wide.svg' : '/brand/primary.svg');
      await expect(page.locator('footer .subscribe')).toHaveCount(0);
      await expect(page.locator('#newsletter .subscribe')).toHaveCount(1);
      await expect(page.locator('input[type=email]')).toHaveCount(['/contact', '/confirm'].includes(path) ? 2 : 1);
      if (width >= 1264) await expect(page.locator('.header-row')).toHaveCSS('width', '1200px');
      await expect(page.locator('.topbar')).toHaveCSS('width', width + 'px');
      await expect(page.locator('.topbar')).toHaveCSS('box-shadow', /inset/);
      const dividers = await page.locator('.header-row, main .border-t, footer, .footer-line, .calendar').evaluateAll(
        elements => elements.map(element => element.getBoundingClientRect().width)
      );
      for (const divider of dividers) expect(divider).toBeCloseTo(dividers[0], 0);
      const titleSize = path === '/' ? (mobile ? 40 : 60) : (mobile ? 32 : 42);
      await expect(page.locator('h1')).toHaveCSS('font-size', titleSize + 'px');
      await expect(page.locator('h1')).toHaveCSS('font-weight', '700');
      const widthsMatch = await page.locator('.page-intro .lead, .focused .lead, .hero .lead').evaluateAll(leads =>
        leads.every(p => {
          const title = p.parentElement!.querySelector('h1, h2')!.getBoundingClientRect();
          const lead = p.getBoundingClientRect();
          return Math.abs(lead.width - title.width * (p.closest(".events-intro, .inquiry-page") ? 1 : .92)) <= 1 &&
            Math.abs(lead.x + lead.width / 2 - title.x - title.width / 2) <= 1;
        }));
      expect(widthsMatch, path + ' ' + width).toBe(true);
      const lead = page.locator('.lead').first();
      if (await lead.count()) await expect(lead).toHaveCSS('font-size', mobile ? '16px' : '18px');
      if (path === '/events') await expect(page.locator('h2').first()).toHaveCSS('font-size', titleSize + 'px');
      if (path === '/contact') {
        await expect(page.locator('h1')).toHaveText('Connect With Us');
        await expect(page.locator('h1 span')).toHaveText('Us');
      }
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
  const invitationTrack = page.locator('.ribbon-track').last();
  for (const ribbon of [track, invitationTrack]) {
    await expect(ribbon).toHaveCSS('animation-direction', 'normal');
    const pixelsPerSecond = await ribbon.evaluate(element => {
      const groupWidth = parseFloat(getComputedStyle(element.querySelector('.ribbon-group')!).width);
      return groupWidth / parseFloat(getComputedStyle(element).animationDuration);
    });
    expect(pixelsPerSecond).toBeCloseTo(56, 0);
  }
  await expect(page.locator('.ribbon button')).toHaveCount(0);
  expect(await discoveryBanner.evaluate(element => element.nextElementSibling?.querySelector('h2')?.textContent)).toBe('At the Heart of Third Spæce');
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
  await page.getByRole('link',{name:'Meet New People, Build Friendships & Find Your Community'}).click();
  await expect(page).toHaveURL(/\/events$/);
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
  const invitation = page.locator('.ribbon-link').last();
  for (const element of [mainAction, banner, invitation]) {
    await expect(element).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(element).toHaveCSS('background-color', 'rgb(30, 144, 255)');
  }
  await expect(banner).toHaveAccessibleName('Discover Community Events, Meetups & Workshops in the DMV and PA');
  await expect(invitation).toHaveAccessibleName('Meet New People, Build Friendships & Find Your Community');
  for (const ribbon of [banner, invitation]) {
    await expect(ribbon).toHaveAttribute('href', '/events');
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
  const controls = [banner, invitation, page.locator('.join-link')];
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
    await invitation.hover();
    await expect(invitation).toHaveCSS('background-color', 'rgb(48, 153, 255)');
    await expect(invitation).toHaveCSS('box-shadow', glow);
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
  await page.locator('#contact-form').getByLabel('Email Address').fill('visitor@example.com');
  await page.getByLabel('Reason for Reaching Out').selectOption({label: 'General Inquiry'});
  await page.getByLabel('Message').fill('A local test message');
  await page.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByRole('status')).toContainText('No email was sent');

  expect(legacyIconRequests).toEqual([]);
});

test('homepage introductions, values, audiences and photo mosaic', async ({ page, isMobile }) => {
  await page.goto('/');
  const intros = page.locator('.page-intro');
  await expect(intros.locator('h2')).toHaveText([
    'Upcoming Events', 'At the Heart of Third Spæce', 'Good Company, Great Conversations', 'Frequently Asked Questions',
    'Stay Updated on New Events',
  ]);
  await expect(intros.locator('h2 + .lead')).toHaveCount(5);
  await expect(intros.locator('h2 span')).toHaveText(['Events', 'Third Spæce', 'Great Conversations', 'Questions', 'New Events']);
  for (const intro of await intros.all()) {
    await expect(intro).toHaveCSS('text-align', 'center');
    await expect(intro.locator('h2 span')).toHaveCSS('color', 'rgb(30, 144, 255)');
  }
  for (const name of ['Full Calendar', 'Our Story']) {
    const link = page.getByRole('link', { name });
    await expect(link).toHaveCSS('font-size', '18px');
    await expect(link.locator('svg')).toHaveCSS('width', '22px');
  }
  await expect(page.locator('.ribbon + section + section + .ribbon')).toHaveCount(1);
  await expect(page.locator('.hero .lead')).toContainText('Rooted in Islamic values. Open to everyone.');
  await expect(page.locator('#events')).toContainText('Coming solo? You’re always welcome.');
  await expect(page.getByText(/Rooted in Islamic values/)).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Our Story' })).toHaveAttribute('href', '/about');
  for (const word of ['Value', 'Welcome']) {
    const highlight = page.locator('h3').getByText(word, { exact: true });
    await expect(highlight).toHaveCSS('color', 'rgb(30, 144, 255)');
  }
  await expect(page.getByRole('list', { name: 'What We Value' }).locator('li')).toHaveText([
    'Faith', 'Community', 'Authenticity', 'Connection', 'Belonging', 'Personal Growth', 'Collaboration',
  ]);
  await expect(page.getByRole('list', { name: 'Who We Welcome' }).locator('li')).toHaveText([
    'Students', 'Graduates', 'Professionals', 'Entrepreneurs', 'Founders', 'Creators', 'Business Owners', 'Community Builders',
    'Educators', 'Mentors', 'Volunteers', 'Innovators', 'Newcomers', 'Parents', 'Lifelong Learners', 'Everyone',
  ]);
  await expect(page.locator('.badges svg[aria-hidden=true]')).toHaveCount(23);
  for (const group of await page.locator('.badges').all()) {
    const badges = await group.locator('li').evaluateAll(items => items.map(item => item.getBoundingClientRect().width));
    expect(Math.max(...badges) - Math.min(...badges)).toBeGreaterThan(40);
  }
  const photos = page.locator('.photo-mosaic img');
  await expect(photos).toHaveCount(10);
  expect(await photos.evaluateAll(images => new Set(images.map(img => img.getAttribute('src'))).size)).toBe(10);
  const heights = await photos.evaluateAll(images => images.map(img => img.getBoundingClientRect().height));
  expect(heights.filter(h => h > heights[1] * 1.5)).toHaveLength(isMobile ? 0 : 2);
  expect(await page.locator('main').evaluate(el => getComputedStyle(el, '::before').maskImage)).toContain('50%');
});

test('banners, animated links and accessible FAQs', async ({ page, isMobile }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Upcoming Events' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Frequently Asked Questions' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Partner With Us', exact: true })).toBeVisible();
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

test('inline links are bold and underlined only on interaction', async ({ page }) => {
  await page.goto('/contact');
  await expect(page.locator('#contact-form')).not.toContainText('We’ll use your details');
  await expect(page.locator('#contact-form a[href="/privacy"]')).toHaveCount(0);
  await page.locator('footer').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL('/privacy');
  const email = page.locator('.policy .inline-link');
  await expect(email).toHaveCSS('font-weight', '700');
  await expect(email).toHaveCSS('text-decoration-line', 'none');
  await expect(email).toHaveCSS('background-size', '0% 2px');
  await page.keyboard.press('Tab');
  await email.focus();
  await expect(email).toHaveCSS('background-size', '100% 2px');
  await email.blur();
  await expect(email).toHaveCSS('background-size', '0% 2px');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await email.hover();
    await expect(email).toHaveCSS('background-size', '100% 2px');
  }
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
  await expect(page.locator('#contact-form').getByLabel('Email Address')).toHaveAttribute('placeholder', 'you@example.com');
  await expect(page.getByLabel('Organization (Optional)')).toHaveAttribute('placeholder', 'e.g. Neighborhood Studio');
  await expect(page.getByLabel('Message')).toHaveAttribute('placeholder', 'Tell us how we can help…');
  await expect(reason).toHaveValue('');
  await expect(reason.locator('option')).toHaveText([
    'Choose a Reason', 'Event or Registration Question', 'Accessibility or Accommodations', 'Suggest an Event',
    'Offer a Venue', 'Partnership Inquiry', 'Host an Event', 'Collaborate on a Project', 'Sponsor a Gathering', 'Press or Media', 'General Inquiry',
  ]);
  for (const field of [name, page.getByLabel('Message'), reason]) {
    const before = await field.boundingBox();
    await field.focus();
    await expect(field).toHaveCSS('outline-width', '3px');
    const after = await field.boundingBox();
    expect(after?.width).toBe(before?.width);
    expect(after?.height).toBe(before?.height);
  }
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
    whatToExpect: 'Say hello.\n\nBring a <pen>.',
    description: 'Bring a notebook. <b>This remains plain text.</b>',
  };
  await page.route('**/api/events', route => route.fulfill({ json: { events: [event] } }));
  await page.goto('/');
  await expect(page.getByRole('link', {name:'View Details for Live workshop'})).toHaveAttribute('href', '/events/' + event.id);

  const shell = await request.get('/events/sample-upcoming-1');
  expect(shell.ok()).toBeTruthy();
  const html = await shell.text();
  const detailPath = '/events/' + event.id;
  for (const [past, registrationClosed] of [[false, undefined], [true, false], [false, true]] as const) {
    const data = JSON.stringify({ status: 'ready', event: { ...event, registrationClosed }, past }).replaceAll('<', '\\u003c');
    await page.route('**' + detailPath, route => route.fulfill({
      contentType: 'text/html',
      body: html.replace(/(<script type="application\/json" id="event-page-data">).*?(<\/script>)/s, (_, open, close) => open + data + close),
    }), {times:1});
    await page.goto(detailPath);
    await expect(page.getByRole('heading', {name:'Live workshop', level:1})).toBeVisible();
    await expect(page.locator('.event-description')).toHaveText(event.description);
    await expect(page.locator('#newsletter .subscribe')).toHaveCount(1);
    await expect(page.getByRole('heading', {name:'What to Expect'})).toHaveCount(past ? 0 : 1);
    await expect(page.getByText(/Coming on your own/)).toHaveCount(0);
    if (!past) await expect(page.getByText(event.whatToExpect)).toHaveCSS('white-space', 'pre-wrap');
    const description = (await page.locator('.event-description').boundingBox())!;
    const panel = (await page.locator('.event-detail-facts').boundingBox())!;
    expect(description.x).toBeCloseTo(panel.x, 0);
    expect(description.width).toBeCloseTo(panel.width, 0);
    for (const name of ['Agenda', 'Hosted By', 'Event Recap', 'Event Partners', 'Sample Event']) {
      await expect(page.getByText(name, {exact: true})).toHaveCount(0);
    }
    await expect(page.getByText('Add to Calendar')).toHaveCount(past ? 0 : 1);
    if (past || registrationClosed) {
      await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toBeVisible();
      await expect(page.locator('.registration-bar, .luma-action')).toHaveCount(0);
      await expect(page.getByRole('button', {name:'Share Event'})).toBeVisible();
    } else {
      const register = page.getByRole('link', {name:'Register on Luma'});
      await expect(register).toHaveAttribute('href', event.url);
      await page.context().route(event.url, route => route.fulfill({contentType: 'text/html', body: 'Luma registration'}));
      const [popup] = await Promise.all([page.waitForEvent('popup'), register.click()]);
      await expect(popup).toHaveURL(event.url);
      await popup.close();
      await expect(page).toHaveURL(detailPath);
    }
  }
});

test('gallery waits a full interval after each return from a hidden tab', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install({ time: new Date('2030-01-02T12:00:00Z') });
  await page.clock.pauseAt(new Date('2030-01-02T12:00:01Z'));
  await page.goto('/');
  const current = page.locator('.gallery .current img');
  const setHidden = (hidden: boolean) => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

  await page.clock.runFor(3500);
  await expect(current).toHaveAttribute('src', /friends-at-the-table/);
  for (const duration of [60000, 120000]) {
    await setHidden(true);
    await page.clock.fastForward(duration);
    await expect(current).toHaveAttribute('src', /friends-at-the-table/);
    await setHidden(false);
    await page.clock.runFor(3499);
    await expect(current).toHaveAttribute('src', /friends-at-the-table/);
  }
  await page.clock.runFor(1);
  await expect(current).toHaveAttribute('src', /laughing/);
  await page.clock.runFor(3499);
  await expect(current).toHaveAttribute('src', /laughing/);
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
  await expect(page.locator('.hero-word-current')).not.toHaveText('Students');
  await page.clock.runFor(2000);
  await expect(page.locator('.hero-word-current')).toHaveText('Students');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.hero-word-current')).toHaveText('Everyone');
  await expect(current).toHaveCSS('transition-duration', '0s');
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
  await expect(word).toHaveText('Students');
  const heading = page.getByRole('heading', {level: 1});
  const initialHeading = await heading.boundingBox();
  const heroLead = page.locator('.hero .lead');
  const initialLead = await heroLead.boundingBox();
  const prefix = page.locator('.hero-title > span').first();
  const start = (await prefix.boundingBox())!;
  const center = page.viewportSize()!.width / 2;
  const stacked = page.viewportSize()!.width <= 540;
  let averageCenter = 0;
  const rotation = ['Creators', 'Founders', 'Entrepreneurs', 'Professionals', 'Newcomers', 'Everyone', 'Students'];
  for (const expected of rotation) {
    await page.clock.runFor(2000);
    await expect(word).toHaveText(expected);
    expect(await prefix.boundingBox()).toEqual(start);
    expect(await heroLead.boundingBox()).toEqual(initialLead);
    const box = (await word.boundingBox())!;
    if (stacked) {
      expect(Math.abs(box.x + box.width / 2 - center)).toBeLessThan(1);
    } else {
      averageCenter += (start.x + box.x + box.width) / 2;
    }
  }
  if (stacked) expect(Math.abs(start.x + start.width / 2 - center)).toBeLessThan(1);
  else expect(Math.abs(averageCenter / rotation.length - center)).toBeLessThan(4);
  expect(await heading.boundingBox()).toEqual(initialHeading);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(word).toHaveText('Everyone');
  await page.clock.runFor(4000);
  await expect(word).toHaveText('Everyone');
});

test('all twelve samples open complete detail pages', async ({ page, browserName, isMobile }) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The full fixture set is checked once, with a sample detail checked on every profile.');
  await page.goto('/events');
  const rows = page.locator('.calendar a.event-card');
  await page.getByRole('button', { name: 'Show More (5)' }).click();
  await expect(rows).toHaveCount(12);
  const events = await rows.evaluateAll(list => list.map(item => ({
    href: item.getAttribute('href')!, title: item.querySelector('h3')!.textContent!,
    past: !!item.closest('.past-calendar'),
  })));
  const posters = new Set<string>();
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
    expect(story).toMatch(/^SAMPLE — /);
    const words = story.slice('SAMPLE — '.length).trim().split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(150);
    expect(words).toBeLessThanOrEqual(220);
    expect(story.split('\n\n').length).toBeGreaterThanOrEqual(3);
    expect(story).not.toEqual(await page.locator('.event-description').innerText());
    await expect(page.getByText('Add to Calendar')).toHaveCount(past ? 0 : 1);
    await expect(page.getByText('View on Map')).toBeVisible();
    if (past || href.endsWith('upcoming-4')) {
      await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toBeVisible();
      await expect(page.locator('.event-actions .luma-action')).toHaveCount(0);
    } else {
      await expect(page.locator('.event-actions').getByRole('link', {name:'Register on Luma'})).toBeVisible();
    }
    const poster = page.locator('.event-detail-photo.sample-poster');
    expect((await poster.locator('.poster-title text').allTextContents()).join(' ')).toBe(title);
    await expect(poster.locator('.poster-meta > span')).toHaveText(await page.locator('.event-fact').nth(1).locator('p').innerText());
    const art = poster.locator('.poster-art');
    await art.evaluate((img: HTMLImageElement) => img.decode());
    posters.add((await art.getAttribute('src'))!);
    if (!past) continue;
    hosts.add(await page.locator('.event-host ul').innerText());
    vendors.add(await page.locator('.event-detail-facts ul').innerText());
    recaps.add(story);
  }
  expect(posters.size).toBe(12);
  for (const entries of [hosts, vendors, recaps]) expect(entries.size).toBe(8);
});

test('Vite hot reload serves every past event detail and handles feed failures', async ({ page, browserName, isMobile }, testInfo) => {
  test.skip(browserName !== 'chromium' || isMobile, 'The Vite route uses the shared detail view already checked on all profiles.');
  const vite = testInfo.config.metadata.viteURL as string;
  const calendar = vite + '/events';
  const archive = page.locator('.past-calendar .event-card');
  await page.goto(calendar);
  await expect(archive).toHaveCount(3);
  for (let i = 0; i < 8; i++) {
    if (i === 3) await page.getByRole('button', { name: 'Show More (5)' }).click();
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

test('location badges combine states and reset upcoming and past events', async ({ page }) => {
  const locations = ['Pittsburgh, PA 15213, USA', 'Arlington, Virginia', 'Bethesda, MD', 'Washington, DC', 'Location hidden'];
  const events = locations.map((location, i) => ({
    id: String(i), title: location, location, start: '2030-05-15T14:00:00Z', timeZone: 'America/New_York',
  }));
  await page.route('**/api/events?include=past', route => route.fulfill({ json: { events, pastEvents: [events[2]] } }));
  await page.goto('/events');
  const filter = (name: string) => page.getByRole('button', { name: name + (name === 'All locations' ? ' (5)' : ' (1)'), exact: true }).click();
  await expect(page.locator('.events-intro span')).toHaveCSS('color', 'rgb(30, 144, 255)');
  await expect(page.locator('.location-filters button').last()).toHaveText('All locations (5)');
  const selected = page.locator('.location-filters button[aria-pressed=true]');
  await expect(selected).toHaveCSS('color', 'rgb(255, 255, 255)');
  const gaps = await page.locator('.location-filters').evaluate(group => {
    const bounds = group.getBoundingClientRect();
    const locations = group.querySelectorAll('button');
    const rows = new Map<number, number>();
    for (const button of locations) {
      const { top, right } = button.getBoundingClientRect();
      rows.set(top, bounds.right - right);
    }
    return [...rows.values()];
  });
  for (const gap of gaps) expect(gap).toBeCloseTo(0, 0);
  const badge = page.locator('.location-filters button').first();
  await expect(badge).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(badge).toHaveCSS('border-top', '1px solid rgb(89, 89, 89)');
  await expect(badge).toHaveCSS('transition-duration', '0s');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await badge.hover();
    await expect(badge).toHaveCSS('transition-duration', /0\.2s/);
    await expect(badge).toHaveCSS('border-top', '1px solid rgb(89, 89, 89)');
  }
  const titles = page.locator('.calendar h3');
  await filter('Pennsylvania');
  await expect(titles).toHaveText([locations[0]]);
  await filter('Virginia');
  await expect(titles).toHaveText(locations.slice(0, 2));
  await expect(selected).toHaveCount(2);
  for (const button of await selected.all()) {
    await expect(button).toHaveCSS('background-color', 'rgb(30, 144, 255)');
    await expect(button).toHaveCSS('border-color', 'rgba(0, 0, 0, 0)');
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
  }
  await page.reload();
  await expect(titles).toHaveText(locations.slice(0, 2));
  await expect(page.locator('.calendar a').first()).toHaveAttribute('href', '/events/0?location=PA,VA');
  await filter('Pennsylvania');
  await filter('Maryland');
  await expect(titles).toHaveText([locations[1], locations[2], locations[2]]);
  await filter('All locations');
  await filter('DC');
  await expect(titles).toHaveText([locations[3]]);
  await filter('DC');
  await expect(titles).toHaveCount(6);
  await page.goto('/');
  await expect(page.getByRole('group', { name: 'Filter by location' })).toHaveCount(0);
});

test('event details return to the selected locations', async ({ page }) => {
  await page.goto('/events?location=MD');
  await page.locator('.calendar a').first().click();
  await page.getByRole('link', { name: 'Back to Events' }).click();
  await expect(page.locator('.location-filters [aria-pressed=true]')).toHaveText('Maryland (2)');
  await page.goto('/contact');
  await expect(page.locator('h1 span')).toHaveCSS('color', 'rgb(30, 144, 255)');
  await expect(page.locator('.inquiry-page .lead')).toHaveText('Ask about an event, suggest a meetup, or work with us on a gathering');
});

test('homepage calendar failure keeps the page background and retries', async ({ page }) => {
  await page.route('**/api/events', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/');
  const panel = page.locator('.empty-calendar');
  await expect(panel).toContainText('We Couldn’t Load the Calendar');
  await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(panel).toHaveCSS('border-top', '1px solid rgb(89, 89, 89)');
  await panel.getByRole('button', { name: 'Try Again' }).click();
  await expect(page.locator('.cards .event-card').first()).toBeVisible();
});

test('social links leave the original page open', async ({ page, context }) => {
  await page.goto('/about');
  const original = page.url();
  await context.route('https://**', route => route.fulfill({ contentType: 'text/html', body: 'Social profile' }));
  for (const link of await page.locator('.footer-socials a').all()) {
    const popup = page.waitForEvent('popup');
    await link.click();
    const profile = await popup;
    await expect(profile).toHaveURL(new URL((await link.getAttribute('href'))!).href);
    expect(await profile.evaluate(() => window.opener === null)).toBe(true);
    await profile.close();
    await expect(page).toHaveURL(original);
  }
});

test('mosaic viewer wraps around and restores focus', async ({ page }) => {
  await page.goto('/');
  const first = page.locator('.photo-mosaic button').first();
  await first.click();
  const viewer = page.getByRole('dialog', { name: 'Community photos' });
  await expect(viewer).toContainText('1 / 10');
  await page.keyboard.press('ArrowLeft');
  await expect(viewer).toContainText('10 / 10');
  await viewer.getByRole('button', { name: 'Next photo' }).click();
  await expect(viewer.locator('img')).toHaveAttribute('src', /laughing/);
  await viewer.evaluate(dialog => {
    dialog.dispatchEvent(Object.assign(new Event('touchstart', { bubbles: true }), { touches: [{ clientX: 250, clientY: 110 }] }));
    dialog.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true }), { changedTouches: [{ clientX: 50, clientY: 115 }] }));
  });
  await expect(viewer).toContainText('2 / 10');
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(first).toBeFocused();
});

test('share uses canonical event links and falls back to copy', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ url }: ShareData) => { document.title = url!; } });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (url: string) => { document.title = url; } } });
  });
  await page.goto('/events/sample-upcoming-1?location=MD');
  const share = page.getByRole('button', { name: 'Share Event' });
  await share.click();
  await expect(page).toHaveTitle('https://thirdspaece.com/events/sample-upcoming-1');
  expect(await share.locator('.icon').evaluate(icon => icon.getAnimations().length)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await share.hover();
    await expect(share.locator('.icon')).toHaveCSS('translate', 'none');
  }
  const movement = await share.evaluate(button => {
    const icon = button.querySelector('.icon')!;
    (button as HTMLButtonElement).click();
    const animation = icon.getAnimations().find(a =>
      (a.effect as KeyframeEffect).getKeyframes().some(frame => frame.transform))!;
    animation.currentTime = 0;
    const start = icon.getBoundingClientRect().x;
    animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
    const middle = icon.getBoundingClientRect().x;
    animation.finish();
    return [middle - start, icon.getBoundingClientRect().x - start];
  });
  expect(movement[0]).toBeCloseTo(3, 0);
  expect(movement[1]).toBeCloseTo(0, 0);
  await page.goto('/events/sample-past-1?location=PA');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await page.getByRole('button', { name: 'Share Event' }).click();
  await expect(page).toHaveTitle('https://thirdspaece.com/events/sample-past-1');
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
});

test('forms show validation tooltips, preserve the legacy host link and count message characters', async ({ page }) => {
  const tooltip = page.getByRole('tooltip');
  async function checkPosition(field: import('@playwright/test').Locator) {
    await expect(tooltip).toHaveCount(1);
    const offset = await field.evaluate(input => {
      const box = input.getBoundingClientRect();
      const id = input.getAttribute('aria-describedby')!.split(' ')[0];
      const bubble = document.getElementById(id)!.getBoundingClientRect();
      return { x: bubble.x + bubble.width / 2 - box.x - box.width / 2, y: bubble.y - box.bottom, overflow: bubble.width - box.width };
    });
    expect(offset.x).toBeCloseTo(0, 0);
    expect(offset.y).toBeCloseTo(0, 0);
    expect(offset.overflow).toBeLessThanOrEqual(0);
  }
  await page.clock.install();
  await page.goto('/contact?topic=host');
  await expect(page.getByLabel('Reason for Reaching Out')).toHaveValue('host');
  const form = page.locator('#contact-form');
  const height = await form.evaluate(el => el.getBoundingClientRect().height);
  await page.getByRole('button', {name: 'Send Message'}).click();
  const name = page.getByLabel('Your Name');
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription('Enter your name');
  const tip = page.getByRole('tooltip').filter({ hasText: 'Enter your name' });
  await expect(tip).toHaveCSS('position', 'absolute');
  await expect(tip).toHaveCSS('background-color', 'rgb(255, 235, 241)');
  await expect(tip).toHaveCSS('color', 'rgb(223, 0, 0)');
  await checkPosition(name);
  await page.clock.fastForward(3100);
  await expect(tooltip).toBeHidden();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAccessibleDescription('Enter your name');
  await page.getByRole('button', {name: 'Send Message'}).click();
  await expect(tip).toBeVisible();
  expect(await form.evaluate(el => el.getBoundingClientRect().height)).toBe(height);
  await name.fill('Visitor');
  await expect(tip).toBeHidden();
  await expect(name).toHaveAttribute('aria-invalid', 'false');
  const contactEmail = form.getByLabel('Email Address');
  await contactEmail.focus();
  await checkPosition(contactEmail);
  await contactEmail.fill('unfinished');
  await expect(contactEmail).toHaveAttribute('aria-invalid', 'true');
  await contactEmail.fill('visitor@example.com');
  await expect(tooltip).toBeHidden();
  const reason = page.getByLabel('Reason for Reaching Out');
  await reason.focus();
  await reason.selectOption('');
  await reason.blur();
  await checkPosition(reason);
  const message = page.getByRole('textbox', {name: 'Message'});
  await message.focus();
  await checkPosition(message);
  await page.getByRole('textbox', {name: 'Message'}).fill('a'.repeat(2900));
  await expect(page.locator('#message-count.near-limit')).toHaveText('2,900 / 3,000');
  await page.goto('/');
  const email = page.getByLabel('Newsletter email address');
  const newsletter = page.locator('.subscribe');
  const originalHeight = await newsletter.evaluate(el => el.getBoundingClientRect().height);
  await email.fill('incomplete');
  await email.blur();
  await expect(email).toHaveAccessibleDescription('Enter a valid email address');
  await checkPosition(email);
  await expect(page.getByRole('tooltip')).toBeVisible();
  expect(await newsletter.evaluate(el => el.getBoundingClientRect().height)).toBe(originalHeight);
  await email.focus();
  await email.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
});

test('past events reset to three and hide the toggle for smaller selections', async ({ page }) => {
  const pastEvents = Array.from({length: 7}, (_, i) => ({
    id: String(i), title: 'Meetup ' + i, location: i < 3 ? 'Pittsburgh, PA' : 'Bethesda, MD',
    start: '2025-01-01T10:00:00Z', timeZone: 'America/New_York',
  }));
  await page.route('**/api/events?include=past', route => route.fulfill({json: {events: [], pastEvents}}));
  await page.goto('/events');
  const links = page.locator('.past-calendar a');
  const toggle = page.getByRole('button', {name: /Show More|Show Less/});
  await expect(links).toHaveCount(3);
  await toggle.click();
  await expect(links).toHaveCount(7);
  await page.getByRole('button', { name: /Pennsylvania/ }).click();
  await expect(links).toHaveCount(3);
  await expect(toggle).toHaveCount(0);
  await page.getByRole('button', { name: /All locations/ }).click();
  await expect(links).toHaveCount(3);
  await expect(toggle).toHaveText('Show More (4)');
  await page.getByRole('button', { name: /Virginia/ }).click();
  await expect(links).toHaveCount(0);
  await expect(toggle).toHaveCount(0);
});

test('expired confirmations can request a fresh link without subscribing automatically', async ({ page }) => {
  await page.route('**/api/subscribe/confirm', route => route.fulfill({status: 410, json: {message: 'Expired'}}));
  await page.goto('/confirm#' + 'A'.repeat(100));
  await page.getByRole('button', {name:'Confirm Subscription'}).click();
  const email = page.getByLabel('Confirmation email address');
  const resend = page.getByRole('button', {name:'Resend Confirmation'});
  await resend.click();
  await expect(email).toBeFocused();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await email.fill('visitor@example.com');
  await page.route('**/api/subscribe', route => route.fulfill({status: 429, json: {message:'Please wait a minute.'}}), {times:1});
  await resend.click();
  await expect(page.getByRole('alert')).toHaveText('Please wait a minute.');
  await expect(email).toHaveValue('visitor@example.com');
  await page.route('**/api/subscribe', route => route.fulfill({status: 202, json: {accepted:true}}));
  const sent = page.waitForRequest('**/api/subscribe');
  await resend.click();
  const body = (await sent).postDataJSON();
  expect(body.email).toBe('visitor@example.com');
  expect(body).not.toHaveProperty('confirmation');
  await expect(page.getByRole('status')).toContainText('Check your inbox');
});

test('calendar restores the selected row and expanded archive on both return paths', async ({ page }) => {
  const pastEvents = Array.from({length: 15}, (_, i) => ({
    id: i === 8 ? 'sample-past-1' : String(i), title: 'Event ' + i, location: 'Bethesda, MD',
    start: '2025-01-01T10:00:00Z', timeZone: 'America/New_York',
  }));
  await page.route('**/api/events?include=past', route => route.fulfill({json: {events: [], pastEvents}}));
  await page.goto('/events?location=MD');
  await page.getByRole('button', {name: 'Show More (12)'}).click();
  const row = page.locator('a[href="/events/sample-past-1?location=MD"]');
  for (const browserBack of [false, true]) {
    await row.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const top = await row.evaluate(el => el.getBoundingClientRect().top);
    await row.click();
    await expect(page).toHaveURL(/sample-past-1/);
    pastEvents.unshift({...pastEvents[0], id: 'new-' + browserBack});
    if (browserBack) await page.goBack();
    else await page.getByRole('link', {name:'Back to Events'}).click();
    await expect(page).toHaveURL('/events?location=MD');
    await expect(page.getByRole('button', {name:'Show Less'})).toBeVisible();
    // Mobile WebKit rounds scroll offsets to whole CSS pixels.
    await expect.poll(async () => Math.abs(await row.evaluate(el => el.getBoundingClientRect().top) - top)).toBeLessThanOrEqual(1);
  }
  await page.goto('/events');
  await expect(page.getByRole('button', {name:/Show More/})).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('poster and keyboard open the same event, filtered signup works independently', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.cards a').first();
  await card.locator('.poster-art').click();
  await expect(page).toHaveURL(/events\/sample-upcoming-1$/);
  await expect(page.getByRole('heading', {name: 'What to Expect'})).toHaveCount(0);
  await page.goto('/');
  await card.press('Enter');
  await expect(page).toHaveURL(/events\/sample-upcoming-1$/);
  await page.route('**/api/events?include=past', route => route.fulfill({json:{events:[]}}));
  await page.goto('/events?location=PA');
  await expect(page.getByRole('button', {name:'Clear filters'})).toBeVisible();
  await page.getByRole('link', {name:'Get Event Updates'}).click();
  await expect(page.locator('#newsletter')).toBeInViewport();
  await page.route('**/api/subscribe', route => route.fulfill({json:{accepted:true}}));
  await page.locator('#newsletter input[type=email]').fill('visitor@example.com');
  await page.getByRole('button', {name:'Subscribe', exact:true}).click();
  await expect(page.locator('#newsletter [role=status]')).toContainText('Check your inbox');
});
