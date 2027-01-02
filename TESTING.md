# Testing Third Spæce

This is the full test of the public site, the admin portal, the API and the database. Repeat it before a release and after any large change. Results of the last full run are in [TEST-REPORT.md](TEST-REPORT.md).

## Quick start

```sh
npx playwright install chromium firefox webkit
npm run test:all
npm run check:data
```

`test:all` never contacts a real service. `check:data` only reads what the public can already see.

| Command | What it does |
| --- | --- |
| `npm run check` | TypeScript |
| `npm test` | API, permissions, database rules, dates, calendar files and style rules (Vitest) |
| `npm run test:e2e` | Every browser test, on every browser and device |
| `npm run test:all` | All of the above, plus a production build |
| `npm run check:data` | Reads the live public events and checks that each one will display correctly |

To run one part:

```sh
npx playwright test responsive --project=chromium
```

## Safety rules

1. Tests that create, edit, send, publish or delete use the fake backend in `tests/events-api.mjs` or stubbed requests. They must never contact Supabase, Mailchimp, Resend, Luma, Turnstile or Post for Me.
2. Against the live database, run `select` statements only. Leave out guest names, emails and other personal details.
3. In the live portal, open things but don’t change them. These save without a Save button:
   - the Featured Events selectors on the dashboard
   - typing in a new, draft or scheduled event
   - Sync from Luma
4. Local previews (`npm run dev`) use the development database, with events copied from production and made-up guests. Its Owner account is real, so rule 2 applies there too. Nothing done there reaches production, Luma, Mailchimp, Resend or Post for Me.

## What is covered

| Area | Where | What it checks |
| --- | --- | --- |
| API endpoints | `tests/api.test.ts` | Every endpoint: a request that works, bad input, signed out, and a backend that is down. Adding an endpoint without a case fails the test |
| API behavior | `tests/worker.test.ts`, `admin`, `attendance`, `subscribers`, `social`, `access` | The details of each feature |
| Permissions | `tests/permissions.test.ts` | Every migration applied to an in-memory Postgres, then each permission against the real policies |
| Two databases | `npm run db:check` | Both hosted databases have every migration and exactly the same schema. Also runs at the start of `npm run dev` and before a push to `main` |
| Copy from production | `tests/copyProduction.test.ts` | Two in-memory databases: no guest, account, Luma link or hidden address is copied, production is unchanged, and work in development stays |
| Style rules | `tests/styles.test.ts` | Reds and greens come from shared tokens, and no browser pop-ups are used in the portal |
| Consistency | `tests/e2e/consistency.spec.ts` | All modals, delete buttons, red text, primary buttons and gray buttons match each other as displayed |
| Responsive | `tests/e2e/responsive.spec.ts` | Every public and admin page from 320 to 1920px, plus iPad portrait and landscape |
| Links | `tests/e2e/links.spec.ts` | Internal links, `#` targets, redirects, the sitemap of the production build, external link safety, and social links against `site.json` |
| Loading | `tests/e2e/loading.spec.ts` | Admin skeletons, failed loads and Retry, layout shift, and that every homepage and About image loads. `site.spec.ts` covers the public skeletons, empty states, Try Again and posters |
| Public pages | `tests/e2e/site.spec.ts` | Events, filters, profiles, forms, galleries, keyboard use and motion |
| Walk-ins | `tests/walkIns.test.ts`, `tests/e2e/check-in.spec.ts`, `tests/e2e/walk-in-code.spec.ts` | The database functions against the real policies, the Luma search and sign-up, the page on a phone, and the QR code in the portal. The `Check-In` folder has its own tests: `npm test` there uses the whole app in Chrome, from sign-in and name tag defaults to scanning, walk-ins, outages and the labels sent to the printer |
| Admin tools | `tests/e2e/admin`, `access`, `attendance`, `subscribers`, `social` | Every tool, from sign-in to publishing |
| Live data | `scripts/check-live-data.mjs` | Dates, days, agendas, images, links, hidden addresses and event pages |

Browsers and devices: Chromium, Firefox, WebKit (Safari), Pixel 7 and iPhone 13 for everything, and iPad for the responsive and consistency tests.

Social links are only compared with `src/content/site.json`. Instagram, TikTok and the others block automated visits, so open them by hand.

## The style standard

`CLAUDE.md` describes the design. These are the rules the tests enforce.

| Rule | Value |
| --- | --- |
| Red: delete buttons, red text, error messages, invalid fields | `--danger` (`#ff4d4f`), with `--danger-hover` on hover |
| Green: positive status and change | `--success` (`#10b981`) |
| Blue | `--color-space-blue` (`#269fff`) |
| Gray buttons | `--gray`, with `--gray-hover` on hover |
| Modals | `--surface` fill, 1px `--surface-line` border, 16px corners, the same shadow |

Allowed exceptions:

- The form error tooltip is dark red on pale pink (`#df0000` on `#ffebf1`), because the shared red is too faint there.
- Inline error banners are near-black with text and an icon in the shared red. Pop-up messages are the gray of a card, with the icon and text in the same color.
- Publish on a gray button uses a lighter green, which stays readable on gray.
- Event posters have their own artwork colors.
- Network previews copy another app’s colors.

## Results

- A failed browser test leaves a screenshot and a trace in `test-results/`. Open a trace with `npx playwright show-trace <file>`.
- The responsive tests save a picture of every page on phones, tablets and desktop in `playwright-report/screens/` (about 150 MB, ignored by Git). Look through them, because a test can’t tell when something is merely ugly.
- If a design change is intentional, update the test that measures it and `CLAUDE.md` together.

## Manual checks

Do these after the automated tests pass.

### Look at the screenshots

For each page on phone, iPad and desktop: even spacing, no awkward line breaks, nothing cut off, images that suit their frame.

### View the live portal

Sign in at `/admin` and follow safety rule 3.

1. Dashboard: counts, featured events, upcoming events
2. Events: each status, the filters, the Archived tab, the three-dot menu
3. An event of each kind: Preview on desktop and mobile
4. Templates and all five directory tabs
5. Attendance: the roster, selecting guests, the name tag previews (if you print, choose Not Checked In afterwards), exports
6. Subscribers and Social Media, if this environment has their keys
7. Admin: People, Roles and Settings

### Read-only database checks

The public feed leaves out drafts, archived events, templates and directories. Run these in the Supabase SQL editor. Each should return no rows.

```sql
-- Events that are published but missing something the page needs
select id, title from events
where published and (btrim(location) = '' or btrim(description) = '' or start is null or "end" is null or "end" <= start or slug is null);

-- Images that are neither a site photo nor a stored upload
with refs as (
  select id as owner, photo as ref from events where photo like '/%'
  union all select event_id, p->>'src' from event_galleries, jsonb_array_elements(photos) p
  union all select id::text, data->>'logo' from hosts
  union all select id::text, data->>'logo' from vendors
  union all select id::text, data->>'logo' from collaborators
  union all select id::text, data->>'logo' from venues
  union all select id::text, data->>'portrait' from speakers
)
select * from refs
where ref <> '' and ref not like '/images/%'
  and not exists (select 1 from storage.objects o where o.bucket_id = 'event-media' and '/api/media/' || o.name = ref);

-- Featured events that visitors can't see
select f.position, e.title from featured f join events e on e.id = f.event_id
where not e.published or e.archived_at is not null or e."end" <= now();

-- Hidden locations that still name their venue
select id, title from events where "locationHidden" and venue is not null;
```

Run `npm run db:check`. It compares the migrations and the whole schema of both databases, and changes nothing.

### Real deliveries

Only with a mailbox you control, after a release:

1. Send the contact form. The team email and the receipt arrive.
2. Join the newsletter, confirm from the email, and check that one tagged contact receives one welcome email.
3. Unsubscribe from that email.
4. Sync one real Luma event and print three name tags together.
5. Publish one test post to each network, then delete it there.
6. Start the Check-In app for a test event. Scan one real ticket twice, find the same guest on the walk-in page, and sign up once. Three name tags print: one for the ticket, one for the search and one for the sign-up.
