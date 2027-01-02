# Third Spæce

A SolidJS and Tailwind CSS 4 site served by one Cloudflare Worker. Vite prerenders the HTML, then Solid hydrates it in the browser. Fastify handles the API using Cloudflare’s Node HTTP adapter. The Worker serves assets and event pages, reads hosted Supabase events, and uses Turnstile, Resend and Mailchimp for forms.

## Local preview

Use Node.js 22.13 or newer and npm. From this directory run

```sh
npm ci
npm run dev
```

Open [the development site](http://127.0.0.1:5173). It starts by [copying production’s events](#copying-production-into-development), and shows **dev** beside the logo on the site and in the portal. Vite runs Fastify on the same port using the staging Supabase settings. One terminal is enough. In Vite and local Worker previews, event links and QR codes use the current loopback address and port. Production builds use `https://thirdspaece.com`. Generate public QR codes on the official site.

For a prerendered Cloudflare preview, run `npm run build:preview && npm run dev:worker` and open [the Worker](http://127.0.0.1:8787). To route Vite through that running Worker, use `THIRD_SPAECE_DEV_WORKER_URL=http://127.0.0.1:8787 npm run dev`.

Loopback staging validates synthetic submissions without sending messages, writing contacts or loading the production Turnstile key. Remote staging is unindexed and does not accept submissions.

## Supabase events

There are two hosted Supabase projects with the same schema and separate data:

| Project | Used by | Settings in `wrangler.json` |
| --- | --- | --- |
| **ThirdSpaece** (development) | `npm run dev`, local previews, staging, `npm run seed` | `env.staging.vars` |
| **ThirdSpaece Production** | thirdspaece.com and the Check-In app | top-level `vars` |

No local database or Docker setup is needed. Accounts and Auth settings belong to one project and are never copied.

### Copying production into development

`npm run dev` first copies what changed in production, here and in the `Check-In` folder. `npm run db:copy` does only that. Both use the sign-in from `npx supabase login`. Without it or without internet, `npm run dev` says so and starts with what development has.

| Copied | Changed on the way | Never copied |
| --- | --- | --- |
| Events (drafts and archived ones too), agendas, photos, featured events | Luma links are removed | Guests, attendance and check-ins |
| Hosts, vendors, collaborators, speakers and venues | The street of a venue whose address is always hidden becomes 123 Sample Street | Staff accounts, the Owner and who created an event |
| Templates, staff roles | Each event gets made-up guests, as many of each status as it really has | Walk-in codes and requests, subscribers and social posts |
| Name tag defaults, once they change in production | | |

- **Production is only read.** Every query to it runs in the Supabase tool’s read-only mode, and the script can only write to the development project.
- **Your work in development stays.** An item is copied again only when it changes in production, which replaces any edits you made to that item. Things you create in development are never touched. Something deleted in production is removed here too, unless an event of yours uses it, and a copy you delete comes back at the next start.
- **No live services.** With the development database, the server ignores the keys for Luma, Mailchimp, Resend and Post for Me, even if they are set (`withoutLiveServices` in `src/server/env.ts`).

Development remembers what it copied in `production_copy.items`, outside the shared schema. When you add a table or a private field, decide in `scripts/copy-production.mjs` whether it may be copied.

### Changing the schema

The SQL files in `supabase/migrations` are the only source for both databases. Never change a table in the Supabase dashboard. Sign in once with `npx supabase login`, then:

1. `npm run db:new -- add_event_notes` creates the next file. Write the SQL in it.
2. `npm run db:push -- development` tries it on development only. This step is optional.
3. `npm run db:push` applies it to development, then to production, and compares every table, policy, function and permission in both. If a migration fails on development, it is rolled back and production isn’t touched.

`npm run db:check` only compares, and lists what differs. It also runs by itself:

- **When you start `npm run dev`**, here or in the `Check-In` folder. A difference is a warning, and the site starts anyway.
- **Before every `git push` to `main`.** The push stops if either database is behind the migrations or they differ, because pushing `main` puts the site live. `npm ci` turns this on (`.githooks/pre-push`).

`npm run deploy` runs `db:push` first. On GitHub, `.github/workflows/database.yml` does the same after every push to `main` that changes a migration, and checks for manual changes once a week. It needs the repository secret `SUPABASE_ACCESS_TOKEN`. Migrations should only add things while the previous release is live.

The schema is managed with the Supabase CLI rather than an ORM such as Prisma. Most of it is row level security policies, functions and grants, which Prisma can’t describe, and the Worker reads data as the signed-in person so those rules apply.

### Notes on earlier migrations

These notes are for installations that predate the two projects. Both hosted projects already have these migrations. Apply the event_save_version migration before rolling out draft autosave. It preserves the original save function for older clients. Apply the scheduled_event_publication migration before enabling scheduling. Apply the event_expectations migration before deploying the event feed that selects `whatToExpect`. Apply the `event_tools` migration before deploying the updated event feed and editor. It assigns permanent links to existing published events without reseeding. Apply the `venue_profiles` migration to publish venue descriptions and photos. Until then, only venues with social links open a profile, without either.

For existing installations, apply `event_legacy_slug` first. Deploy the updated reader to both Worker environments and verify event details before applying `event_hex_slugs` in one transaction. The second migration converts every reserved address and retains date links as redirects. Keep the legacy-aware reader deployed after conversion. Apply `20261221180000_event_collaborators.sql` before deploying the collaborator editor and event feed.

### Event attendance

Apply `20261225120000_event_venue_links.sql` before running or deploying the version with multiple social links. Its event feed selects the new `venue` column, so events show as unavailable until the column exists. The previous release ignores it. Other directory links need no migration: an entry saved with only `socialUrl` still works, and saving it adds `socialLinks` and keeps `socialUrl` on the first link for the previous release. Avoid editing directory entries in the previous release afterwards, because it keeps only that first link.

Apply `20261228120000_event_days.sql` before running or deploying the version with multi-day events. Its event feed selects the new `days` column. The migration only adds to the database, and the previous release ignores the column. Don’t publish a multi-day event until the new version is live, because the previous release shows only its first date. An older open editor is told to reload instead of overwriting a multi-day event.

Apply `20261221214000_event_attendance.sql` before deploying the Attendance page. Then apply `20261229120000_attendance_name_match.sql`, which comes after `staff_roles`. It lets a sync recognize someone added by hand without an email when one person on each list has the same first and last name. The previous release keeps working with it. Set `LUMA_API_KEY` as a Worker secret for the calendar that owns the events. Local previews use the development database, which never gets this key. The roster, editing, exports, and name tags work without a Luma link.

From the admin dashboard or Events list, open an event’s **⋯** menu and choose **Attendance**. **Sync from Luma** brings in guests and check-ins from the event’s Registration URL, so set it to the Luma link in the event editor. Anything edited here stays as it is, and the other fields follow Luma. After the first sync, the roster stays with that Luma event. For name tags, use the Brother driver and select a label that matches the size shown in the dialog, 60 × 86 mm landscape by default, at actual size in the print dialog. The 62 mm continuous roll (DK-2205) with an 86 mm length fits it. Print a test label before event day.

Select guests by clicking their rows, then choose **Print Name Tags** to print one label each with the same settings. Browsers don’t report whether a print was cancelled, so once the print window closes, choose **Mark Checked In** or **Not Checked In**. Guests who are already checked in aren’t asked about. The **⋯** menu marks one guest as attended or unattended. A guest checked in on Luma is marked attended again at the next sync. Apply `20270103120000_mark_attendance.sql` before deploying this version. Without it, name tags print but nobody is checked in. The previous release ignores the new function.

The Owner sets the name tag defaults under **Admin**, **Settings** (`/admin/access/settings`) or in the Check-In app’s **Settings**, which save to the same place: full or first name, whether the role, job title and company show, and the label size, orientation and font sizes. They apply to everyone who prints name tags, and each tag can still be adjusted before printing. Apply `20270102120000_name_tag_defaults.sql` before deploying this version. Without it, name tags use the standard sizes and the Settings page can’t load. The previous release ignores the new table.

The `Check-In` app in the folder next to this one scans Luma tickets and prints name tags at the door. It imports the admin API, the Attendance page and the name tag components from here, so run `npm run check` and `npm test` there too after changing them.

Guests without a ticket use `/check-in`, opened by an event’s walk-in QR code. They find themselves on the Luma guest list or sign up, and the Check-In app prints their name tag. Create the code with **Walk-In QR Code** on the event’s Attendance page. Only the live website creates it, while local previews and the Check-In app can only show it. The page works only while the Check-In app is running for that event. It shows a first name and last initial, and never an email address.

Run `npm run db:push` before deploying this version, to apply `20270104120000_walk_ins.sql`. Without it, the QR code and the page show errors, and everything else works. The page needs the `LUMA_API_KEY` Worker secret, and `wrangler.json` adds the `DOOR_LIMITER` limit of 60 requests a minute for one address, because everyone at a venue can share one. Requests lose their personal details as soon as the app answers, and unanswered ones are deleted the next time check-in starts after a day.

### Administrator access

Visit [the local admin portal](http://127.0.0.1:5173/admin) directly. Protected pages redirect to `/admin/login` and return to the requested page after sign-in. Bookmark `/admin/templates`, `/admin/events`, `/admin/events/new`, `/admin/events/archived`, `/admin/hosts`, `/admin/vendors`, `/admin/collaborators`, `/admin/venues`, `/admin/speakers`, `/admin/subscribers` or `/admin/access`. Existing event editors use `/admin/events/:id/edit` and `/admin/events/:id/duplicate`. Public navigation and the sitemap omit this page. Local admin edits change the development database, not the live site. Remote staging rejects admin writes.

`operations@thirdspaece.com` is the **Owner** in production, and `dev@thirdspaece.com` in development. Each has its own password and authenticator. The Owner has every permission and is the only account that can open **Admin**. The database allows one Owner, recorded in `public.event_admins`. For a fresh project, create and confirm the account in Supabase Auth ([development](https://supabase.com/dashboard/project/dneoxwjdlfpdiermrkhl/auth/users), [production](https://supabase.com/dashboard/project/chzkuqppdejcexiitqyj/auth/users)), then run `supabase/authorize-admin.sql` once in that project's SQL Editor. Recreating a deleted Owner account requires a new grant. Recover the Owner's own password or authenticator in Supabase Auth.

Sign in with email and password, then scan the QR code in an authenticator app and enter its six-digit code. The manual setup key works if you cannot scan. Finish within five minutes or restart sign-in. Future sign-ins require a fresh code. The portal uses HttpOnly cookies and checks the person's account, role and Supabase MFA assurance on each protected request. Using the portal renews the session, at most every five minutes, so nobody is signed out while they work. An untouched page runs out after the access token expiry set in Supabase (one hour by default), and everyone enters a new code after 12 hours (`longest` in `src/server/admin.ts`). If the session expires during editing, sign in again in the dialog to keep unsaved work.

### People and roles

Open **Admin** (`/admin/access`) to manage accounts, and its **Roles** view to choose what each role can do.

- **Invite:** enter a name, email and role. In production the person is emailed a link, and you can always copy it. They choose a password and set up an authenticator before getting in. Links work once and expire after the time set under **Email OTP expiration** in Supabase Auth.
- **Reset access** signs the person out, replaces their password, removes their authenticator and creates a new link. Use it for forgotten passwords and lost phones. **New link** does the same for someone who hasn't finished setup.
- **Disable** locks an account at once and can be undone. **Delete** is permanent and keeps the events they created.
- **Roles** grant Create, Read, Update and Delete for each area, plus Publish for events. Each person has one role. Changes apply to everyone with the role on their next request. A role in use can't be deleted.

Some rules are easy to miss:

- Any permission includes Read for its area. Attendees includes Events: Read. Creating or updating events or templates includes Read for every directory, because the editor lists them.
- Events: Create covers a person's own events. Events: Update covers everyone's.
- Anything that changes what the public sees needs Events: Publish as well: going live, scheduling, unpublishing, featured events, and editing, archiving, restoring or deleting a published event. Directory edits are the exception. They update live events immediately.
- Syncing Luma needs Attendees: Create and Update. A deleted guest who is still on Luma's list returns at the next sync.

The database enforces all of this with row level security. The Worker and portal repeat the checks to give clear messages. `src/shared/permissions.ts` must match the lists in the `staff_roles` and `subscriber_permissions` migrations, and `tests/permissions.test.ts` fails if they differ. Every new admin route must declare what it `needs`, or it is refused.

Creating accounts requires the Supabase secret key, so it happens in the `staff-accounts` Edge Function. Supabase supplies the key there. Never add it to the Worker.

To roll this out on an existing project:

1. Back up the database. Apply `event_collaborators`, `event_attendance` and then `20261224120000_staff_roles.sql`. The previous Worker release keeps working. The last migration requires MFA for all administrator data, so skip `require_admin_mfa` if it was never applied. The Owner must already have an authenticator.
2. Deploy the function with JWT verification on: `npx supabase functions deploy staff-accounts --use-api --remote=<project ref>`, once for each project.
3. Deploy the Worker. This release cannot sign anyone in, locally or in production, until step 1 is done.
4. In Supabase Auth, turn off new sign-ups, turn on leaked password protection, and set **Email OTP expiration** to 86400 seconds so invitations last a day.
5. Invite a test person with a limited role and confirm what they can see.

### Subscribers

Open **Subscribers** (`/admin/subscribers`) to view and manage the Mailchimp audience. Mailchimp is the only record: nothing is copied to Supabase, and changes in either place show up in the other. The page needs `MAILCHIMP_API_KEY` and `MAILCHIMP_AUDIENCE_ID`. **A local Worker with the real key changes real contacts.**

- **Pending** means Mailchimp sent a confirmation email that hasn't been answered. This covers people added or invited again from the portal. The website's own form confirms by Resend email before contacting Mailchimp, so unconfirmed website sign-ups never appear.
- **Add Subscriber** and **Invite Again** always leave people pending until they confirm. To resend a confirmation, open the contact in Mailchimp. Mailchimp can refuse to invite someone who unsubscribed or bounced. They can rejoin with the audience's sign-up form.
- **Unsubscribed by** in the list is the latest possible date, because Mailchimp doesn't give the exact one there. The contact's page takes the exact date from recent activity when Mailchimp has it.
- **Archive** can be undone by inviting the person again. **Delete Permanently** erases their Mailchimp data, and the address can't be added again except through a Mailchimp-hosted form.
- **Permissions:** Create adds people, Update covers edits, tags, notes, unsubscribing and inviting, and Delete covers archiving and deleting. This page shows personal data, so no existing role has access until the Owner grants it. The Worker enforces these permissions, because there is no database table behind them.

For an existing project, apply `20261225180000_subscriber_permissions.sql` before deploying the Worker. Until then, not even the Owner can see the tab.

### Social posts

Open **Social Media** (`/admin/social`) to write a post once and send it to Instagram, Facebook, LinkedIn, TikTok, YouTube and X through [Post for Me](https://www.postforme.dev). Post for Me is the only record: nothing is copied to Supabase. **A local Worker with the real key publishes real posts.**

- **Create Social Post** in a published event’s menu starts a post with its poster, date and link.
- The dashboard counts scheduled posts and posts from the last 30 days, and lists the next five and the last five. It also shows views, engagement and engagement rate for the last 30 days. Its events never wait for Post for Me. People without Social access see counts of drafts and past events instead.
- **Analytics** (`/admin/social/analytics`) covers the last 7, 30 or 90 days, for all networks or one: views, engagement, engagement rate and posts published, each compared with the same number of days before, plus a chart, a table by network and the top posts. The numbers come from Post for Me, so no network API keys are needed, and they include posts made directly in the apps. They are each post’s current totals, read again at most every five minutes. Nothing is stored, so there is no history of how a post grew.
- Post for Me has no follower counts, and LinkedIn totals work only for company pages. The portal reads up to six pages of posts for each account (about 60 on Facebook and 150 elsewhere), and says so when a period has more.
- Drafts need a network and a description. Unlike events, posts don’t save themselves. Scheduling and publishing also check each network’s own limits, which are in `src/shared/social.ts`. Times are New York time.
- **YouTube** needs a video and a title, and never takes photos. Choose Short or Video. YouTube has no setting for Shorts: it turns every vertical or square video of up to 3 minutes into one. Short therefore stops a video that is too wide or too long, and Video says when YouTube will show a Short anyway. Only the editor can measure a video, and only one the browser can play. The choice is stored as a `Shorts` tag on the video.
- **X** takes text alone, up to 4 photos or one video. The limit is 280 characters, because the account has no X Premium. Links count as 23 characters and emoji as 2. To raise it, change `limits.x` in `src/shared/social.ts`.
- Drafts and scheduled posts can be edited. A post that has gone out can’t: open it on the network from its menu, or use **Post Again**. **Try Again** opens a copy with only the networks that failed.
- Post for Me deletes photos and videos after publishing, or after 24 hours if no post uses them. Post Again and Try Again copy the files when they still exist, and ask for them again when they don’t.
- Previews are close copies of each app that we maintain, so small differences are normal.
- **Permissions:** Create, Update and Delete cover drafts. Scheduling, publishing and any change to a scheduled post also need Publish. Only the Owner connects accounts. No existing role has access until the Owner grants it, and the Worker enforces it.

To set it up:

1. Make sure Facebook is a Page and Instagram is a Business or Creator account.
2. Create a Quick Start project in Post for Me and add its key with `npx wrangler secret put POST_FOR_ME_API_KEY --env=""`. Use a separate project and key for staging.
3. For a new Supabase project, apply `20261230120000_social_permissions.sql`, then deploy. The hosted ThirdSpaece project already has it. Until it is applied, not even the Owner can see the tab. Without the API key, the tab and the editor for new posts still open and explain that the key is missing.
4. Select **Accounts** on the Social Media page and connect each network from there, which also requests access to post totals.
5. Add a photo to a new post. The first upload stops with a message naming the storage address. Set `POST_FOR_ME_UPLOAD_ORIGIN` to it in the `vars` of `wrangler.json` and deploy again, so the portal’s security policy allows uploads to that address only.
6. Before relying on it, try one TikTok video, one TikTok photo post, one Private YouTube Short, one X post and one edited scheduled post. On a Quick Start project, X posts are rejected once the plan’s monthly allowance is used. Post for Me’s documentation doesn’t confirm that Quick Start TikTok posts are public, that TikTok photos work, or that scheduled posts can be changed.

### Managing events

Event and template editors, previews and directory forms have their own admin URLs. Back closes a preview or nested form. Forward reopens it. Changing the preview layout or device updates the current address without adding another history entry. Refreshing a preview loads the last saved version. Search and status filters stay in the list URL.

- New and draft events save privately 1.5 seconds after edits. Exit saves pending edits before leaving. Preview switches between mobile and desktop layouts. Save Event at the bottom right saves right away and never publishes. To publish, enter a title, description, location, start and end, then select Publish beside Schedule. Publishing and unpublishing are also in each event’s 3-dot menu, and both always ask you to confirm. Use Schedule to publish automatically before the event starts in the selected time zone. Valid edits autosave until publication. If an edit fails, the last saved version goes live. Scheduled events can be rescheduled, published immediately or returned to drafts. Live edits require Save Changes, which keeps the event open. Live events and templates show Cancel while there are unsaved changes and Exit when there are none. Dates use the selected time zone. An end time earlier than the start is on the next day. Multi-Day gives each day its own date and times (31 at most), and days can have gaps. Events stay upcoming until their last day ends. What to Expect is optional public text for upcoming events (5,000 characters maximum). Keep private addresses out of it. Registration accepts an optional HTTPS link and can be closed manually.
- Create hosts, vendors, collaborators, speakers and venues in their directories or while editing an event. Collaborators can have an optional role on each event. Editing a shared record updates all its events, including past ones. Detach it from every event before deleting it. Saving a sample as a template keeps its details and directory links.
- Use a saved venue or enter a custom address. Choose full details, region/city/state only, or a public label. A blank public label displays “Location hidden”. The last two options keep the venue and street address private and disable directions. Review descriptions, linked names, captions and poster artwork for private details. Only published listings are publicly readable.
- Use the three Featured Events selectors on the dashboard to pin published or scheduled events. Each change saves immediately. Choosing a pinned event swaps its position. Vacant slots fill in date order until scheduled events go live. Ended or unpublished events drop out automatically.
- Use Templates to save reusable details, start and end times, and directory links. Select a template to start an event from it. Nothing is stored until the first edit or Save Event, which keeps a private draft without dates, registration details, publication status, recap or gallery. For a multi-day template, picking Day 1 fills in the days after it. A template’s summary appears under its name in the list and isn’t copied into events. The list points out templates without one. Edit, duplicate or delete a template with its buttons in the list, and save its edits explicitly.
- Scheduling or publishing reserves a URL with the title and six random hexadecimal characters, such as `/events/coffee-meetup-a3f92b`. Renaming or rescheduling keeps it stable. Old ID and date links redirect. In the event list and the dashboard’s Upcoming Events, select an event to edit it, or use its Preview and Attendance buttons. Its three-dot menu copies links, downloads QR codes, saves the event as a template, and publishes, archives or deletes it. Select an archived event to see its event page. Restore and Delete are in its three-dot menu. Scheduled links work when the event goes live.
- Preview the event page, homepage card and calendar row on desktop or mobile. Event Poster defaults to showing the full image in a 4∶5 frame. Adjust fit, zoom and position before downloading a 1080 × 1350 PNG from the public page.
- Event Photos accepts up to 20 uploads. Select a photo’s caption or alternative text to edit it, use the arrows to arrange the gallery, and tick Homepage to offer it for the homepage. Only published, ended events show their galleries publicly. The homepage uses the ten newest selections in event and gallery order, filling gaps with community photos.
- Add agenda activities by clock time once the day has a start and end time. Each day of a multi-day event has its own agenda. Moving a day’s start time moves its activities. Calendar downloads have one entry per day. Google and Outlook links can add only one entry, so its description lists the daily times. Reminders are display alerts in downloaded `.ics` files. Google and Outlook web links use the recipient's calendar settings. The site sends no reminder messages.
- Choose a site photo or upload a JPEG, PNG or WebP up to 5 MB. Uploads go to the private `event-media` Storage bucket. A file is publicly readable only while referenced by a live or past public event. Removing a reference keeps the file in Storage.

### Archived events

Once an event ends, including an unpublished draft, archive it before deleting it. Archived events are read-only and hidden from public pages and active lists. The **Archived** tab on the Events page lets admins view the record, restore its previous publication status or permanently delete it. Shared directory links remain attached and reflect subsequent directory edits. Reseeding still replaces sample events, including archived samples. The reset command also removes archived real events.

### Seed commands

Create a gitignored `.env` at the project root with `SUPABASE_SECRET_KEY` from the project's API Keys settings (a server-only `sb_secret_…` key). Never give this key to the Worker or browser. The scripts use the staging project URL by default. They refuse to run against production. To target another hosted project, set `SUPABASE_URL` in the same file and use its matching secret key.

- `npm run seed` replaces the sample rows and keeps real events. Dates are recalculated in America/New_York for four upcoming and eight past events. It also adds three archived events and three templates, which only appear in the admin portal. A template you already have with the same name is kept.
- `scripts/sample-variations.sql` adds one example of every kind of event and directory entry. Run it in the Supabase SQL editor after `npm run seed`. Running it again rebuilds the events whose ID starts with `sample-mix-` and moves their dates to today.
- `npm run seed:reset` prompts for `RESET` before **deleting every event, including drafts and real events**, and inserting the samples. Check the displayed project URL first. Both modes rebuild sample links and preserve reusable directory records, admin accounts and uploaded files.

Each command calls the restricted `seed_events` function in a single transaction. If insertion fails, the deletion rolls back. It then calls `seed_admin_samples` for the archived events and templates, which needs the `admin_samples` migration. Every sample description begins with `SAMPLE`. Sample registration links point to the Luma homepage. Remove samples before publishing if you only want real events on the site.

## Verification

```sh
npx playwright install chromium firefox webkit
npm run test:all
npm run smoke:local
```

`test:all` runs TypeScript checks, Vitest, a production build and Playwright. `tests/permissions.test.ts` applies every migration to an in-memory Postgres (PGlite) and checks each permission against the real policies. Browser tests use an isolated HTTP fixture for Supabase Auth, data and media. They start a local Worker on port 18789 and use Chromium, Firefox, WebKit, Pixel 7, iPhone 13 and iPad profiles. [TESTING.md](TESTING.md) explains the full test: what each part covers, the safety rules, the live data check (`npm run check:data`) and the manual checks. The smoke command checks a running preview on port 8787. For a deployment simulation use `npm run build` and `npx wrangler deploy --env="" --dry-run`.

## Content and design

- `src/content/site.json` contains the business email, canonical domain, social profiles keyed by icon name (with `label`, `handle` and `url`), public Luma calendar link and public Turnstile key. Leave unverified links empty.
- `src/content/community.ts` holds photo descriptions, hero titles, values, audiences, gallery selections and FAQs. `src/shared/pages.ts` defines public page metadata. Keep publication claims and contact information current.
- Event records can include a summary, photo key from `src/content/community.ts`, hosts, vendors, collaborators, speakers, agenda and recap. See `scripts/sample-events.mjs` for the JSON shapes. Agenda entries use minutes from the start, a label and an optional description. `days` is `null` for single-day events, or a list of `{ start, end }` for each day of a multi-day event, with `start` and `end` on the event covering the whole range.
- `public` contains website copies of the supplied assets. The SVG exports have duplicate XML attributes removed. The photos are responsive WebP files. The Amenti files require confirmation of web use before publishing. Inter Tight includes its OFL license.

## Production checklist

1. Verify Amenti webfont rights and approve the photography, privacy and terms copy. Confirm control of `thirdspaece.com`, working inbound mail at `hello@thirdspaece.com` and the sender and recipient in `wrangler.json`.
2. Verify the sender domain in Resend. Use a sending key and disable click tracking so confirmation and invitation URL fragments survive. The production `MAILCHIMP_AUDIENCE_ID` points to the Third Spæce audience. Confirm that email alone is sufficient and store the full Mailchimp key including its server suffix as a Worker secret.
   - The `Third Spæce Events` tag already exists. After upgrading Mailchimp and before launch, activate a “Tag added” flow for that tag with repeat entry off. Send immediately with subject **Welcome to Third Spæce!** and body “You're on the list! We'll keep you updated on upcoming coffee meetups, workshops, and community gatherings. See you at the next one. — Third Spæce”
   - Link **Unsubscribe** to `*|UNSUB|*` in the welcome email and all future campaigns. Keep the standard footer and target event announcements to subscribed contacts with that tag. Unsubscribing stops all marketing in this audience. Existing Resend contacts stay separate. Luma registrations remain separate.
3. Configure a managed Turnstile widget for the production domain and add the public site key. Store secrets directly in Cloudflare using Wrangler. Generate a fresh 32-byte base64 confirmation key, for example with `openssl rand -base64 32`. Rotating this key invalidates outstanding confirmation links.
4. Check production Supabase settings, event dates, venue visibility and registration links. The optional public Luma calendar link in `calendarUrl` is only a navigation fallback.
5. Optionally set `THIRD_SPAECE_ANALYTICS_TOKEN` to the public Cloudflare Web Analytics beacon token in the build environment. Previews, confirmation and error pages exclude the beacon.

```sh
npx wrangler secret put MAILCHIMP_API_KEY --env=""
npx wrangler secret put RESEND_API_KEY --env=""
npx wrangler secret put TURNSTILE_SECRET_KEY --env=""
npx wrangler secret put CONFIRMATION_KEY --env=""
```

`npm run deploy` builds, checks launch settings and secret names, then deploys the production environment. The script cannot verify mailbox delivery or usage rights itself. Use an authenticated Cloudflare environment with access to the Worker and domain.

The top level of `wrangler.json` is production, and `env.staging` overrides it. Cloudflare's Git builds run plain `npx wrangler deploy`, which uses the top level, so keep the live settings there. Use `npm run build` as the build command. Git builds skip `check:release` unless the deploy command is `npm run check:release && npx wrangler deploy`. Keep `routes` empty in staging, because it would otherwise inherit the live domain.

After release, verify the www redirect, `/api/health`, sitemap, direct page navigation, calendar links and analytics. Use a controlled test mailbox to confirm that an inquiry produces a team email and receipt, signup requires explicit confirmation, one tagged contact receives one welcome email even after a repeat confirmation, and its unsubscribe link prevents further announcements. Review Worker failures and Resend delivery status without logging form contents.
