# Third Spæce

A SolidJS and Tailwind CSS 4 site served by one Cloudflare Worker. Vite prerenders the HTML, then Solid hydrates it in the browser. Fastify handles the API using Cloudflare’s Node HTTP adapter. The Worker serves assets and event pages, reads hosted Supabase events, and uses Turnstile, Resend and Mailchimp for forms.

## Local preview

Use Node.js 22.13 or newer and npm. From this directory run

```sh
npm ci
npm run dev
```

Open [the development site](http://127.0.0.1:5173). Vite runs Fastify on the same port using the staging Supabase settings. One terminal is enough.

For a prerendered Cloudflare preview, run `npm run build:preview && npm run dev:worker` and open [the Worker](http://127.0.0.1:8787). To route Vite through that running Worker, use `THIRD_SPAECE_DEV_WORKER_URL=http://127.0.0.1:8787 npm run dev`.

Loopback staging validates synthetic submissions without sending messages, writing contacts or loading the production Turnstile key. Remote staging is unindexed and does not accept submissions.

## Supabase events

Both Worker environments use the hosted ThirdSpaece project via `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `wrangler.json`. No local database or Docker setup is needed. For a new hosted project, apply all SQL files in `supabase/migrations` in order through the Supabase SQL Editor and update both variables for the intended environment. Apply the event_save_version migration before rolling out draft autosave. It preserves the original save function for older clients. Apply the scheduled_event_publication migration before enabling scheduling. Apply the event_expectations migration before deploying the event feed that selects `whatToExpect`.

### Administrator access

Visit [the local admin portal](http://127.0.0.1:5173/admin) directly. Protected pages redirect to `/admin/login` and return to the requested page after sign-in. Bookmark `/admin/events`, `/admin/events/new`, `/admin/events/archived`, `/admin/hosts`, `/admin/vendors`, `/admin/venues` or `/admin/speakers`. Existing event editors use `/admin/events/:id/edit` and `/admin/events/:id/duplicate`. Public navigation and the sitemap omit this page. Local admin edits affect the same hosted data as production. Remote staging rejects admin writes.

The initial administrator is `operations@thirdspaece.com`. The password lives in Supabase Auth. For a fresh project, create and confirm the account in [Supabase Auth](https://supabase.com/dashboard/project/dneoxwjdlfpdiermrkhl/auth/users), then run `supabase/authorize-admin.sql` once in that project's SQL Editor. Only UIDs listed in `public.event_admins` have access. Remove the membership to revoke access. Recreating a deleted Auth account requires a new grant.

Sign in with email and password, then scan the QR code in an authenticator app and enter its six-digit code. The manual setup key works if you cannot scan. Finish within five minutes or restart sign-in. Future sign-ins require a fresh code. The portal uses HttpOnly cookies and checks admin membership and Supabase MFA assurance on each protected request. If the session expires during editing, sign in again in the dialog to keep unsaved work.

For rollout, apply the admin_assurance migration first. Verify enrollment in the updated portal for every existing admin before applying require_admin_mfa. The latter restricts direct database and private Storage access through the membership policy. Older password-only clients lose access at that point.

Manage passwords and lost devices manually in Supabase Auth. For a lost device, verify identity independently, revoke sessions and remove the lost factor before supervising re-enrollment. Remove membership immediately if compromise is suspected. Previously issued access tokens may remain valid until expiry.

### Managing events

- New and draft events save privately 1.5 seconds after edits. Done saves pending edits before leaving. Preview switches between mobile and desktop layouts. To publish, enter a title, description, location, start and end. Use Schedule to publish automatically before the event starts in the selected time zone. Valid edits autosave until publication. If an edit fails, the last saved version goes live. Scheduled events can be rescheduled, published immediately or returned to drafts. Live edits require Save changes. Dates use the selected time zone. For all-day events, choose the last day to include. Ongoing events stay upcoming until they end. What to Expect is optional public text for upcoming events (5,000 characters maximum). Keep private addresses out of it. Registration accepts an optional HTTPS link and can be closed manually.
- Create hosts, vendors, speakers and venues in their directories or while editing an event. Editing a shared record updates all its events, including past ones. Detach it from every event before deleting it. Duplicating a sample creates an independent event once saved, with the same directory links.
- Use a saved venue or enter a custom address. Hiding the location stores the address privately and shows only the public label, with no directions. Review descriptions, linked names and images for anything else that reveals the venue. Only published listings are publicly readable.
- Add agenda activities in minutes from the start. Reminders are display alerts in downloaded `.ics` files. Google and Outlook web links use the recipient's calendar settings. The site sends no reminder messages.
- Choose a site photo or upload a JPEG, PNG or WebP up to 5 MB. The first upload creates the private `event-media` Storage bucket. A file is publicly readable only while referenced by a live or past public event. Removing a reference keeps the file in Storage.

### Archived events

Once an event ends, including an unpublished draft, archive it before deleting it. Archived events are read-only and hidden from public pages and active lists. **Archived Events** lets admins view the record, restore its previous publication status or permanently delete it. Shared directory links remain attached and reflect subsequent directory edits. Reseeding still replaces sample events, including archived samples. The reset command also removes archived real events.

### Seed commands

Create a gitignored `.env` at the project root with `SUPABASE_SECRET_KEY` from the project's API Keys settings (a server-only `sb_secret_…` key). Never give this key to the Worker or browser. The scripts use the staging project URL by default. To target another hosted project, set `SUPABASE_URL` in the same file and use its matching secret key.

- `npm run seed` replaces the sample rows and keeps real events. Dates are recalculated in America/New_York for four upcoming and eight past events.
- `npm run seed:reset` prompts for `RESET` before **deleting every event, including drafts and real events**, and inserting the samples. Check the displayed project URL first. Both modes rebuild sample links and preserve reusable directory records, admin accounts and uploaded files.

Each command calls the restricted `seed_events` function in a single transaction. If insertion fails, the deletion rolls back. Every sample description begins with `SAMPLE`. Sample registration links point to the Luma homepage. Remove samples before publishing if you only want real events on the site.

## Verification

```sh
npx playwright install chromium firefox webkit
npm run test:all
npm run smoke:local
```

`test:all` runs TypeScript checks, Vitest, a production build and Playwright. Browser tests use an isolated HTTP fixture for Supabase Auth, data and media. They start a local Worker on port 18789 and use Chromium, Firefox, WebKit, Pixel 7 and iPhone 13 profiles. The smoke command checks a running preview on port 8787. For a deployment simulation use `npm run build` and `npx wrangler deploy --env production --dry-run`.

## Content and design

- `src/content/site.json` contains the business email, canonical domain, social profiles keyed by icon name (with `label`, `handle` and `url`), public Luma calendar link and public Turnstile key. Leave unverified links empty.
- `src/content/community.ts` holds photo descriptions, hero titles, values, audiences, gallery selections and FAQs. `src/shared/pages.ts` defines public page metadata. Keep publication claims and contact information current.
- Event records can include a summary, photo key from `src/content/community.ts`, hosts, vendors, speakers, agenda and recap. See `scripts/sample-events.mjs` for the JSON shapes. Agenda entries use minutes from the start, a label and an optional description.
- `public` contains website copies of the supplied assets. The SVG exports have duplicate XML attributes removed. The photos are responsive WebP files. The Amenti files require confirmation of web use before publishing. Inter Tight includes its OFL license.

## Production checklist

1. Verify Amenti webfont rights and approve the photography, privacy and terms copy. Confirm control of `thirdspaece.com`, working inbound mail at `hello@thirdspaece.com` and the sender and recipient in `wrangler.json`.
2. Verify the sender domain in Resend. Use a sending key and disable click tracking so confirmation URL fragments survive. The production `MAILCHIMP_AUDIENCE_ID` points to the Third Spæce audience. Confirm that email alone is sufficient and store the full Mailchimp key including its server suffix as a Worker secret.
   - The `Third Spæce Events` tag already exists. After upgrading Mailchimp and before launch, activate a “Tag added” flow for that tag with repeat entry off. Send immediately with subject **Welcome to Third Spæce!** and body “You're on the list! We'll keep you updated on upcoming coffee meetups, workshops, and community gatherings. See you at the next one. — Third Spæce”
   - Link **Unsubscribe** to `*|UNSUB|*` in the welcome email and all future campaigns. Keep the standard footer and target event announcements to subscribed contacts with that tag. Unsubscribing stops all marketing in this audience. Existing Resend contacts stay separate. Luma registrations remain separate.
3. Configure a managed Turnstile widget for the production domain and add the public site key. Store secrets directly in Cloudflare using Wrangler. Generate a fresh 32-byte base64 confirmation key, for example with `openssl rand -base64 32`. Rotating this key invalidates outstanding confirmation links.
4. Check production Supabase settings, event dates, venue visibility and registration links. The optional public Luma calendar link in `calendarUrl` is only a navigation fallback.
5. Optionally set `THIRD_SPAECE_ANALYTICS_TOKEN` to the public Cloudflare Web Analytics beacon token in the build environment. Previews, confirmation and error pages exclude the beacon.

```sh
npx wrangler secret put MAILCHIMP_API_KEY --env production
npx wrangler secret put RESEND_API_KEY --env production
npx wrangler secret put TURNSTILE_SECRET_KEY --env production
npx wrangler secret put CONFIRMATION_KEY --env production
```

`npm run deploy` builds, checks launch settings and secret names, then deploys the production environment. Keep `THIRD_SPAECE_LAUNCH_VERIFIED` unset until the production checklist is approved. Set it to `1` in the release environment once verified. The script cannot verify mailbox delivery or usage rights itself. Use an authenticated Cloudflare environment with access to the Worker and domain.

After release, verify the www redirect, `/api/health`, sitemap, direct page navigation, calendar links and analytics. Use a controlled test mailbox to confirm that an inquiry produces a team email and receipt, signup requires explicit confirmation, one tagged contact receives one welcome email even after a repeat confirmation, and its unsubscribe link prevents further announcements. Review Worker failures and Resend delivery status without logging form contents.
