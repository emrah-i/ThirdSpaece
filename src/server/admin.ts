import { Buffer } from 'node:buffer';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { directories, eventSchema, profiles } from '../shared/admin';
import { emailAddress } from '../shared/forms';
import site from '../content/site.json';
import type { Env } from './env';

const bucket = 'event-media';
const formats = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 5 * 1024 * 1024;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const readCookie = (cookie?: string) => cookie?.match(/(?:^|;\s*)ts_session=([\w.-]+)/)?.[1];
const access = (req: FastifyRequest) => readCookie(req.headers.cookie);
const invalid = { message: 'Check your email and password or contact the administrator.' };
const expired = { message: 'Sign in again to continue.' };
const directory = z.enum(directories);

const pending = (req: FastifyRequest) => req.headers.cookie?.match(/(?:^|;\s*)ts_mfa=([\w.-]+)/)?.[1];
type Factor = { id: string; status: string; factor_type: string; friendly_name?: string };
const verified = (f: Factor) => f.status === 'verified';

async function assurance(env: Env, token: string) {
  const response = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/admin_assurance', {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(15000),
    redirect: 'manual',
  });
  if (response.status === 401 || response.status === 403) return false;
  if (!response.ok) throw new Error('Membership unavailable');
  return response.json<unknown>();
}

export async function hasSession(env: Env, cookie?: string) {
  const token = readCookie(cookie);
  return !!token && (await assurance(env, token)) === 'aal2';
}

export function adminRoutes(app: FastifyInstance, env: Env) {
  const production = env.ENVIRONMENT === 'production';
  function request(path: string, token?: string, method = 'GET', data?: unknown, type = 'application/json') {
    return fetch(env.SUPABASE_URL + path, {
      method,
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(data !== undefined && { 'Content-Type': type }),
        ...(method !== 'GET' && path.startsWith('/rest/v1/') && { Prefer: 'return=representation' }),
      },
      body: data instanceof Uint8Array ? new Uint8Array(data) : JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
      redirect: 'manual',
    });
  }

  function cookie(token = '', seconds = 0, partial = false) {
    return (
      (partial ? 'ts_mfa=' : 'ts_session=') +
      token +
      (partial ? '; Path=/api/admin' : '; Path=/') +
      '; HttpOnly; SameSite=Strict; Max-Age=' +
      seconds +
      (production ? '; Secure' : '')
    );
  }

  // Storage policies restrict anonymous reads to files referenced by published events.
  app.get<{ Params: { file: string } }>('/api/media/:file', async (req, reply) => {
    const { file } = req.params;
    if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(file)) return reply.callNotFound();
    const path = '/storage/v1/object/authenticated/' + bucket + '/' + file;
    const token = (await hasSession(env, req.headers.cookie)) ? access(req) : undefined;
    let response = await request(path, token);
    if (token && response.status === 401) response = await request(path);
    const type = response.headers.get('content-type')?.split(';')[0] || '';
    if (!response.ok || !formats.includes(type)) return reply.callNotFound();
    return reply.type(type).send(new Uint8Array(await response.arrayBuffer()));
  });

  app.register(
    async (admin) => {
      admin.setErrorHandler((error, _, reply) => {
        if (error instanceof z.ZodError) {
          const issue = error.issues[0];
          return reply
            .code(400)
            .send({ message: [issue.path.join(' '), issue.message].filter(Boolean).join(' · ') });
        }
        if (error instanceof Error && 'statusCode' in error) {
          if (error.statusCode === 413) return reply.code(413).send({ message: 'The file or form is too large.' });
          if (error.statusCode === 400 || error.statusCode === 415)
            return reply.code(error.statusCode).send({ message: 'Invalid request format.' });
        }
        return reply.code(503).send({ message: 'Admin service unavailable. Try again.' });
      });
      admin.addHook('onRequest', async (req, reply) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          const local = !production && ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname);
          const origin = local ? 'http://' + req.host : site.url;
          if (req.headers.origin !== origin || (!production && !local))
            return reply.code(403).send({ message: 'Invalid origin.' });
        }
        if (req.routeOptions.config && 'publicAuth' in req.routeOptions.config) {
          if (
            production &&
            (!env.RATE_LIMITER ||
              !(await env.RATE_LIMITER.limit({ key: req.routeOptions.url + ':' + req.headers['cf-connecting-ip'] })).success)
          )
            return reply.code(429).send({ message: 'Wait a minute before trying again.' });
          return;
        }
        if (!(await hasSession(env, req.headers.cookie)))
          return reply.header('Set-Cookie', cookie()).code(401).send(expired);
      });

      const open = { config: { publicAuth: true } };
      admin.post('/login', open, async (req, reply) => {
        const { email, password } = z
          .strictObject({
            email: z.string(),
            password: z.string().min(1).max(1024),
          })
          .parse(req.body);
        const address = emailAddress(email);
        if (!address) return reply.code(400).send(invalid);
        const response = await request('/auth/v1/token?grant_type=password', undefined, 'POST', {
          email: address,
          password,
        });
        if (!response.ok) return reply.code(401).send(invalid);
        const { access_token, user } = await response.json<{ access_token: string; user: { factors?: Factor[] } }>();
        if (!access_token || (await assurance(env, access_token)) !== 'aal1') return reply.code(403).send(invalid);
        const enrolled = user.factors?.some(verified) ?? false;
        return reply.header('Set-Cookie', [cookie(), cookie(access_token, 300, true)]).send({ enrolled });
      });

      const mfa = {
        ...open,
        preHandler: async (req: FastifyRequest, reply: FastifyReply) => {
          const token = pending(req);
          if (!token || (await assurance(env, token)) !== 'aal1')
            return reply.header('Set-Cookie', cookie('', 0, true)).code(401).send(expired);
        },
      };
      const name = 'Third Spæce Admin';
      async function factors(token: string) {
        const res = await request('/auth/v1/user', token);
        if (!res.ok) throw new Error('Factors unavailable');
        return (await res.json<{ factors?: Factor[] }>()).factors ?? [];
      }
      admin.post('/mfa/enroll', mfa, async (req, reply) => {
        const token = pending(req)!;
        const list = await factors(token);
        if (list.some(verified)) return reply.code(409).send(expired);
        // Replace only an abandoned setup created by this portal.
        for (const f of list) {
          if (f.status === 'unverified' && f.factor_type === 'totp' && f.friendly_name === name) {
            const removed = await request('/auth/v1/factors/' + f.id, token, 'DELETE');
            if (!removed.ok) throw new Error('Could not restart setup');
          }
        }
        const res = await request('/auth/v1/factors', token, 'POST', {
          factor_type: 'totp', friendly_name: name, issuer: 'Third Spæce',
        });
        if (!res.ok) throw new Error('Enrollment unavailable');
        const { totp } = await res.json<{ totp: { qr_code: string; secret: string } }>();
        return { qr: totp.qr_code, secret: totp.secret };
      });
      async function activeFactor(token: string) {
        const list = await factors(token);
        const enrolled = list.some(verified);
        return list.find(f => f.factor_type === 'totp' &&
          (enrolled ? verified(f) : f.status === 'unverified' && f.friendly_name === name));
      }
      admin.post('/mfa/challenge', mfa, async (req, reply) => {
        const token = pending(req)!;
        const factor = await activeFactor(token);
        if (!factor) return reply.code(409).send(expired);
        const res = await request('/auth/v1/factors/' + factor.id + '/challenge', token, 'POST', {});
        if (!res.ok) throw new Error('Challenge unavailable');
        return { challenge: (await res.json<{ id: string }>()).id };
      });
      admin.post('/mfa/verify', mfa, async (req, reply) => {
        const { challenge, code } = z.strictObject({
          challenge: z.uuid(), code: z.string().regex(/^[0-9]{6}$/),
        }).parse(req.body);
        const token = pending(req)!;
        const factor = await activeFactor(token);
        if (!factor) return reply.code(409).send(expired);
        const res = await request('/auth/v1/factors/' + factor.id + '/verify', token, 'POST', {
          challenge_id: challenge, code,
        });
        if (!res.ok) return reply.code(400).send({ message: 'Invalid or expired code. Try a new code.' });
        const { access_token, expires_in } = await res.json<{ access_token: string; expires_in: number }>();
        if (!access_token || (await assurance(env, access_token)) !== 'aal2') return reply.code(403).send(expired);
        return reply.header('Set-Cookie', [cookie('', 0, true), cookie(access_token, expires_in)]).send({ ok: true });
      });
      admin.post('/logout', open, async (req, reply) => {
        reply.header('Set-Cookie', [cookie(), cookie('', 0, true)]);
        const token = access(req) || pending(req);
        if (token) await request('/auth/v1/logout?scope=local', token, 'POST');
        return { ok: true };
      });

      admin.get('/session', async () => ({ ok: true }));
      for (const action of ['archive', 'restore']) {
        admin.post<{ Params: { id: string } }>('/events/:id/' + action, async (req, reply) => {
          const { id } = req.params;
          if (!idPattern.test(id)) return reply.callNotFound();
          const archive = action === 'archive';
          const filter = archive ? 'is.null&end=lte.now' : 'not.is.null';
          const res = await request(
            '/rest/v1/events?id=eq.' + id + '&archived_at=' + filter + '&select=id',
            access(req),
            'PATCH',
            { archived_at: archive ? new Date().toISOString() : null }
          );
          if (res.status === 409) return reply.code(409).send({ message: 'Only ended events can be archived.' });
          if (!res.ok) throw new Error('Archive update failed');
          if (!(await res.json<unknown[]>()).length)
            return reply.code(409).send({ message: 'Event changed. Refresh the list.' });
          return { ok: true };
        });
      }
      admin.get('/workspace', async (req) => {
        const entries = await Promise.all(
          ['events', ...directories].map(async (key) => {
            const path = key === 'events' ? 'admin_events?select=*&order=id' : key + '?select=id,data&order=id';
            const rows: unknown[] = [];
            const limit = 500;
            for (;;) {
              const res = await request(
                '/rest/v1/' + path + '&limit=' + limit + '&offset=' + rows.length,
                access(req)
              );
              if (!res.ok) throw new Error('Read failed');
              const chunk = await res.json<unknown[]>();
              rows.push(...chunk);
              if (chunk.length < limit) return [key, rows];
            }
          })
        );
        return Object.fromEntries(entries);
      });
      admin.post('/events', { bodyLimit: 256 * 1024 }, async (req, reply) => {
        const item = eventSchema.parse(req.body);
        const { write_id = crypto.randomUUID(), from_schedule } = z.object({
          write_id: z.uuid().optional(), from_schedule: z.boolean().optional(),
        }).parse(req.body);
        const res = await request('/rest/v1/rpc/save_event_versioned', access(req), 'POST', { item: { ...item, from_schedule }, write_id });
        if (res.status === 409)
          return reply.code(409).send({ message: 'Event or directory changed. Reload before saving.' });
        if (!res.ok)
          return reply.code(400).send({ message: 'Could not save. Check the event details and linked records.' });
        return res.json<{ id: string; updated_at: string }>();
      });
      admin.post<{ Params: { kind: string } }>('/directory/:kind', async (req, reply) => {
        const kind = directory.parse(req.params.kind);
        const { id, data } = z.object({ id: z.uuid().optional(), data: profiles[kind] }).parse(req.body);
        const res = await request(
          '/rest/v1/' + kind + '?select=id,data' + (id ? '&id=eq.' + id : ''),
          access(req),
          id ? 'PATCH' : 'POST',
          { data }
        );
        if (!res.ok) return reply.code(400).send({ message: 'Could not save this record.' });
        const [record] = await res.json<unknown[]>();
        if (!record) return reply.code(404).send({ message: 'Record no longer exists.' });
        return record;
      });
      admin.delete<{ Params: { kind: string; id: string } }>('/:kind/:id', async (req, reply) => {
        const { kind, id } = req.params;
        if ((kind !== 'events' && !directory.safeParse(kind).success) || !idPattern.test(id))
          return reply.callNotFound();
        const eligible = kind === 'events' ? '&or=(archived_at.not.is.null,end.is.null,end.gt.now)' : '';
        const res = await request('/rest/v1/' + kind + '?id=eq.' + id + eligible + '&select=id', access(req), 'DELETE');
        if (kind === 'events' && res.status === 409)
          return reply.code(409).send({ message: 'Archive this past event before deleting it.' });
        if (res.status === 409)
          return reply.code(409).send({ message: 'Detach this record from its events first.' });
        if (!res.ok) throw new Error('Deletion failed');
        if (!(await res.json<unknown[]>()).length) {
          if (kind === 'events')
            return reply.code(409).send({ message: 'Refresh the list and archive ended events before deleting.' });
          return reply.code(404).send({ message: 'Record no longer exists.' });
        }
        return { ok: true };
      });

      admin.addContentTypeParser(formats, { parseAs: 'buffer', bodyLimit: maxBytes }, (_, body, done) =>
        done(null, body)
      );
      admin.post('/images', { bodyLimit: maxBytes }, async (req, reply) => {
        const file = req.body;
        if (!(file instanceof Uint8Array))
          return reply.code(400).send({ message: 'Choose a JPEG, PNG or WebP image.' });
        const head = Buffer.from(file.subarray(0, 12)).toString('hex');
        const format = head.startsWith('ffd8ff')
          ? 0
          : head.startsWith('89504e470d0a1a0a')
            ? 1
            : /^52494646.{8}57454250/.test(head)
              ? 2
              : -1;
        if (format < 0 || req.headers['content-type'] !== formats[format])
          return reply.code(400).send({ message: 'Invalid image format.' });
        const token = access(req);
        const info = await request('/storage/v1/bucket/' + bucket, token);
        if (!info.ok) {
          const created = await request('/storage/v1/bucket', token, 'POST', {
            id: bucket,
            name: bucket,
            public: false,
            file_size_limit: maxBytes,
            allowed_mime_types: formats,
          });
          if (!created.ok && created.status !== 409) throw new Error('Storage unavailable');
        }
        const key = crypto.randomUUID() + '.' + ['jpg', 'png', 'webp'][format];
        const res = await request(
          '/storage/v1/object/' + bucket + '/' + key,
          token,
          'POST',
          file,
          formats[format]
        );
        if (!res.ok) throw new Error('Upload failed');
        return { path: '/api/media/' + key };
      });
    },
    { prefix: '/api/admin' }
  );
}
