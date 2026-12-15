# Third Spæce

A SolidJS and Tailwind CSS 4 site served by one Hono Worker. Vite prerenders the HTML, then Solid hydrates it in the browser. The Worker serves the assets and handles Luma, Turnstile and Resend. There is no database.

## Local preview

Use Node.js 22.13 or newer and npm. From this directory run

```sh
npm ci
npm run build:preview
npm run dev:worker
```

Open [the preview](http://127.0.0.1:8787). Run `npm run dev` in a second terminal for Vite hot reload on port 5173. It proxies `/api` to the local Worker. Rebuild the preview to review prerendered changes on port 8787.

Loopback staging validates synthetic submissions without sending messages, writing contacts or loading the production Turnstile key. Sample events are generated only in `dist/preview/client`. A real calendar can be previewed with `LUMA_ICAL_URL` in `.dev.vars.staging` and the public link in `src/content/site.json`. Never supply a personal calendar feed. Remote staging is unindexed and does not accept submissions.

## Verification

```sh
npx playwright install chromium firefox webkit
npm run test:all
npm run smoke:local
```

`test:all` runs TypeScript checks, Vitest, a production build and Playwright. Browser tests start a local Worker on port 18789 and use Chromium, Firefox, WebKit, Pixel 7 and iPhone 13 profiles. The smoke command checks a running preview on port 8787. For a deployment simulation use `npm run build` and `npx wrangler deploy --env production --dry-run`.

## Content and design

- `src/content/site.json` contains the business email, canonical domain, verified social links (objects with `label` and `url`), public Luma calendar link and public Turnstile key. Leave unverified links empty.
- `src/content/community.ts` holds photo descriptions, audiences, event highlights and FAQs. `src/shared/pages.ts` defines public page metadata. Keep publication claims and contact information current.
- The Worker passes optional event summary, photo, hosts, vendors, speakers, agenda, recap and registration status through the shared `Listing` type. Upcoming events with a Luma link accept registration unless `registrationClosed` is true. The feed alone does not supply speaker or organization data. Missing sections stay hidden.
- Local event previews use fictional profiles, portraits framed from community photos, and platform homepage links. The sample Luma buttons do not register anyone. Open `/events/sample-upcoming-1` for open registration, `/events/sample-upcoming-4` for closed registration, or `/events/sample-past-1` for a recap.
- `public` contains website copies of the supplied assets. The SVG exports have duplicate XML attributes removed. The photos are responsive WebP files. The Amenti files require confirmation of web use before publishing. Inter Tight includes its OFL license.

## Production checklist

1. Verify Amenti webfont rights and approve the photography, privacy and terms copy. Confirm control of `thirdspaece.com`, working inbound mail at `hello@thirdspaece.com` and the sender and recipient in `wrangler.json`.
2. Verify the sender domain in Resend. Use a Third Spæce account or team key with email and Contacts access. Disable click tracking so confirmation URL fragments survive. Create a Third Spæce Events segment and set `RESEND_SEGMENT_ID` in production variables. Send announcements as Broadcasts to that segment with an unsubscribe link. Luma registrations remain separate.
3. Configure a managed Turnstile widget for the production domain and add the public site key. Store secrets directly in Cloudflare using Wrangler. Generate a fresh 32-byte base64 confirmation key, for example with `openssl rand -base64 32`. Rotating this key invalidates outstanding confirmation links.
4. Optionally configure a public Luma calendar. Copy its HTTPS public page into `calendarUrl` and its public Add iCal Subscription link into the `LUMA_ICAL_URL` Worker secret. Leave both unset to show the signup invitation until launch events are ready. Verify dates, venue visibility and registration links against the real calendar. Successful feeds are cached for 15 minutes.
5. Optionally set `THIRD_SPAECE_ANALYTICS_TOKEN` to the public Cloudflare Web Analytics beacon token in the build environment. Previews, confirmation and error pages exclude the beacon.

```sh
npx wrangler secret put RESEND_API_KEY --env production
npx wrangler secret put TURNSTILE_SECRET_KEY --env production
npx wrangler secret put CONFIRMATION_KEY --env production
# Only when the calendar is ready
npx wrangler secret put LUMA_ICAL_URL --env production
```

`npm run deploy` builds, checks launch settings and secret names, then deploys the production environment. Keep `THIRD_SPAECE_LAUNCH_VERIFIED` unset until the production checklist is approved. Set it to `1` in the release environment once verified. The script cannot verify mailbox delivery or usage rights itself. Use an authenticated Cloudflare environment with access to the Worker and domain.

After release, verify the www redirect, `/api/health`, sitemap, direct page navigation, calendar links and analytics. Use a controlled test mailbox to confirm that an inquiry produces a team email and receipt, signup requires explicit confirmation, and unsubscribing prevents further announcements. Review Worker failures and Resend delivery status without logging form contents.
