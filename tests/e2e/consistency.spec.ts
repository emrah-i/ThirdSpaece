import { expect, test, type Locator, type Page } from '@playwright/test';
import { button, choose, dialog, portal, row, visit } from './helpers';

const danger = 'rgb(255, 77, 79)';
const blue = 'rgb(38, 159, 255)';
const gray = 'rgb(71, 79, 91)';

const looks = (target: Locator, ...names: string[]) => target.evaluate((el, names) => {
  const style = getComputedStyle(el);
  return Object.fromEntries(names.map(name => [name, style.getPropertyValue(name)]));
}, names);

/** What every modal in the portal shares. Width is left out, because some hold more than others. */
async function modalLook(page: Page, title: string) {
  const box = dialog(page, title);
  await expect(box, title).toBeVisible();
  const heading = box.getByRole('heading', { name: title, exact: true });
  const close = box.getByRole('button', { name: 'Close', exact: true });
  await expect(close, title).toBeVisible();
  // A focused or hovered button is lighter on purpose, so measure the resting color.
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Playwright’s Firefox crashes when a list is read through a lookup by role and name.
  const actions = await page.locator('dialog[open] .admin-dialog-actions').locator('button, a').evaluateAll(all => all.map(el => ({
    text: el.textContent!.trim(), primary: el.classList.contains('button'), height: el.getBoundingClientRect().height,
    destructive: el.classList.contains('admin-destructive'), fill: getComputedStyle(el).backgroundColor, shape: getComputedStyle(el).borderRadius })));
  return {
    shared: {
      ...await looks(box, 'background-color', 'border-top-color', 'border-top-width', 'border-radius', 'box-shadow', 'color'),
      heading: await looks(heading, 'font-size', 'font-family', 'font-weight', 'color'),
      header: await looks(box.locator('.admin-dialog-header'), 'min-height', 'border-bottom-color', 'position'),
      close: { ...await looks(close, 'color', 'width', 'height') },
      body: await looks(box.locator('.admin-dialog-body'), 'padding-left', 'padding-top', 'font-size'),
      backdrop: await box.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor),
    }, actions,
  };
}

test('every modal looks and behaves like the others', async ({ page }) => {
  test.setTimeout(300000);
  const { pages, spare } = await portal(page);
  const seen: Record<string, Awaited<ReturnType<typeof modalLook>>> = {};
  /** Opens a modal, records its look, then closes it with Escape and checks where focus went. */
  async function open(title: string, path: string, action: () => Promise<unknown>, focus = true) {
    if (new URL(page.url()).pathname !== path) await visit(page, path);
    await action();
    seen[title] = await modalLook(page, title);
    await page.keyboard.press('Escape');
    await expect(dialog(page, title), title + ' closes with Escape').toHaveCount(0);
    if (focus) expect(await page.evaluate(() => document.activeElement !== document.body), title + ' returns focus').toBe(true);
  }
  const upcoming = 'Coffee and Conversation';
  await open('Event QR Code', pages.events, () => choose(page, upcoming, 'QR Code'));
  await open('Save as Template', pages.events, () => choose(page, upcoming, 'Save as Template'));
  await open('Unpublish Event', pages.events, () => choose(page, upcoming, 'Unpublish'));
  await open('Delete Event', pages.events, () => choose(page, 'Pottery Night', 'Delete'));
  await open('Publish Event', pages.events, () => choose(page, 'Pottery Night', 'Publish'));
  await open('Cancel Schedule', pages.events, () => choose(page, 'Spring Market', 'Cancel Schedule'));
  await open('Archive Event', pages.events, () => choose(page, 'Winter Game Night', 'Archive'));
  await open('Archived Event', pages.archived, () => page.getByText('Rooftop Social', { exact: true }).click());
  await open('Restore Event', pages.archived, () => choose(page, 'Rooftop Social', 'Restore'));
  await open('Schedule Publication', pages['edit-draft'], () => button(page, 'Schedule').click());
  await open('Duplicate Template', pages.templates, () => button(page, 'Duplicate Monthly Coffee').click());
  await open('Delete Template', pages.templates, () => button(page, 'Delete Monthly Coffee').click());
  await open('Add Attendee', pages.attendance, () => button(page, 'Add Attendee').click());
  await open('Edit Attendee', pages.attendance, () => button(page, 'Edit Jane Rivera').click());
  await open('Name Tag', pages.attendance, () => button(page, 'Name Tag for Jane Rivera').click());
  await open('Name Tags', pages.attendance, async () => {
    await page.getByLabel('Select All').check();
    await button(page, 'Print Name Tags').click();
  });
  await open('Delete Guest', pages.attendance, () => choose(page, 'Jane Rivera', 'Delete'));
  await open('New Host', pages.hosts, () => page.getByRole('link', { name: 'New Host' }).click());
  await open('Edit Host', pages.hosts, () => page.getByRole('link', { name: 'Unused Host' }).click());
  await open('Delete Host', pages.hosts, () => row(page, 'Unused Host').getByRole('button', { name: 'Delete' }).click());
  await open('New Venue', pages.venues, () => page.getByRole('link', { name: 'New Venue' }).click());
  await open('New Speaker', pages.speakers, () => page.getByRole('link', { name: 'New Speaker' }).click());
  await open('Add Subscriber', pages.subscribers, () => button(page, 'Add Subscriber').click());
  await open('Edit Subscriber', pages.subscriber, () => button(page, 'Edit Details').click());
  await open('Add Tag', pages.subscriber, () => button(page, 'Add Tag').click());
  await open('Add Note', pages.subscriber, () => button(page, 'Add Note').click());
  await open('Delete Note', pages.subscriber, () => button(page, 'Delete Note').click());
  await open('Connected Accounts', pages.social, () => button(page, 'Accounts').click());
  await open('Delete Post', pages.social, () => choose(page, 'Open mic night', 'Delete'));
  await open('Schedule Post', pages['edit-post'], () => button(page, 'Schedule').click());
  await open('Invite Person', pages.people, () => button(page, 'Invite Person').click());
  await open('Edit Person', pages.people, () => button(page, 'Edit Taylor Morgan').click());
  await open('Disable Person', pages.people, () => button(page, 'Disable Taylor Morgan').click());
  await open('Delete Account', pages.people, () => button(page, 'Delete Taylor Morgan').click());
  await open('Setup Link', pages.people, () => button(page, 'New link for Taylor Morgan').click());
  await open('New Role', pages.roles, () => button(page, 'New Role').click());
  await open('Edit Role', pages.roles, () => button(page, 'Edit Viewer').click());
  await open('Delete Role', pages.roles, () => button(page, 'Delete Viewer').click());
  expect(spare).toBeTruthy();

  const [first, ...rest] = Object.entries(seen);
  expect(first[1].shared).toMatchObject({ 'background-color': 'rgb(29, 32, 37)', 'border-top-color': 'rgb(85, 93, 105)', 'border-top-width': '1px', 'border-radius': '16px' });
  for (const [title, { shared }] of rest) expect.soft(shared, `${title} matches ${first[0]}`).toEqual(first[1].shared);

  for (const [title, { actions }] of Object.entries(seen)) {
    for (const action of actions) {
      expect.soft(action.height, `${title}: ${action.text}`).toBeCloseTo(44, 0);
      expect.soft(action.shape, `${title}: ${action.text}`).toBe(action.primary ? '100px' : '10px');
      expect.soft(action.fill, `${title}: ${action.text}`).toBe(action.destructive ? danger : action.primary ? blue : gray);
    }
    expect.soft(actions.filter(action => action.primary).length, title + ' has one main action').toBeLessThanOrEqual(1);
    // Anything that saves, changes or deletes offers a way out first. These only share, print or show something.
    if (['Event QR Code', 'Archived Event', 'Name Tag', 'Name Tags', 'Connected Accounts', 'Setup Link'].includes(title)) continue;
    expect.soft(actions[0]?.text, title + ' starts with Cancel').toMatch(/^(Cancel|Keep )/);
    expect.soft(actions.at(-1)?.primary, title + ' ends with its main action').toBe(true);
    if (/^(Delete|Disable)/.test(title)) expect.soft(actions.at(-1)?.destructive, title + ' is red').toBe(true);
  }
});

test('buttons, red text and fields match on every admin page', async ({ page }) => {
  test.setTimeout(300000);
  const { pages } = await portal(page);
  const styles: Record<string, Map<string, string[]>> = {};
  for (const [name, path] of Object.entries(pages)) {
    await visit(page, path);
    const found = await page.evaluate(() => {
      const kinds = {
        remove: '.admin-remove:not(:disabled)', danger: '.admin-danger', takedown: '.admin-takedown', primary: 'main .button:not(:disabled, .admin-destructive)',
        gray: '.admin-secondary:not(.admin-remove, :disabled, .admin-group *)', accent: 'main input:is([type=checkbox], [type=range])', field: 'main input:not([type=checkbox], [type=file], [type=range], [type=search], [readonly]), main select',
        heading: 'main h1:not(.admin-topbar h1)', bar: '.admin-topbar h1:not(.admin-contact)',
        // Post captions and email addresses are text rather than titles, so they keep the body font.
        title: '.admin-line .admin-main .admin-name:not(.social-name, .admin-contact), .admin-line .admin-main h3:not(.social-account, :has(.admin-name))', status: 'main .admin-status',
      };
      return Object.entries(kinds).flatMap(([kind, selector]) => [...document.querySelectorAll<HTMLElement>(selector)].map(el => {
        const style = getComputedStyle(el);
        const look = kind === 'remove' ? [style.backgroundColor, style.color] : kind === 'danger' || kind === 'takedown' ? [style.color]
          : kind === 'primary' || kind === 'gray' ? [style.backgroundColor, style.borderRadius, style.fontWeight, style.fontFamily]
            : kind === 'accent' ? [style.accentColor] : kind === 'field' ? [style.backgroundColor, style.borderTopColor, style.borderRadius] : kind === 'heading' || kind === 'bar' || kind === 'title' ? [style.fontSize, style.fontFamily, style.fontWeight, style.color] : [style.fontSize, style.fontWeight];
        return [kind, look.join(' | '), (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)];
      }));
    });
    for (const [kind, look, text] of found) {
      const looks = styles[kind] ??= new Map();
      looks.set(look, [...looks.get(look) ?? [], `${name}: ${text}`]);
    }
  }
  for (const kind of ['remove', 'danger', 'takedown', 'primary', 'gray', 'accent', 'field', 'heading', 'bar', 'title', 'status']) {
    expect(styles[kind], kind + ' was found').toBeTruthy();
    expect.soft(Object.fromEntries([...styles[kind]].map(([look, where]) => [look, where.slice(0, 4)])), kind + ' has one look').toEqual({ [[...styles[kind].keys()][0]]: expect.anything() });
  }
  expect([...styles.remove.keys()][0]).toContain(danger);
  expect([...styles.danger.keys()]).toEqual([danger]);
  expect([...styles.takedown.keys()]).toEqual([danger]);
  expect([...styles.primary.keys()][0]).toContain(blue);
  expect([...styles.accent.keys()]).toEqual([blue]);
  expect([...styles.gray.keys()][0]).toContain(gray);
});

test('errors use one red in the portal and on public forms', async ({ page }) => {
  await visit(page, '/contact');
  await page.locator('#contact-form').getByRole('button', { name: /Send/ }).click();
  const invalid = page.locator('#contact-form [aria-invalid=true]').first();
  await expect(invalid).toHaveCSS('border-top-color', danger);
  await page.goto('/admin');
  await page.getByLabel('Email address').fill('editor@example.test');
  await page.getByLabel('Password', { exact: true }).fill('wrong');
  await button(page, 'Sign In').click();
  await expect(page.locator('.admin [role=alert]').first()).toHaveCSS('color', danger);
});

test('the public profile shares the portal’s modal surface', async ({ page }) => {
  await visit(page, '/events/socials-ddeeff');
  await page.getByRole('button', { name: /Many Host/ }).first().click();
  const modal = page.locator('.profile-modal');
  await expect(modal).toBeVisible();
  expect(await looks(modal, 'background-color', 'border-top-color', 'border-top-width')).toEqual({
    'background-color': 'rgb(29, 32, 37)', 'border-top-color': 'rgb(85, 93, 105)', 'border-top-width': '1px' });
});
