import { adminRoutes } from './admin';
import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import site from '../content/site.json';
import { emailAddress, isToken, readInquiry } from '../shared/forms';
import { calendarFile } from './calendar';
import { eventFeed } from './events';
import { readToken } from './confirm';
import { joinAudience, mailchimpServer } from './mailchimp';
import { sendConfirmation, sendInquiry } from './resend';
import type { Env } from './env';

const offline = { message: 'We couldn’t confirm your request. Try again or email ' + site.email + '.' };

export function createApi(env: Env) {
  // Workers cannot run plugin timeout timers during module initialization.
  const app = Fastify({ bodyLimit: 16384, pluginTimeout: 0 });
  const isLocal = (req: FastifyRequest) => env.ENVIRONMENT === 'staging' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname);

  app.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
  });
  app.get('/api/health', async () => ({ ok: true }));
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
      .send(calendarFile(feed.events[0]));
  });

  function guard(action: 'inquiries' | 'subscribe' | 'confirm') {
    return async (req: FastifyRequest, reply: FastifyReply) => {
      const local = isLocal(req);
      const url = new URL(local ? 'http://' + req.host : site.url);
      const origins = local ? [url.origin, 'http://127.0.0.1:5173', 'http://localhost:5173'] : [site.url];
      if (!origins.includes(req.headers.origin || '')) return reply.code(403).send({ message: 'Please submit from the Third Spæce website.' });
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return reply.code(415).send({ message: 'Expected a JSON request.' });
      }
      if (!local) {
        if (env.ENVIRONMENT !== 'production' || !site.turnstileSiteKey || !env.TURNSTILE_SECRET_KEY ||
          !env.RATE_LIMITER || !env.EMAIL_FROM || !env.RESEND_API_KEY ||
          (action === 'inquiries' ? !env.LEAD_EMAIL : !env.CONFIRMATION_KEY || !env.MAILCHIMP_AUDIENCE_ID || !mailchimpServer(env))) {
          return reply.code(503).send(offline);
        }
        const ip = req.headers['cf-connecting-ip'] || 'unknown';
        if (!(await env.RATE_LIMITER.limit({ key: action + ':' + ip })).success) {
          reply.header('Retry-After', '60');
          return reply.code(429).send({ message: 'Please wait a minute and try again.' });
        }
      }
      const data = req.body as Record<string, unknown>;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return reply.code(400).send({ message: 'Check your form details.' });
      if (data.website) return reply.code(202).send({ accepted: true, preview: local });
      if (!local) {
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
    if (!inquiry || typeof input.key !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(input.key)) {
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
