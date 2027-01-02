import { expect, test } from '@playwright/test';
import { contrast } from './contrast';

const restGlow = 'rgba(38, 159, 255, 0.35) 0px 0px 14px 0px';
const glow = 'rgba(38, 159, 255, 0.5) 0px 0px 20px 0px';
const strongGlow = 'rgba(38, 159, 255, 0.5) 0px 0px 22px 0px';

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
  await expect(poster).toHaveAttribute('href', '/events/coffee-meetup-383c18');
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
  await expect(past.getByRole('link')).toHaveCount(6);
  await past.getByRole('button', {name: 'Show More (2)'}).click();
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
  await expect(page.locator('.calendar .calendar-thumb')).toHaveCount(12);
  await expect(page.locator('.calendar a.event-card')).toHaveCount(12);
  await page.mouse.move(0, 0);
  await expect(page.locator('.calendar .row-action').first()).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(page.locator('.calendar .row-action svg')).toHaveCount(12);
  await expect(page.locator('.calendar .row-action svg').first()).toHaveAttribute('data-icon', 'arrow-right');
  await past.getByRole('button', { name: 'Show Less' }).click();
  await expect(past.getByRole('link')).toHaveCount(3);
  await expect(page.locator('main')).not.toContainText('Local preview');
  const row = page.locator('.calendar a.event-card').first();
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/events\/coffee-meetup-383c18$/);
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
  const venue = await page.locator('.event-fact').filter({ has: page.getByRole('heading', { name: 'Location' }) }).locator('p').innerText();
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
  await expect(page).toHaveURL(/\/events\/neighborhood-coffee-meetup-a47023$/);
  await expect(page.getByRole('heading', {level:1, name:'Neighborhood Coffee Meetup'})).toBeVisible();
  await expect(page.locator('.event-detail-facts').getByText('Juniper Reading Room, Washington, DC')).toBeVisible();
  const shell = (await page.locator('.event-detail').boundingBox())!;
  const header = (await page.locator('.header-row').boundingBox())!;
  const media = (await page.locator('.event-detail-photo').boundingBox())!;
  const posterButton = page.getByRole('button', { name: 'Download Poster' });
  await expect(posterButton.locator('[data-icon="download"]')).toBeVisible();
  await expect(posterButton).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const control = (await posterButton.boundingBox())!;
  expect(control.y - media.y).toBeCloseTo(12, 0);
  expect(media.x + media.width - control.x - control.width).toBeCloseTo(12, 0);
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
  await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toHaveCount(0);
  await expect(page.locator('.event-detail-facts h3')).toHaveText(['Date and Time', 'Location', 'Vendors', 'Collaborators']);
  await expect(page.getByText('No collaborators for this event')).toBeVisible();
  await expect(page.locator('.event-detail-media h2')).toHaveText(['Hosted By', 'Speakers']);
  await expect(page.locator('.event-host .org-separator')).toHaveText(',');
  await expect(page.locator('.event-detail-facts .org-separator')).toHaveText(',');
  const vendor = page.getByRole('button', {name: 'Juniper Reading Room'});
  await vendor.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Juniper Reading Room' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(vendor).toBeFocused();
  // WebKit uses Option-Tab to include buttons in keyboard navigation.
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(page.locator('.event-detail-facts button').last()).toBeFocused();
  await expect(page.locator('.event-detail-facts button').last()).toHaveCSS('color', 'rgb(38, 159, 255)');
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

test('multi-day events list every day and group the agenda', async ({ page }) => {
  await page.goto('/events/weekend-ddff11');
  const facts = page.locator('.event-detail-facts');
  await expect(facts.locator('.event-days li')).toHaveText([/Thursday, May 16, 2030\s*10:00 AM to 4:00 PM EDT/, /Wednesday, May 22, 2030\s*6:00 PM to 9:00 PM EDT/]);
  await expect(page.locator('.event-agenda-day')).toHaveText(['Day 1: Thursday, May 16, 2030', 'Day 2: Wednesday, May 22, 2030']);
  await expect(page.locator('.event-agenda').first().locator('li')).toHaveText([/10:00 AM EDT\s*Coffee/, /11:00 AM EDT\s*Morning session/]);
  await expect(page.locator('.event-agenda').last().locator('li')).toHaveText([/6:00 PM EDT\s*Evening session\s*Upstairs/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Cards and generated posters show the range instead of one day's time.
  await page.route('**/api/events*', async route => {
    const feed = await (await route.fetch()).json();
    const days = [{ start: '2030-05-16T14:00:00Z', end: '2030-05-16T20:00:00Z' }, { start: '2030-05-17T14:00:00Z', end: '2030-05-17T20:00:00Z' }];
    Object.assign(feed.events[0], { start: days[0].start, end: days[1].end, days, timeZone: 'America/New_York' });
    await route.fulfill({ json: feed });
  });
  await page.goto('/');
  const card = page.locator('a.event-card').first();
  await expect(card.locator('.event-info time')).toHaveText('May 16 to May 17, 2030');
  await expect(card.locator('.poster-meta div span')).toHaveText(['May 16 to May 17, 2030', '2 days']);
});

test('collaborator credits display independently of vendors and optional roles', async ({ page }) => {
  await page.goto('/events/credits-aabbcc');
  const facts = page.locator('.event-detail-facts');
  await expect(facts.getByText('No vendors for this event')).toBeVisible();
  await facts.getByRole('button', { name: 'Alex Lee (Videographer)' }).click();
  const modal = page.getByRole('dialog', { name: 'Alex Lee' });
  await expect(modal.locator('.profile-badge')).toHaveCount(0);
  await expect(modal.getByRole('link', { name: 'Website' })).toHaveAttribute('href', 'https://example.com/');
  await page.mouse.move(0, 0);
  await expect.poll(() => contrast(modal.locator('.profile-links a').first(), 'background-color', modal, 'background-color')).toBeGreaterThan(1.9);
  await page.keyboard.press('Escape');
  await facts.getByRole('button', { name: 'Jamie' }).click();
  await expect(page.getByRole('dialog', { name: 'Jamie' }).locator('.profile-badge')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(facts.locator('.monogram')).toHaveText('AL');
  await expect(facts.locator('li').last()).toHaveText('Jamie');
  await expect(facts.locator('li img')).toHaveAttribute('src', '/images/coffee-meetup-560.webp');
  // The logo keeps the framing chosen in the directory, here and in the profile.
  for (const logo of [facts.locator('li img'), page.getByRole('dialog', { name: 'Jamie' }).locator('header img')]) {
    if (!await logo.count()) await facts.getByRole('button', { name: 'Jamie' }).click();
    await expect(logo).toHaveCSS('object-fit', 'contain');
    await expect(logo).toHaveCSS('object-position', '30% 70%');
    await expect(logo).toHaveCSS('scale', '1.5');
  }
  await page.keyboard.press('Escape');
  await expect(facts.getByText('No collaborators for this event')).toHaveCount(0);
});

test('people preview their links on hover, and places open a menu', async ({ page, isMobile }) => {
  await page.goto('/events/socials-ddeeff');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.event-speakers h3')).toHaveText(['Quiet Speaker', 'One Speaker', 'Many Speaker']);
  await expect(page.locator('.social-target .icon')).toHaveCount(0);
  const options = page.locator('.event-options:visible');
  const title = page.getByRole('heading', { level: 1 });

  if (!isMobile) {
    const many = page.getByRole('button', { name: 'Many Host' });
    const speaker = page.getByRole('button', { name: 'Many Speaker' });
    for (const [name, href] of [['Old Host', 'https://www.linkedin.com/company/old'], ['One Vendor', 'https://www.threads.com/@one'],
      ['One Speaker', 'https://www.youtube.com/@one']]) {
      await page.getByRole('button', { name }).hover();
      const direct = options.getByRole('link');
      await expect(direct).toHaveCount(1);
      await expect(direct).toHaveAttribute('href', href);
      await expect(direct).toHaveAttribute('target', '_blank');
      await expect(direct).toHaveAttribute('rel', 'noopener noreferrer');
      expect((await direct.boundingBox())!.height).toBeCloseTo(44, 0);
      await title.hover();
      await expect(options).toHaveCount(0);
    }
    await many.hover();
    await expect(many).toHaveCSS('color', 'rgb(38, 159, 255)');
    await expect(options.getByRole('link')).toHaveText(['Instagram instagram.com/first', 'Instagram instagram.com/second', 'X']);
    await expect(options.locator('svg').last()).toHaveAttribute('data-icon', 'x-twitter');
    // The pointer can travel into the menu, and only one menu shows at a time.
    await options.getByRole('link').last().hover();
    await expect(options.getByRole('link')).toHaveCount(3);
    await speaker.hover();
    await expect(options.getByRole('link')).toHaveText(['YouTube', 'TikTok']);
    await title.hover();
    await expect(options).toHaveCount(0);
    // Menus fade in and out, also for people who prefer reduced motion, as these tests do.
    const fades = await many.evaluate(button => {
      const root = button.closest('.event-menu')!;
      const menu = root.querySelector('.event-options')!;
      return ['pointerenter', 'pointerleave'].map(type => {
        root.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse' }));
        const fade = menu.getAnimations().find(animation => (animation as CSSTransition).transitionProperty === 'opacity');
        fade?.finish();
        return [type, fade?.effect?.getTiming().duration];
      });
    });
    expect(fades).toEqual([['pointerenter', 200], ['pointerleave', 200]]);
    await expect(options).toHaveCount(0);
    for (const target of [many, speaker]) {
      await target.hover();
      const box = (await options.boundingBox())!;
      const menu = (await page.locator('.event-menu', { has: target }).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(Math.abs(box.x + box.width - menu.x - menu.width)).toBeLessThan(1);
      await options.getByRole('link').last().click({ trial: true });
      await title.hover();
      await expect(options).toHaveCount(0);
    }
  }

  // A menu without a profile also opens by click, touch and keyboard.
  const place = page.getByRole('button', { name: 'View on Map' });
  await place.focus();
  await page.keyboard.press('Enter');
  await expect(place).toHaveAttribute('aria-expanded', 'true');
  await expect(options.getByRole('link').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(options).toHaveCount(0);
  await expect(place).toBeFocused();
  await place.click();
  await expect(options).toHaveCount(1);
  const box = (await options.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const link of await options.getByRole('link').all()) expect((await link.boundingBox())!.height).toBeGreaterThan(43.5);
  // The last option must stay reachable above the fixed registration bar.
  if (isMobile) expect(box.y + box.height).toBeLessThanOrEqual((await page.locator('.registration-bar').boundingBox())!.y + 1);
  await options.getByRole('link').last().click({ trial: true });
  if (!isMobile) {
    // A click keeps the menu open after the pointer leaves, and a second one closes it.
    await title.hover();
    await page.waitForTimeout(300);
    await expect(place).toHaveAttribute('aria-expanded', 'true');
  }
  await place.click();
  await expect(options).toHaveCount(0);

  // A venue shows its links on hover and opens the same profile as everyone else.
  const hall = page.getByRole('button', { name: 'Community Hall' });
  if (!isMobile) {
    await hall.hover();
    await expect(options.getByRole('link')).toHaveText(['Facebook', 'Website']);
  }
  await hall.click();
  const venue = page.getByRole('dialog', { name: 'Community Hall' });
  await expect(venue.locator('.profile-badge')).toHaveCount(0);
  await expect(venue.locator('.profile-bio')).toHaveText('A bright room for up to 80 people, two blocks from the Metro.');
  await expect(venue.locator('header img')).toHaveCSS('scale', '1.4');
  await expect(venue.locator('.profile-links a')).toHaveText(['Facebook', 'Website']);
  await page.keyboard.press('Escape');
  await expect(hall).toBeFocused();
  await expect(page.locator('.event-venue')).toContainText('Community Hall');
  await expect(page.locator('.event-venue')).toContainText(', 12 Main St, Arlington, VA');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a name opens a profile with a description, past events and links', async ({ page, isMobile, browserName }) => {
  const asked: string[] = [];
  let reply: 'pass' | 'fail' | object = 'pass';
  await page.route('**/api/people/events?*', route => {
    asked.push(new URL(route.request().url()).searchParams.get('name')!);
    return reply === 'pass' ? route.continue() : reply === 'fail' ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: reply });
  });
  const modal = (name: string) => page.getByRole('dialog', { name, exact: true });
  const person = (name: string) => page.getByRole('button', { name, exact: true });
  const press = (name: string) => isMobile ? person(name).tap() : person(name).click();
  await page.goto('/events/coffee-meetup-383c18');
  await expect(person('Daybreak Coffee')).toHaveAttribute('aria-haspopup', 'dialog');

  // Real past events from the fixture, newest first.
  await press('Daybreak Coffee');
  const vendor = modal('Daybreak Coffee');
  await expect(vendor.locator('.profile-badge')).toHaveCount(0);
  await expect(vendor.locator('.monogram')).toHaveText('DC');
  await expect(vendor.locator('.profile-count')).toHaveText('2 event(s) together');
  await expect(vendor.getByRole('button')).toHaveText(['']);
  await expect(vendor.getByRole('heading')).toHaveText(['Daybreak Coffee', 'About', 'Recent Events', 'Social Media']);
  await expect(vendor.locator('.profile-events a')).toHaveText([/^Neighborhood Coffee Meetup\w{3} \d+, \d{4}$/, /^Founders Networking Night/]);
  await expect(vendor.locator('.profile-bio')).toHaveText('Coffee vendor in the DMV area serving espresso, pour-overs and cold brew at events.');
  // All of the text is white.
  for (const text of ['h2', 'h3', '.profile-count', '.profile-bio', '.profile-events span', 'time', '.profile-links a'])
    await expect(vendor.locator(text).first()).toHaveCSS('color', 'rgb(255, 255, 255)');
  // Events are separate boxes that look like fields, with as much space above the heading as below the last one.
  const boxes = vendor.locator('.profile-events a');
  await expect(boxes.first()).toHaveCSS('background-color', 'rgb(11, 12, 14)');
  await expect(boxes.first()).toHaveCSS('border-color', 'rgb(98, 107, 120)');
  const [first, second] = [(await boxes.first().boundingBox())!, (await boxes.nth(1).boundingBox())!];
  expect(second.y - first.y - first.height).toBeCloseTo(8, 0);
  const space = await vendor.locator('section', { hasText: 'Recent Events' }).evaluate(section => {
    const outer = section.getBoundingClientRect(), heading = section.querySelector('h3')!;
    const style = getComputedStyle(heading), pen = document.createElement('canvas').getContext('2d')!;
    pen.font = style.font;
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down, actualBoundingBoxAscent: letters } = pen.measureText('R');
    const line = heading.getBoundingClientRect();
    const top = line.top + (line.height - up - down) / 2 + up - letters;
    return { above: top - outer.top - 1, below: outer.bottom - section.querySelector('li:last-child')!.getBoundingClientRect().bottom };
  });
  expect(Math.abs(space.above - space.below)).toBeLessThan(1.5);
  const social = vendor.getByRole('link', { name: 'TikTok' });
  await expect(social).toHaveAttribute('href', 'https://www.tiktok.com/');
  await expect(social).toHaveAttribute('target', '_blank');
  await expect(social).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('.event-options.open')).toHaveCount(0);
  await expect(vendor.locator('h2')).toHaveCSS('font-size', page.viewportSize()!.width < 768 ? '22px' : '24px');
  await expect(vendor.locator('.profile-close')).toHaveCSS('border-radius', '10px');
  // A longer name gets smaller instead of wrapping.
  await page.locator('.profile-modal h2').evaluate(name => { name.textContent = 'Northern Virginia Makers'; name.parentElement!.style.width = '99%'; });
  await expect.poll(() => page.locator('.profile-modal h2').evaluate(name => Math.round(name.clientHeight / parseFloat(getComputedStyle(name).lineHeight)))).toBe(1);
  // One too long even for that takes two lines, and the header stays the same height.
  const header = page.locator('.profile-modal > header');
  const { height: headerHeight } = (await header.boundingBox())!;
  await page.locator('.profile-modal h2').evaluate(name => { name.textContent = 'Commonwealth Neighbors Association of Greater Northern Virginia'; name.parentElement!.style.width = '98%'; });
  await expect.poll(() => page.locator('.profile-modal h2').evaluate(name => Math.round(name.clientHeight / parseFloat(getComputedStyle(name).lineHeight)))).toBe(2);
  expect((await header.boundingBox())!.height).toBe(headerHeight);
  await page.locator('.profile-modal h2').evaluate(name => { name.textContent = 'Daybreak Coffee'; name.parentElement!.style.width = ''; });
  for (const control of await vendor.locator('a, button').all()) expect((await control.boundingBox())!.height).toBeGreaterThan(43.5);
  await vendor.getByRole('button', { name: 'Close profile' }).click();
  await expect(vendor).toHaveCount(0);
  await expect(person('Daybreak Coffee')).toBeFocused();

  // The backdrop closes it, but dragging out of the modal does not.
  await press('Daybreak Coffee');
  // The profile grows once its events load.
  await expect(vendor.locator('.profile-events')).toBeVisible();
  const box = (await vendor.boundingBox())!;
  if (!isMobile) {
    await page.mouse.move(box.x + 30, box.y + box.height - 8);
    await page.mouse.down();
    await page.mouse.move(4, 4);
    await page.mouse.up();
    await expect(vendor).toBeVisible();
  }
  await page.mouse.click(4, 4);
  await expect(vendor).toHaveCount(0);
  await expect(person('Daybreak Coffee')).toBeFocused();

  // Third Spæce hosts every event, so its profile leaves out the count. It lists three events at most.
  await person('Third Spæce').focus();
  await page.keyboard.press('Enter');
  await expect(modal('Third Spæce').locator('.profile-events li')).toHaveCount(3);
  await expect(modal('Third Spæce').locator('.profile-role')).toHaveText('The one and only');
  await page.keyboard.press('Escape');
  await expect(modal('Third Spæce')).toHaveCount(0);
  await expect(person('Third Spæce')).toBeFocused();

  // Speakers show their portrait and biography, and the portrait on the page opens them too.
  const portrait = page.locator('.event-speakers li').first().locator('.portrait');
  if (!isMobile) {
    // The hover menu is wider than this name, and must not cover the portrait.
    await portrait.hover({ force: true });
    const menu = page.locator('.event-options.open');
    await expect(menu).toHaveCSS('opacity', '1');
    const photo = (await portrait.boundingBox())!;
    expect((await menu.boundingBox())!.x).toBeGreaterThan(photo.x + photo.width);
  }
  await portrait.click({ force: true });
  const speaker = modal('Maya Ellis');
  await expect(speaker.locator('.profile-badge')).toHaveCount(0);
  await expect(speaker.locator('header img')).toHaveAttribute('src', '/images/coffee-meetup-560.webp');
  await expect(speaker.locator('.profile-bio')).toContainText('Neighborhood organizer');
  await expect(speaker.locator('.profile-count')).toHaveText('3 event(s) together');
  // The count comes right after the name, then About, the events and the links.
  const order = await Promise.all(['h2', '.profile-role', '.profile-bio', '.profile-events', '.profile-links']
    .map(async part => (await speaker.locator(part).boundingBox())!.y));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await expect(speaker.getByRole('button', { name: 'Show More' })).toHaveCount(0);
  // An event in the list is an ordinary link.
  await speaker.locator('.profile-events a').first().click();
  await expect(page).toHaveURL(/\/events\/neighborhood-coffee-meetup-/);

  await page.goto('/events/socials-ddeeff');
  await press('Cleared Host');
  // Nobody needs to read that they have no events yet.
  await expect(modal('Cleared Host').getByRole('status')).toHaveText('Past events loaded');
  await expect(modal('Cleared Host').locator('.profile-role')).toHaveCount(0);
  await expect(modal('Cleared Host').getByRole('heading')).toHaveText(['Cleared Host']);
  await expect(modal('Cleared Host').getByRole('link')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(modal('Cleared Host')).toHaveCount(0);

  reply = 'fail';
  await press('Many Host');
  const many = modal('Many Host');
  await expect(many.getByRole('status')).toHaveText('We couldn’t load past events right now.');
  // Without a count, only the name shows.
  await expect(many.locator('.profile-role')).toHaveCount(0);
  await expect(many.getByRole('heading')).toHaveText(['Many Host', 'About', 'Social Media']);
  // A long description stops after four lines until the rest is asked for.
  const bio = many.locator('.profile-bio');
  const height = async () => (await bio.boundingBox())!.height;
  const short = await height();
  await many.getByRole('button', { name: 'Show More' }).click();
  await expect(many.getByRole('button', { name: 'Show Less' })).toHaveAttribute('aria-expanded', 'true');
  expect(await height()).toBeGreaterThan(short * 2);
  await many.getByRole('button', { name: 'Show Less' }).click();
  await expect.poll(height).toBe(short);
  await expect(many.locator('.profile-links a')).toHaveText(['Instagram instagram.com/first', 'Instagram instagram.com/second', 'X']);
  await page.keyboard.press('Escape');

  reply = { count: 1, events: [{ id: 'long', title: 'Word'.repeat(40), start: '2026-05-16T14:00:00Z', end: '2026-05-16T16:00:00Z',
    timeZone: 'America/New_York', allDay: false }] };
  if (isMobile) await page.setViewportSize({ width: 360, height: 640 });
  await press('Quiet Speaker');
  const quiet = modal('Quiet Speaker');
  await expect(quiet.locator('.profile-count')).toHaveText('1 event(s) together');
  await expect(quiet.locator('.profile-events a')).toHaveAttribute('href', '/events/long');
  await expect(quiet.locator('time')).toHaveText('May 16, 2026');
  expect(await quiet.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  const panel = (await quiet.boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.width).toBeLessThanOrEqual(500);
  expect(panel.x + panel.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(asked).toEqual(['Daybreak Coffee', 'Daybreak Coffee', 'Third Spæce', 'Maya Ellis', 'Cleared Host', 'Many Host', 'Quiet Speaker']);
  await page.keyboard.press('Escape');
  await expect(person('Quiet Speaker')).toBeFocused();

  // Links hidden in the hover menu are skipped by the keyboard.
  await person('Old Host').focus();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(person('Cleared Host')).toBeFocused();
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
    ['YouTube', '@thirdspaece', 'https://www.youtube.com/@thirdspaece'],
    ['X', '@thirdspaece', 'https://x.com/thirdspaece'],
    ['Facebook', 'Third Spæce', 'https://www.facebook.com/people/Third-Spæce/61597466467659/'],
    ['LinkedIn', 'Third Spæce', 'https://www.linkedin.com/company/third-spaece/'],
  ]) {
    const link = socials.getByRole('link', {name: `${name} ${handle}`, exact: true});
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await link.focus();
    await expect(link.locator('svg')).toHaveCSS('fill', 'rgb(38, 159, 255)');
  }
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    const instagram = socials.getByRole('link', {name: 'Instagram'});
    await instagram.hover();
    await expect(instagram).toHaveCSS('color', 'rgb(38, 159, 255)');
  }
  // One row per name: only the icons are links, and the name beside them is plain text.
  const rows = socials.locator('> div');
  await expect(rows).toHaveText(['@thirdspaece', 'Third Spæce']);
  await expect(socials.locator('a span')).toHaveCount(0);
  for (const [index, count] of [4, 2].entries()) {
    const row = rows.nth(index);
    await expect(row.getByRole('link')).toHaveCount(count);
    const label = (await row.locator('span').boundingBox())!;
    for (const link of await row.getByRole('link').all()) {
      const box = (await link.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(Math.abs(box.y + box.height / 2 - label.y - label.height / 2)).toBeLessThan(1);
      expect(box.x + box.width).toBeLessThanOrEqual(label.x);
    }
  }
  const [upper, lower] = await Promise.all([0, 1].map(async index => (await rows.nth(index).locator('svg').first().boundingBox())!));
  expect(Math.abs(lower.y - upper.y - 34)).toBeLessThan(1);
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
    id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', slug:'test-gathering-d1a706', title:'Test gathering', location:'Bethesda', start:'2030-07-04T16:00:00Z', timeZone:'America/New_York', allDay:false, url:'https://luma.com/test',
  }], pastEvents: [{
    id:'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', slug:'past-coffee-meetup-5db117', title:'Past coffee meetup', location:'Washington, DC', start:'2020-04-05T16:00:00Z',
    timeZone:'America/New_York', allDay:false, url:'https://luma.com/past-event',
  }]}}), {times:1});
  await page.goto('/events');
  const row = page.getByRole('link', {name:'View Details for Test gathering'});
  await expect(row).toHaveClass('event-card');
  await expect(row).toHaveAttribute('href','/events/test-gathering-d1a706');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await row.hover();
    await expect(row).toHaveCSS('background-color', 'rgb(36, 36, 36)');
    await expect(row.locator('.link-label')).toHaveCSS('background-size', '100% 2px');
    await expect(row.locator('.row-action svg')).toHaveCSS('translate', '4px');
  }
  await expect(page.locator('.calendar:not(.past-calendar) .event-card')).toContainText('@ 12:00');
  const past = page.getByRole('region', {name:'Past Events'});
  await expect(past.getByRole('link', {name:'View Details for Past coffee meetup'})).toHaveAttribute('href', '/events/past-coffee-meetup-5db117');
  const pastRow = past.locator('.event-card');
  const pastAction = past.locator('.row-action');
  await expect(pastAction).toHaveText('View');
  await expect(pastAction).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(pastAction.locator('.link-label')).toHaveCSS('background-size', '0% 2px');
  await pastRow.focus();
  await expect(pastAction.locator('.link-label')).toHaveCSS('background-size', '100% 2px');
  await expect(pastAction.locator('svg')).toHaveCSS('color', 'rgb(38, 159, 255)');
  await expect(pastAction).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.calendar .calendar-thumb')).toHaveCount(2);
  await page.route('**/api/events?include=past', r=>r.fulfill({json:{events:[]}}), {times:1});
  await page.goto('/events');
  await expect(page.getByText('There are no upcoming events.')).toBeVisible();
  await expect(page.locator('.empty-calendar')).toHaveCSS('background-color', 'rgb(29, 32, 37)');
  await expect(past).toHaveCount(0);
  await page.getByRole('link', {name:'Get Event Updates'}).click();
  await expect(page.locator('#newsletter')).toBeInViewport();
  await page.route('**/api/events?include=past', r=>r.fulfill({status:503}));
  await page.reload();
  await expect(page.getByText('We Couldn’t Load the Calendar')).toBeVisible();
  await expect(page.locator('.empty-calendar')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.empty-calendar')).toHaveCSS('border-top', '1px solid rgb(85, 93, 105)');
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
    for (const path of ['/', '/events', '/about', '/contact', '/confirm', '/privacy', '/terms', '/qr-code', '/check-in', '/unknown-page']) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(path === '/unknown-page' ? 404 : 200);
      expect(response?.headers()['x-robots-tag']).toContain('noindex');
      await expect(page.locator('h1')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator('.eyebrow')).toHaveCount(path === '/' || path === '/unknown-page' ? 1 : 0);
      if (path === '/about') {
        await expect(page.locator('h1')).toHaveText('A Shared Space in an Individual World');
        await expect(page.locator('.mission-story')).toContainText('rooted in Islam');
        await expect(page.locator('.mission-story strong')).toHaveCount(0);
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
        expect(button.x + button.width / 2).toBeCloseTo(width / 2, 0);
        if (width < 900) {
          await expect(page.locator('.photo-strip:visible')).toHaveCount(0);
          const mission = (await page.locator('.mission').boundingBox())!;
          expect(story.x).toBeCloseTo(mission.x, 0);
          expect(story.width).toBeCloseTo(mission.width, 0);
        } else {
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
        }
        await expect(page.getByRole('heading', { name: 'What We Do' })).toHaveCount(0);
      }
      if (path === '/contact') {
        await expect(page.locator('#contact-form')).toHaveCSS('border', '1px solid rgb(85, 93, 105)');
        await expect(page.locator('#contact-form')).toHaveCSS('border-radius', '16px');
        await expect(page.locator('#contact-form')).toHaveCSS('background-color', 'rgb(29, 32, 37)');
        for (const field of await page.locator('#contact-form :is(input:not(.trap), select, textarea)').all()) {
          await expect(field).toHaveCSS('background-color', 'rgb(11, 12, 14)');
          await expect(field).toHaveCSS('border-color', 'rgb(98, 107, 120)');
          await expect(field).toHaveCSS('border-radius', '10px');
        }
        const [name, email] = await Promise.all(['name', 'email'].map(async field => (await page.locator('#contact-form input[name=' + field + ']').boundingBox())!));
        expect(name.height).toBe(44);
        if (width > 540) expect(email.y).toBeCloseTo(name.y, 0);
        else expect(email.y).toBeGreaterThan(name.y + name.height);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path + ' ' + width).toBeLessThanOrEqual(1);
      const mobile = width < 768;
      await expect(page.locator('.header-row')).toHaveCSS('height', mobile ? '60px' : '64px');
      // The live site has no label, so the logo is measured without it.
      await expect(page.locator('.topbar .dev-label')).toHaveText('dev');
      await page.locator('.topbar .dev-label').evaluate(label => label.remove());
      const logo = (await page.locator('.wide-logo').boundingBox())!;
      expect(logo.width).toBeCloseTo(mobile ? Math.min(152, width * .46) : 184, 0);
      await expect(page.locator('.join-link')).toHaveCSS('font-size', '15px');
      await expect(page.locator('.join-link')).toHaveCSS('height', '44px');
      await expect(page.locator('.topbar nav')).toHaveCSS('font-size', '16px');
      await expect(page.locator('a[href$="#join"], #join')).toHaveCount(0);
      const footerLogo = page.locator('footer img');
      await footerLogo.scrollIntoViewIfNeeded();
      await expect.poll(() => footerLogo.evaluate((img: HTMLImageElement) => new URL(img.currentSrc, location.href).pathname))
        .toBe(width <= 940 ? '/brand/wide.svg' : '/brand/primary.svg');
      await expect(page.locator('footer .subscribe')).toHaveCount(0);
      // Guests at the door only see the check-in page's own fields.
      const newsletter = path === '/check-in' ? 0 : 1;
      await expect(page.locator('#newsletter .subscribe')).toHaveCount(newsletter);
      await expect(page.locator('input[type=email]')).toHaveCount(['/contact', '/confirm'].includes(path) ? 2 : newsletter);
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
        const firstPoster = page.locator('.cards .event-card').first();
        await expect(firstPoster).toBeVisible();
        const logoBox = (await firstPoster.locator('.poster-brand img').boundingBox())!;
        const dateBox = (await firstPoster.locator('.date-badge').boundingBox())!;
        const nextBox = (await firstPoster.locator('.next-event-label').boundingBox())!;
        expect(logoBox.width).toBeGreaterThan(0);
        expect(dateBox.x + dateBox.width).toBeLessThan(logoBox.x);
        expect(logoBox.x + logoBox.width).toBeLessThan(nextBox.x);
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
  expect(await discoveryBanner.evaluate(element => element.nextElementSibling?.querySelector('h2')?.textContent)).toBe('At the Heart of Our Purpose');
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
    await expect(element).toHaveCSS('background-color', 'rgb(38, 159, 255)');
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
  // Blue buttons and arrows glow faintly at rest, and blue text never does.
  await expect(mainAction).toHaveCSS('box-shadow', restGlow);
  await expect(page.locator('.cards .event-card .button').first()).toHaveCSS('box-shadow', restGlow);
  for (const words of ['.hero-audiences', '#values .text-space-blue', '#welcome .text-space-blue', '#newsletter-title .text-space-blue']) {
    await expect(page.locator(words)).toHaveCSS('text-shadow', 'none');
  }
  await expect(page.locator('.calendar-link svg')).toHaveCSS('filter', /drop-shadow/);
  await mainAction.focus();
  await expect(mainAction).toHaveCSS('outline-width', '2px');
  await expect(mainAction).toHaveCSS('box-shadow', strongGlow);
  await expect(mainAction).toHaveCSS('height', '44px');
  await page.emulateMedia({reducedMotion: 'no-preference'});
  const controls = [banner, invitation, page.locator('.join-link')];
  const menuToggle = page.getByRole('button', {name: 'Open menu'});
  if (await menuToggle.isVisible()) controls.push(menuToggle);
  for (const control of [mainAction, ...controls]) {
    await expect(control).toHaveCSS('transition-duration', '0.1s');
    await expect(control).toHaveCSS('transition-timing-function', 'ease-out');
    // The banners glow more at rest. The menu button is not blue and never glows.
    const banners = await control.evaluate(el => el.classList.contains('ribbon-link'));
    const blue = !await control.evaluate(el => el.classList.contains('menu-toggle'));
    await control.blur();
    await expect(control).toHaveCSS('box-shadow', banners ? glow : blue ? restGlow : 'none');
    await control.focus();
    await expect(control).toHaveCSS('box-shadow', blue ? strongGlow : 'none');
  }
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await mainAction.hover();
    await expect(mainAction).toHaveCSS('background-color', 'rgb(56, 168, 255)');
    await expect(mainAction).toHaveCSS('box-shadow', strongGlow);
    await expect(mainAction).toHaveCSS('color', 'rgb(255, 255, 255)');
    await banner.hover();
    await expect(banner).toHaveCSS('background-color', 'rgb(56, 168, 255)');
    await expect(banner).toHaveCSS('box-shadow', strongGlow);
    await invitation.hover();
    await expect(invitation).toHaveCSS('background-color', 'rgb(56, 168, 255)');
    await expect(invitation).toHaveCSS('box-shadow', strongGlow);
  }

  await page.goto('/contact');
  const send = page.locator('#contact-form button[type=submit]');
  await expect(send).toHaveCSS('height', '44px');
  expect(await send.evaluate(el => Math.abs(el.getBoundingClientRect().right -
    document.querySelector('#contact-form textarea')!.getBoundingClientRect().right))).toBeLessThan(1);
  await page.route('**/api/inquiries', async route => {
    await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(page.getByRole('button', { name: 'Sending…' })).toHaveCSS('background-color', 'rgb(38, 159, 255)');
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
    'Upcoming Events', 'At the Heart of Our Purpose', 'Good Company, Great Conversations', 'Frequently Asked Questions',
    'Stay Updated on New Events',
  ]);
  await expect(intros.locator('h2 + .lead')).toHaveCount(5);
  await expect(intros.locator('h2 span')).toHaveText(['Events', 'Our Purpose', 'Great Conversations', 'Questions', 'New Events']);
  for (const intro of await intros.all()) {
    await expect(intro).toHaveCSS('text-align', 'center');
    await expect(intro.locator('h2 span')).toHaveCSS('color', 'rgb(38, 159, 255)');
  }
  for (const name of ['Full Calendar', 'Our Story']) {
    const link = page.getByRole('link', { name });
    await expect(link).toHaveCSS('font-size', '18px');
    await expect(link.locator('svg')).toHaveCSS('width', '22px');
  }
  await expect(page.locator('.ribbon + section + section + .ribbon')).toHaveCount(1);
  await expect(page.locator('.hero .lead')).toContainText('Rooted in Islamic values. Open to everyone.');
  await expect(page.locator('#events')).not.toContainText('Coming solo? You’re always welcome.');
  await expect(page.getByText(/Rooted in Islamic values/)).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Our Story' })).toHaveAttribute('href', '/about');
  for (const word of ['Value', 'Welcome']) {
    const highlight = page.locator('h3').getByText(word, { exact: true });
    await expect(highlight).toHaveCSS('color', 'rgb(38, 159, 255)');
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
    await expect(link).toHaveCSS('color', 'rgb(38, 159, 255)');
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
    await expect(field).toHaveCSS('box-shadow', /0px 0px 0px 1px/);
    const after = await field.boundingBox();
    expect(after?.width).toBe(before?.width);
    expect(after?.height).toBe(before?.height);
  }
  // One blue ring, the same as in the admin portal.
  await expect(reason).toHaveCSS('border-top-color', 'rgb(38, 159, 255)');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    // Hovering never covers the red ring of a field that needs attention.
    await name.hover();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveCSS('border-top-color', 'rgb(255, 77, 79)');
    const newsletter = page.locator('#newsletter input[type=email]');
    await newsletter.hover();
    await expect(newsletter).toHaveCSS('border-top-color', 'rgb(38, 159, 255)');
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

  const shell = await request.get('/events/coffee-meetup-383c18');
  expect(shell.ok()).toBeTruthy();
  const html = await shell.text();
  const detailPath = '/events/' + event.id;
  let open: { width: number; height: number } | undefined;
  for (const [past, registrationClosed, url] of [
    [false, undefined, event.url], [true, false, event.url], [false, true, event.url], [false, false, ''],
  ] as const) {
    const data = JSON.stringify({ status: 'ready', event: { ...event, url, registrationClosed }, past }).replaceAll('<', '\\u003c');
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
    // Third Spæce hosts every event, so it is listed even when nobody else is.
    await expect(page.getByText('Hosted By', {exact: true})).toHaveCount(1);
    for (const name of ['Agenda', 'Event Recap', 'Event Partners', 'Sample Event']) {
      await expect(page.getByText(name, {exact: true})).toHaveCount(0);
    }
    await expect(page.getByText('Add to Calendar')).toHaveCount(past ? 0 : 1);
    if (past || registrationClosed) {
      await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toHaveCount(0);
      const register = page.getByRole('button', {name:'Register on Luma'});
      await expect(register).toBeDisabled();
      await expect(register).toHaveCSS('cursor', 'not-allowed');
      await register.hover({ force: true });
      // The open button under a dark veil, at the same size.
      await expect(register).toHaveCSS('background-color', 'rgb(38, 159, 255)');
      await expect(register).toHaveCSS('opacity', '0.45');
      await expect(register).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(register.locator('svg')).toHaveAttribute('data-icon', 'arrow-up-right-from-square');
      const { width, height } = (await register.boundingBox())!;
      expect(width).toBeCloseTo(open!.width, 0);
      expect(height).toBeCloseTo(open!.height, 0);
      await expect(register).toHaveAttribute('title', 'Registration has ended');
      await expect(register).toHaveAccessibleDescription('Registration has ended');
      await expect(register).not.toHaveAttribute('href');
      const share = page.getByRole('button', {name:'Share Event'});
      await expect(share).toBeEnabled();
      expect((await share.boundingBox())!.x).toBeLessThan((await register.boundingBox())!.x);
    } else if (!url) {
      await expect(page.locator('.luma-action')).toHaveCount(0);
      const share = (await page.getByRole('button', {name:'Share Event'}).boundingBox())!;
      const actions = (await page.locator('.event-actions').boundingBox())!;
      expect(share.x + share.width).toBeCloseTo(actions.x + actions.width, 0);
    } else {
      const register = page.getByRole('link', {name:'Register on Luma'});
      await expect(register).toHaveAttribute('href', event.url);
      await expect(register).toHaveCSS('background-color', 'rgb(38, 159, 255)');
      await expect(register).toHaveCSS('background-image', 'none');
      open = (await register.boundingBox())!;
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
  await page.getByRole('button', { name: 'Show More (2)' }).click();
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
    expect(href).toMatch(/^\/events\/[a-z0-9-]+-[a-f0-9]{6}$/);
    const response = await page.goto(href);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', {level: 1, name: title})).toBeVisible();
    await expect(page.locator('.event-detail .eyebrow')).toHaveCount(0);
    await expect(page.getByText('Event Partners')).toHaveCount(0);
    await expect(page.locator('.event-agenda time')).toHaveCount(3);
    await expect(page.locator('.event-organizations button.social-target')).toHaveCount(4);
    await expect(page.locator('.event-speakers li')).toHaveCount(2);
    await page.locator('.event-speakers img').evaluateAll(images => Promise.all(images.map(img => (img as HTMLImageElement).decode())));
    await expect(page.locator('.event-detail-facts h2')).toHaveText('Event Details');
    // Every panel shares the raised surface used by profiles, menus and the contact form.
    expect(await page.locator('.event-detail-panel').evaluateAll(panels => [...new Set(panels.map(panel => {
      const { backgroundColor, borderTopColor } = getComputedStyle(panel);
      return backgroundColor + ' ' + borderTopColor;
    }))])).toEqual(['rgb(29, 32, 37) rgb(85, 93, 105)']);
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
    if (past || title === 'Fireside chat') {
      await expect(page.locator('.event-facts-header').getByText('Registration has ended')).toHaveCount(0);
      await expect(page.getByRole('button', {name:'Register on Luma'})).toBeDisabled();
      await expect(page.getByRole('button', {name:'Share Event'})).toBeEnabled();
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
    if (i === 6) await page.getByRole('button', { name: 'Show More (2)' }).click();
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
  const firstPast = vite + '/events/neighborhood-coffee-meetup-a47023';
  await page.goto(vite + '/events/sample-past-1?location=MD#details');
  await expect(page).toHaveURL(firstPast + '?location=MD#details');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {
    value: async ({url}: ShareData) => { document.title = url!; },
  }));
  await page.getByRole('button', {name:'Share Event'}).click();
  await expect(page).toHaveTitle(firstPast);
  await expect(page.getByRole('heading', { name: 'Neighborhood Coffee Meetup' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Neighborhood Coffee Meetup' })).toBeVisible();
  await page.goto(vite + '/events/00000000000000000000000000000000');
  await expect(page.getByRole('heading', { name: 'Event Not Found' })).toBeVisible();
  await page.route('**/api/events/neighborhood-coffee-meetup-a47023', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto(firstPast);
  await expect(page.getByRole('heading', { name: 'Event Unavailable' })).toBeVisible();
  const state = page.locator('.event-detail-state');
  await expect(state.locator('h1')).toHaveCSS('text-align', 'center');
  await expect(state.locator('.lead')).toHaveCSS('text-align', 'center');
  const rect = (await state.boundingBox())!;
  expect(rect.x + rect.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);
  expect(await state.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('radial-gradient');
});

test('an event page shows its own layout as a skeleton, with equal gaps, until it loads', async ({ page, browser, baseURL }) => {
  const path = '/events/neighborhood-coffee-meetup-a47023';
  const phone = page.viewportSize()!.width < 768;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/*.js', async route => { await pending; await route.continue(); });
  await page.goto(path, { waitUntil: 'commit' });
  const skeleton = page.locator('.event-skeleton');
  await expect(skeleton).toBeVisible();
  await expect(skeleton).toHaveAttribute('aria-hidden', 'true');
  await expect(skeleton.locator('a, button')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Loading event…' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Back to Events' })).toBeVisible();
  const bar = skeleton.locator('span').first();
  await expect(bar).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(bar).toHaveCSS('animation-name', 'calendar-shimmer');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // Everything stacked is one gap apart, and so are the two columns.
  const gaps = () => page.locator('.event-detail').evaluate((detail, stacked) => {
    const [body, media] = ['.event-detail-body', '.event-detail-media'].map(name => [...detail.querySelector(name)!.children].map(el => el.getBoundingClientRect()));
    const between = (boxes: DOMRect[]) => boxes.sort((a, b) => a.top - b.top).slice(1).map((box, i) => Math.round(box.top - boxes[i].bottom));
    return stacked ? between([...body, ...media]) : [...between(body), ...between(media), Math.round(body[0].left - media[0].right)];
  }, phone);
  const even = async () => { const all = await gaps(); expect(all.length).toBeGreaterThan(3); expect([...new Set(all)]).toEqual([phone ? 18 : 24]); };
  await even();
  const facts = page.locator('.event-detail-facts');
  const poster = page.locator('.event-poster-frame');
  const before = { facts: (await facts.boundingBox())!, poster: (await poster.boundingBox())! };
  release();
  await expect(page.getByRole('heading', { level: 1, name: 'Neighborhood Coffee Meetup' })).toBeVisible();
  await expect(skeleton).toHaveCount(0);
  await expect(page.locator('.calendar-skeleton')).toHaveCount(0);
  await even();
  const after = { facts: (await facts.boundingBox())!, poster: (await poster.boundingBox())! };
  for (const part of ['facts', 'poster'] as const) {
    expect(before[part].x).toBeCloseTo(after[part].x, 0);
    expect(before[part].width).toBeCloseTo(after[part].width, 0);
  }
  expect(before.poster.height).toBeCloseTo(after.poster.height, 0);
  if (!phone) expect(before.poster.y).toBeCloseTo(after.poster.y, 0);

  await page.goto('/events/00000000000000000000000000000000');
  await expect(page.getByRole('heading', { level: 1, name: 'Event Not Found' })).toBeVisible();
  await expect(page.locator('.calendar-skeleton')).toHaveCount(0);

  const plain = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const reader = await plain.newPage();
  await reader.goto(path);
  await expect(reader.getByText('Enable JavaScript to see the event details')).toBeVisible();
  await expect(reader.locator('.event-skeleton')).toBeHidden();
  await plain.close();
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
  await expect(page.locator('.events-intro span')).toHaveCSS('color', 'rgb(38, 159, 255)');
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
  await expect(badge).toHaveCSS('background-color', 'rgb(29, 32, 37)');
  await expect(badge).toHaveCSS('border-top', '1px solid rgb(85, 93, 105)');
  await expect(badge).toHaveCSS('transition-duration', '0s');
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await badge.hover();
    await expect(badge).toHaveCSS('transition-duration', /0\.2s/);
    await expect(badge).toHaveCSS('border-top', '1px solid rgb(38, 159, 255)');
    await expect(badge).toHaveCSS('background-color', 'rgb(29, 32, 37)');
  }
  const titles = page.locator('.calendar h3');
  await filter('Pennsylvania');
  await expect(titles).toHaveText([locations[0]]);
  await filter('Virginia');
  await expect(titles).toHaveText(locations.slice(0, 2));
  await expect(selected).toHaveCount(2);
  for (const button of await selected.all()) {
    await expect(button).toHaveCSS('background-color', 'rgb(38, 159, 255)');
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
  await expect(page.locator('h1 span')).toHaveCSS('color', 'rgb(38, 159, 255)');
  await expect(page.locator('.inquiry-page .lead')).toHaveText('Ask about an event, suggest a meetup, or work with us on a gathering');
});

test('homepage calendar failure keeps the page background and retries', async ({ page }) => {
  await page.route('**/api/events', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/');
  const panel = page.locator('.empty-calendar');
  await expect(panel).toContainText('We Couldn’t Load the Calendar');
  await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(panel).toHaveCSS('border-top', '1px solid rgb(85, 93, 105)');
  await panel.getByRole('button', { name: 'Try Again' }).click();
  await expect(page.locator('.cards .event-card').first()).toBeVisible();
});

test('social links leave the original page open', async ({ page, context }) => {
  await page.goto('/about');
  const original = page.url();
  await context.route(/^https:/, route => route.fulfill({ contentType: 'text/html', body: 'Social profile' }));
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
  await expect(page).toHaveURL('/events/coffee-meetup-383c18?location=MD');
  const share = page.getByRole('button', { name: 'Share Event' });
  await share.click();
  await expect(page).toHaveTitle(new URL(page.url()).origin + '/events/coffee-meetup-383c18');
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
  await page.goto('/events/neighborhood-coffee-meetup-a47023?location=PA');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await page.getByRole('button', { name: 'Share Event' }).click();
  await expect(page).toHaveTitle(new URL(page.url()).origin + '/events/neighborhood-coffee-meetup-a47023');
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
  await expect(links).toHaveCount(6);
  await expect(toggle).toHaveText('Show More (1)');
  await toggle.click();
  await expect(links).toHaveCount(7);
  await expect(toggle).toHaveText('Show Less');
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
    id: i === 8 ? 'sample-past-1' : String(i), slug: i === 8 ? 'neighborhood-coffee-meetup-a47023' : undefined, title: 'Event ' + i, location: 'Bethesda, MD',
    start: '2025-01-01T10:00:00Z', timeZone: 'America/New_York',
  }));
  await page.route('**/api/events?include=past', route => route.fulfill({json: {events: [], pastEvents}}));
  await page.goto('/events?location=MD');
  await page.getByRole('button', {name: 'Show More (12)'}).click();
  await page.getByRole('button', {name: 'Show More (9)'}).click();
  const row = page.locator('a[href="/events/neighborhood-coffee-meetup-a47023?location=MD"]');
  for (const browserBack of [false, true]) {
    await row.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const top = await row.evaluate(el => el.getBoundingClientRect().top);
    await row.click();
    await expect(page).toHaveURL(/neighborhood-coffee-meetup-a47023/);
    // Back keeps the filter once the page's script has loaded.
    await expect(page.locator('.event-detail-facts')).toBeVisible();
    pastEvents.unshift({...pastEvents[0], id: 'new-' + browserBack});
    if (browserBack) await page.goBack();
    else await page.getByRole('link', {name:'Back to Events'}).click();
    await expect(page).toHaveURL('/events?location=MD');
    // A newer event moves the clicked one to the tenth place the first time, so three more rows open.
    await expect(page.locator('.past-calendar a')).toHaveCount(12);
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
  await expect(page).toHaveURL(/events\/coffee-meetup-383c18$/);
  await expect(page.getByRole('heading', {name: 'What to Expect'})).toHaveCount(0);
  await page.goto('/');
  await card.press('Enter');
  await expect(page).toHaveURL(/events\/coffee-meetup-383c18$/);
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

test('permanent event redirects preserve filters and posters export at print size',async ({page,request,isMobile})=>{
  for (const key of ['legacy-link', 'meetup-2030-01-01']) {
    const res = await request.get('/events/' + key + '?location=VA', {maxRedirects:0});
    expect(res.status()).toBe(308);
    expect(res.headers().location).toBe('/events/meetup-fa3902?location=VA');
  }
  await page.goto('/events/legacy-link?location=VA');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href',new URL(page.url()).origin + '/events/meetup-fa3902');
  if (isMobile) {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', {value: () => true});
      Object.defineProperty(navigator, 'share', {value: async (data:ShareData) => {
        document.title = data.files![0].type;
      }});
    });
    await page.goto('/events/coffee-meetup-383c18');
    await page.getByRole('button',{name:'Download Poster'}).click();
    await expect(page).toHaveTitle('image/png');
    return;
  }
  await page.goto('/events/coffee-meetup-383c18');
  const file=page.waitForEvent('download',{timeout:12000});
  await page.getByRole('button',{name:'Download Poster'}).click();
  const image=await file;
  const {readFile}=await import('node:fs/promises');
  const png=await readFile(await image.path());
  expect(png.readUInt32BE(16)).toBe(1080);
  expect(png.readUInt32BE(20)).toBe(1350);
  expect(png.length).toBeGreaterThan(15000);
  const colors = await page.evaluate(async encoded => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + encoded;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 108;
    canvas.height = 135;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image,0,0,108,135);
    // A full-size poster has artwork and details in the lower right quadrant.
    return new Set(ctx.getImageData(54,68,54,67).data).size;
  },png.toString('base64'));
  expect(colors).toBeGreaterThan(50);
});

test('homepage skeleton, featured slots, invitation and confirmation',async({page})=>{
  let finish!:()=>void;
  const wait=new Promise<void>(resolve=>finish=resolve);
  const {events}=await (await page.request.get('/api/events')).json();
  events[3].featured={position:1};
  await page.route('**/api/events',async route=>{await wait; await route.fulfill({json:{events}});});
  await page.goto('/');
  await expect(page.locator('.poster-skeleton > div')).toHaveCount(3);
  finish();
  await expect(page.locator('.cards h3').first()).toHaveText(events[3].title);
  await page.addInitScript(()=>Object.defineProperty(navigator,'share',{value:async(data:ShareData)=>{document.title=data.text!;}}));
  await page.locator('.cards a').first().click();
  await page.getByRole('button',{name:'Share Event'}).click();
  await expect(page).toHaveTitle(/Fireside chat.*Third Spæce.*Silver Spring/s);
  await page.route('**/api/subscribe/confirm',route=>route.fulfill({json:{accepted:true}}));
  await page.goto('/confirm#'+'A'.repeat(100));
  await page.getByRole('button',{name:'Confirm Subscription'}).click();
  await expect(page.getByRole('heading',{name:'Email Confirmed'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Explore Events'})).toBeVisible();
});

test('past photos use their captions and homepage selections keep the mosaic full',async({page})=>{
  const photo = {src:'/api/media/00000000-1111-2222-3333-444444444444.webp',
    alt:'Coffee at the table',caption:'Our first gathering'};
  await page.route('**/api/home-photos', route=>route.fulfill({json:[photo]}));
  await page.route('**/api/media/*', route=>route.fulfill({path:'public/images/coffee-meetup-560.webp'}));
  for(const path of ['/events/recap-gallery-c7db21','/']){
    await page.goto(path);
    const buttons=page.locator('.photo-mosaic button');
    await expect(buttons).toHaveCount(path==='/'?10:1);
    await expect(buttons.first()).toHaveAccessibleName(photo.alt);
    await buttons.first().click();
    const viewer=page.getByRole('dialog');
    await expect(viewer).toContainText(photo.caption);
    await viewer.getByRole('button',{name:'Close photos'}).click();
    await expect(buttons.first()).toBeFocused();
  }
});

test('partnership receipt identifies the proposal and organization',async({page})=>{
  await page.route('**/api/inquiries', route=>route.fulfill({json:{accepted:true}}));
  await page.goto('/contact?topic=partnership');
  const form=page.locator('#contact-form');
  await form.getByLabel('Your Name').fill('Rae Smith');
  await form.getByLabel('Email Address').fill('visitor@example.com');
  await form.getByLabel('Organization').fill('Coffee club');
  await form.getByRole('textbox',{name:'Message'}).fill('Let’s host a meetup.');
  await form.getByRole('button',{name:'Send Message'}).click();
  await expect(form.getByRole('status')).toContainText('Thanks, Rae! We received your partnership proposal from Coffee club.');
});
