import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import site from '../content/site.json';
import { eventPageFromFeed, type EventPageData, type Feed } from '../shared/events';
import { emailAddress, isToken, readInquiry } from '../shared/forms';
import { calendarFile, loadEvents } from './calendar';
import { readToken } from './confirm';
import { joinSegment, sendConfirmation, sendInquiry } from './resend';
import type { Env } from './env';

type Worker = { Bindings: Env; Variables: { local: boolean; input: Record<string, unknown> } };
const app = new Hono<Worker>();
const offline = { message: 'We couldn’t confirm your request. Try again or email ' + site.email + '.' };
const loopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  const production = c.env.ENVIRONMENT === 'production';
  if (production && url.origin !== site.url) {
    return c.redirect(site.url + url.pathname + url.search, 308);
  }
  c.set('local', !production && c.env.ENVIRONMENT === 'staging' && loopback(url));
  await next();
  if (!production) c.header('X-Robots-Tag', 'noindex, nofollow');
  if (url.pathname.startsWith('/api/')) {
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  }
});

app.get('/api/health', c => c.json({ ok: true }));
app.on('GET', ['/partners', '/partners/'], c => c.redirect('/contact' + new URL(c.req.url).search, 308));
async function eventFeed(c: Context<Worker>, includePast: boolean): Promise<Feed> {
  const empty = includePast ? { events: [], pastEvents: [] } : { events: [] };
  if (c.get('local') && !c.env.LUMA_ICAL_URL) {
    const demo = await c.env.ASSETS.fetch(new URL('/preview-events.json', c.req.url));
    if (demo.ok) {
      const data = await demo.json<Feed>();
      return { ...data, pastEvents: includePast ? data.pastEvents : undefined, preview: true };
    }
  }
  if (!c.env.LUMA_ICAL_URL) return empty;
  try {
    return await loadEvents(c.env.LUMA_ICAL_URL, await caches.open('public-calendar'), includePast);
  } catch {
    return { ...empty, unavailable: true };
  }
}

app.get('/api/events', async c => {
  const feed = await eventFeed(c, c.req.query('include') === 'past');
  return c.json(feed, feed.unavailable ? 503 : 200);
});

app.get('/api/events/:id/calendar.ics', async c => {
  const feed = await eventFeed(c, false);
  if (feed.unavailable) return c.text('Calendar unavailable', 503);
  const event = feed.events.find(item => item.id === c.req.param('id'));
  if (!event) return c.notFound();
  return new Response(calendarFile(event), { headers: {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'attachment; filename="third-spaece.ics"',
    'Cache-Control': 'no-store',
  } });
});

app.get('/event-detail', c => c.redirect('/events', 302));

app.get('/events/:id', async c => {
  const id = c.req.param('id');
  const allowed = /^[a-f0-9]{32}$/.test(id) || (c.get('local') && /^sample-(upcoming|past)-[1-9][0-9]*$/.test(id));
  const page: EventPageData = allowed ? eventPageFromFeed(await eventFeed(c, true), id) : { status: 'missing' };

  const shell = await c.env.ASSETS.fetch(new URL('/event-detail', c.req.url));
  if (!shell.ok) return new Response('Event page unavailable.', { status: 503 });
  const headers = new Headers(shell.headers);
  headers.set('Cache-Control', 'no-store');
  headers.delete('Content-Length');
  headers.delete('ETag');
  headers.delete('Last-Modified');

  const status = page.status === 'ready' ? 200 : page.status === 'missing' ? 404 : 503;
  const title = (page.status === 'ready' ? page.event.title : page.status === 'missing' ? 'Event Not Found' : 'Event Unavailable') + ' | Third Spæce';
  const canonical = new URL(c.req.path, site.url).href;
  const data = JSON.stringify(page).replaceAll('<', '\\u003c');
  return new HTMLRewriter()
    .on('#event-page-data', { element: element => { element.setInnerContent(data, { html: true }); } })
    .on('title', { element: element => { element.setInnerContent(title); } })
    .on('meta[property="og:title"]', { element: element => { element.setAttribute('content', title); } })
    .on('link[rel="canonical"]', { element: element => { element.setAttribute('href', canonical); } })
    .on('meta[property="og:url"]', { element: element => { element.setAttribute('content', canonical); } })
    .on('meta[name="robots"]', { element: element => {
      if (page.status === 'ready' && c.env.ENVIRONMENT === 'production') element.remove();
    } })
    .transform(new Response(shell.body, { status, headers }));
});

const limit = bodyLimit({ maxSize: 16384, onError: c => c.json({ message: 'Your request is too large.' }, 413) });

function guard(action: 'inquiries' | 'subscribe' | 'confirm') {
  return createMiddleware<Worker>(async (c, next) => {
    const env = c.env;
    const url = new URL(c.req.url);
    const local = c.get('local');
    const origins = local ? [url.origin, 'http://127.0.0.1:5173', 'http://localhost:5173'] : [site.url];
    if (!origins.includes(c.req.header('Origin') || '')) return c.json({ message: 'Please submit from the Third Spæce website.' }, 403);
    if (c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return c.json({ message: 'Expected a JSON request.' }, 415);
    }
    if (!local) {
      if (env.ENVIRONMENT !== 'production' || !site.turnstileSiteKey || !env.TURNSTILE_SECRET_KEY ||
        !env.RATE_LIMITER || !env.EMAIL_FROM || !env.RESEND_API_KEY ||
        (action === 'inquiries' ? !env.LEAD_EMAIL : !env.CONFIRMATION_KEY || !env.RESEND_SEGMENT_ID)) {
        return c.json(offline, 503);
      }
      const ip = c.req.header('CF-Connecting-IP') || 'unknown';
      if (!(await env.RATE_LIMITER.limit({ key: action + ':' + ip })).success) {
        c.header('Retry-After', '60');
        return c.json({ message: 'Please wait a minute and try again.' }, 429);
      }
    }
    const data = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return c.json({ message: 'Check your form details.' }, 400);
    if (data.website) return c.json({ accepted: true, preview: local }, 202);
    if (!local) {
      const retry = { message: 'Please complete verification again.' };
      if (typeof data.token !== 'string' || !data.token || data.token.length > 2048) return c.json(retry, 403);
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: data.token }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return c.json(offline, 503);
      const verified = await response.json<{ success: boolean; hostname: string; action: string }>();
      if (verified.success !== true || verified.hostname !== url.hostname || verified.action !== action) return c.json(retry, 403);
    }
    c.set('input', data);
    await next();
  });
}

app.post('/api/inquiries', limit, guard('inquiries'), async c => {
  const input = c.get('input');
  const inquiry = readInquiry(input);
  if (!inquiry || typeof input.key !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(input.key)) {
    return c.json({ message: 'Please check your name, email, topic and message.' }, 400);
  }
  if (!c.get('local')) await sendInquiry(c.env, inquiry, input.key);
  return c.json({ accepted: true, preview: c.get('local') }, 202);
});

app.post('/api/subscribe', limit, guard('subscribe'), async c => {
  const email = emailAddress(c.get('input').email);
  if (!email) return c.json({ message: 'Enter a valid email address.' }, 400);
  if (!c.get('local')) await sendConfirmation(c.env, email);
  return c.json({ accepted: true, preview: c.get('local') }, 202);
});

app.post('/api/subscribe/confirm', limit, guard('confirm'), async c => {
  const token = c.get('input').confirmation;
  if (!isToken(token)) return c.json({ message: 'Invalid link.' }, 410);
  if (c.get('local')) return c.json({ accepted: true, preview: true });
  const email = await readToken(token, c.env.CONFIRMATION_KEY!);
  if (!email) return c.json({ message: 'Invalid or expired link.' }, 410);
  const result = await joinSegment(c.env, email);
  return c.json({ accepted: true, unsubscribed: result === 'unsubscribed' });
});

app.all('/api/*', c => c.json({ message: 'Unknown endpoint.' }, 404));
app.all('*', c => c.env.ASSETS.fetch(c.req.raw));
app.onError((error, c) => {
  console.error(JSON.stringify({ event: 'request_failed', name: error.name }));
  return c.json(offline, 503);
});
export default app;
