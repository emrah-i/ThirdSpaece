# Test report

Full run on December 26, 2026, and the live portal on December 27, following [TESTING.md](TESTING.md). Nothing was committed or deployed, and the tests didn’t change the live database. Afterwards, `20261229120000_attendance_name_match.sql` was applied to it with your approval, so Sync from Luma can match a guest you added by hand without an email to the same person on Luma.

## Result

| Check | Result |
| --- | --- |
| TypeScript and production build | Pass |
| API, permissions, database rules and styles (Vitest) | 366 passed, 26 not applicable |
| Browser tests on Chromium, Firefox, WebKit, Pixel 7, iPhone 13 and iPad | 543 passed, 33 not applicable |
| Live public data (`npm run check:data`) | 9 upcoming and 11 past events, 12 images and 20 event pages, no problems |
| Live event pages opened at 1440, 810 and 390px | 22 pages, no missing images, sideways scrolling or errors |
| Read-only database checks | No missing details, broken images, hidden venues or bad featured events |
| Live admin portal, view only | Pass. No broken images, sideways scrolling or unexpected errors, and nothing was saved |

Before any change, 479 browser runs passed and 6 failed. Those 6 came from two tests that were out of date or too fast, described below.

### Live portal

Opened with your sign-in at 1440, 390 and 810px. Apart from signing in, every request only read data.

- All 27 active and 4 archived events open in their preview. One was also checked in every preview view, on desktop and mobile.
- Each status filter shows the right events, and the dashboard counts match the lists.
- All 58 hosts, vendors, collaborators, venues and speakers open in their dialogs.
- One event editor, one template editor, one attendance roster with its Edit and Name Tag dialogs, the QR code, and People and Roles all display correctly.
- Subscribers and Social Media only show that their keys are missing on this computer, so their live data wasn’t checked.

## Needs your attention

1. **The contact and newsletter forms won’t work in production.** `turnstileSiteKey` in `src/content/site.json` is empty, so both endpoints answer 503. `npm run deploy` refuses to release without the key, but an automatic Cloudflare Git build skips that check.
2. **Leaked password protection is off in Supabase.** Turning it on rejects passwords known from data breaches.

## Fixed

| Problem | Fix | File |
| --- | --- | --- |
| Three different reds and two greens for the same meaning | One `--danger` and one `--success` for the whole system | `src/styles.css`, `src/admin/admin.css`, `src/admin/social.css` |
| Event editor scrolled sideways on 320px phones | The poster’s buttons can stack, and the switch is tighter | `src/admin/admin.css` |
| Position and zoom sliders took their color from the visitor’s system, red on some Macs | Always the site’s blue | `src/admin/admin.css` |
| When a long name wrapped, its comma floated far to the right | The comma follows the last word | `src/components/EventDetails.tsx` |
| Attendance and Admin showed plain loading text and an unstyled Retry | The same skeleton and error as every other page | `src/admin/Attendance.tsx`, `src/admin/Access.tsx` |
| Add and Edit Attendee and all directory dialogs had no Cancel | Cancel comes first, as in the other dialogs | `src/admin/Attendance.tsx`, `src/admin/Fields.tsx` |
| Closing the Setup Link dialog lost the keyboard position | It returns to the person’s button | `src/admin/Access.tsx` |
| Titles in the Events list used a different font from the other lists | The same heading font everywhere | `src/admin/Admin.tsx` |
| A new template was titled Edit Template | New Template until its first save | `src/admin/EventEditor.tsx` |

Existing tests updated: the host list now always includes Third Spæce, the invalid field uses the shared red, and two tests no longer click or press keys faster than the page can respond.

## Your call

These work, but aren’t consistent or may not be what you want. Nothing was changed.

- Archive is red in the Subscribers row menu, but gray on the subscriber’s page and in the event menu.
- Location filters on the Events page are aligned right on phones, under a centered heading.
- If a browser blocks copying, Copy Link and Share Event show the browser’s own pop-up instead of a site dialog.
- Name Tag, Connected Accounts, Setup Link and Event QR Code have only the X, because there is nothing to cancel.
- Archived events are listed oldest first, while past events are listed newest first.
- The Viewer role says “Sees everything without making changes”, but it can’t open Subscribers or Social Media. Edit its description or its permissions.
- The live events are still samples. Many descriptions start with “SAMPLE —”.

## Not tested

- Real emails, Mailchimp contacts, Luma sync and social publishing. `TESTING.md` lists the steps for a controlled test.
- TikTok, Instagram, Facebook and LinkedIn pages. Their addresses match `site.json` on every page, but none was opened.
- The deployed site, physical devices and label printing.

## How the new tests were checked

Eight things were broken on purpose: a red, a page width, a page link, the social links, a skeleton, an error message, a Cancel button and an API route. The matching test caught each one except the page width, which exposed a gap in the responsive test. That is fixed, and it now catches it too. The image, layout shift, redirect and sitemap tests weren’t checked this way.
