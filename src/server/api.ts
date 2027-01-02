import { adminRoutes } from './admin';
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyReply } from 'fastify';
import site from '../content/site.json';
import { emailAddress, isToken, isUuid, isWalkInCode, readInquiry, readWalkIn } from '../shared/forms';
import { calendarFile } from './calendar';
import { eventFeed, personEvents } from './events';
import { readToken } from './confirm';
import { joinAudience, mailchimpServer } from './mailchimp';
import { sendConfirmation, sendInquiry } from './resend';
import { findWalkIns, pickWalkIn, registerWalkIn, walkInDoor, walkInState } from './walkIns';
import { withoutLiveServices, type Env } from './env';

const offline = { message: 'We couldn’t confirm your request. Try again or email ' + site.email + '.' };

/** `setup` adds hooks that cover every route, so it runs before they are made. The Check-In app uses it. */
export function createApi(bindings: Env, setup?: (app: FastifyInstance) => void) {
  const env = withoutLiveServices(bindings);
  // Workers cannot run plugin timeout timers during module initialization.
  const app = Fastify({ bodyLimit: 16384, pluginTimeout: 0 });
  setup?.(app);
  const isLocal = (req: FastifyRequest) => env.ENVIRONMENT === 'staging' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname);

  app.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
  });
  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/home-photos', async (_, reply) => {
    const res = await fetch(env.SUPABASE_URL + '/rest/v1/home_photos?select=src,alt,caption&limit=10', {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return reply.code(503).send([]);
    return res.json();
  });
  app.get<{ Querystring: { name?: unknown } }>('/api/people/events', async (req, reply) => {
    const { name } = req.query;
    if (typeof name !== 'string' || !name.trim() || name.length > 180) return reply.code(400).send({ message: 'Enter a name.' });
    try { return await personEvents(env, name); }
    catch { return reply.code(503).send({ message: 'Past events are unavailable right now.' }); }
  });
  app.get<{ Params: { id: string } }>('/api/events/:id', async (req, reply) => {
    const feed = await eventFeed(env, true, req.params.id);
    return reply.code(feed.unavailable ? 503 : 200).send(feed);
  });
  app.get<{ Querystring: { include?: string } }>('/api/events', async (req, reply) => {
    const feed = await eventFeed(env, req.query.include === 'past');
    return reply.code(feed.unavailable ? 503 : 200).send(feed);
  });
  app.get<{ Params: { id: string } }>('/api/events/:id/calendar.ics', async (req, reply) => {
    const feed = await eventFeed(env, false, req.params.id);
    if (feed.unavailable) return reply.code(503).send('Calendar unavailable');
    if (!feed.events.length) return reply.callNotFound();
    return reply.type('text/calendar; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="third-spaece.ics"')
      .send(calendarFile(feed.events[0], isLocal(req) ? req.protocol + '://' + req.host : site.url));
  });

  function guard(action: 'inquiries' | 'subscribe' | 'confirm' | 'check-in', verify = true) {
    return async (req: FastifyRequest, reply: FastifyReply) => {
      const local = isLocal(req);
      const url = new URL(local ? 'http://' + req.host : site.url);
      const origins = local ? [url.origin, 'http://127.0.0.1:5173', 'http://localhost:5173'] : [site.url];
      if (!origins.includes(req.headers.origin || '')) return reply.code(403).send({ message: 'Please submit from the Third Spæce website.' });
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return reply.code(415).send({ message: 'Expected a JSON request.' });
      }
      if (!local) {
        const limiter = action === 'check-in' ? env.DOOR_LIMITER : env.RATE_LIMITER;
        if (env.ENVIRONMENT === 'staging' || !site.turnstileSiteKey || !env.TURNSTILE_SECRET_KEY ||
          !limiter || !(action === 'check-in' ? env.LUMA_API_KEY : env.RESEND_API_KEY) ||
          (['subscribe', 'confirm'].includes(action) && (!env.CONFIRMATION_KEY || !env.MAILCHIMP_AUDIENCE_ID || !mailchimpServer(env)))) {
          return reply.code(503).send(offline);
        }
        const ip = req.headers['cf-connecting-ip'] || 'unknown';
        if (!(await limiter.limit({ key: action + ':' + ip })).success) {
          reply.header('Retry-After', '60');
          return reply.code(429).send({ message: 'Please wait a minute and try again.' });
        }
      }
      const data = req.body as Record<string, unknown>;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return reply.code(400).send({ message: 'Check your form details.' });
      if (data.website) return reply.code(202).send({ accepted: true, preview: local });
      if (!local && verify) {
        const retry = { message: 'Please complete verification again.' };
        if (typeof data.token !== 'string' || !data.token || data.token.length > 2048) return reply.code(403).send(retry);
        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: data.token }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return reply.code(503).send(offline);
        const verified = await response.json<{ success: boolean; hostname: string; action: string }>();
        if (verified.success !== true || verified.hostname !== url.hostname || verified.action !== action) return reply.code(403).send(retry);
      }
    };
  }

  app.post('/api/inquiries', { preHandler: guard('inquiries') }, async (req, reply) => {
    const input = (req.body as Record<string, unknown>);
    const inquiry = readInquiry(input);
    if (!inquiry || !isUuid(input.key)) {
      return reply.code(400).send({ message: 'Please check your name, email, topic and message.' });
    }
    if (!isLocal(req)) await sendInquiry(env, inquiry, input.key);
    return reply.code(202).send({ accepted: true, preview: isLocal(req) });
  });

  app.post('/api/subscribe', { preHandler: guard('subscribe') }, async (req, reply) => {
    const email = emailAddress((req.body as Record<string, unknown>).email);
    if (!email) return reply.code(400).send({ message: 'Enter a valid email address.' });
    if (!isLocal(req)) await sendConfirmation(env, email);
    return reply.code(202).send({ accepted: true, preview: isLocal(req) });
  });

  app.post('/api/subscribe/confirm', { preHandler: guard('confirm') }, async (req, reply) => {
    const token = (req.body as Record<string, unknown>).confirmation;
    if (!isToken(token)) return reply.code(410).send({ message: 'Invalid link.' });
    if (isLocal(req)) return reply.send({ accepted: true, preview: true });
    const email = await readToken(token, env.CONFIRMATION_KEY!);
    if (!email) return reply.code(410).send({ message: 'Invalid or expired link.' });
    const result = await joinAudience(env, email);
    return reply.send({ accepted: true, unsubscribed: result === 'unsubscribed' });
  });

  // Walk-ins. The code from an event's QR link opens its page, where a guest can find themselves or sign up, and nothing else.
  const gone = { message: 'This check-in link isn’t valid. Ask our team at the door for help.' };
  app.get<{ Params: { code: string } }>('/api/check-in/:code', async (req, reply) => {
    const door = isWalkInCode(req.params.code) ? await walkInDoor(env, req.params.code) : null;
    return door ? { title: door.title, open: door.open } : reply.code(404).send(gone);
  });
  app.post('/api/check-in', { preHandler: guard('check-in') }, async (req, reply) => {
    const input = req.body as Record<string, unknown>;
    const walkIn = readWalkIn(input);
    if (!walkIn || !isUuid(input.id) || !isWalkInCode(input.code)) return reply.code(400).send({ message: 'Check your name and email address.' });
    if (isLocal(req)) return reply.code(202).send({ accepted: true, preview: true });
    const refusal = await registerWalkIn(env, input.code, input.id, walkIn);
    return refusal ? reply.code(409).send({ message: refusal }) : reply.code(202).send({ accepted: true });
  });
  app.post('/api/check-in/search', { preHandler: guard('check-in') }, async (req, reply) => {
    const { code, query } = req.body as Record<string, unknown>;
    const text = typeof query === 'string' ? query.trim() : '';
    if (!isWalkInCode(code) || text.length < 2 || text.length > 254) return reply.code(400).send({ message: 'Enter at least two letters of your name, or your email address.' });
    if (isLocal(req)) return { accepted: true, preview: true };
    const found = await findWalkIns(env, code, text);
    return 'refusal' in found ? reply.code(409).send({ message: found.refusal }) : { accepted: true, ...found };
  });
  // No verification here. Each result of a verified search can be used once.
  app.post('/api/check-in/pick', { preHandler: guard('check-in', false) }, async (req, reply) => {
    const { code, ref } = req.body as Record<string, unknown>;
    if (!isWalkInCode(code) || typeof ref !== 'string' || ref.length > 1000) return reply.code(400).send({ message: 'Search for your name again.' });
    if (isLocal(req)) return reply.code(202).send({ accepted: true, preview: true });
    const refusal = await pickWalkIn(env, code, ref);
    return refusal ? reply.code(409).send({ message: refusal }) : reply.code(202).send({ accepted: true });
  });
  app.get<{ Params: { id: string } }>('/api/check-in/status/:id', async (req, reply) => {
    const state = isUuid(req.params.id) ? await walkInState(env, req.params.id) : null;
    return state ? { state } : reply.code(404).send({ message: 'This check-in is no longer available.' });
  });

  adminRoutes(app, env);
  app.setNotFoundHandler((_, reply) => reply.code(404).send({ message: 'Unknown endpoint.' }));
  app.setErrorHandler((error: Error & { statusCode?: number }, _, reply) => {
    if (error.statusCode && [400, 413, 415].includes(error.statusCode)) {
      return reply.code(error.statusCode).send({ message: error.statusCode === 413 ? 'Your request is too large.' : 'Expected a valid JSON request.' });
    }
    console.error(JSON.stringify({ event: 'request_failed', name: error.name }));
    return reply.code(503).send(offline);
  });
  return app;
}
