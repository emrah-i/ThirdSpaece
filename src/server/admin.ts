import { Buffer } from 'node:buffer';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { asTemplate, directories, eventSchema, profiles } from '../shared/admin';
import { countGuests, type GuestMarks } from '../shared/attendance';
import { emailAddress } from '../shared/forms';
import { withSocialLinks } from '../shared/socials';
import site from '../content/site.json';
import type { Env } from './env';
import { attendanceRoutes } from './attendance';
import { walkInRoutes } from './walkIns';
import { settingsRoutes } from './settings';
import { staffRoutes } from './staff';
import { subscriberRoutes } from './subscribers';
import { MailchimpError } from './mailchimp';
import { PostForMeError } from './postforme';
import { socialRoutes } from './social';
import { sendInvite } from './resend';
import { forbidden, Forbidden, membership, needs, requirePermissions, sessionOf, setSession, type Needs } from './access';
import { areas, can, type Area, type Permission } from '../shared/permissions';

const bucket = 'event-media';
const formats = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 5 * 1024 * 1024;
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const readCookie = (cookie?: string) => cookie?.match(/(?:^|;\s*)ts_session=([\w.-]+)/)?.[1];
const access = (req: FastifyRequest) => readCookie(req.headers.cookie);
const invalid = { message: 'Check your email and password or contact the administrator.' };
const expired = { message: 'Sign in again to continue.' };
const directory = z.enum(directories);
const uploads = areas.filter(name => name !== 'attendees' && name !== 'subscribers' && name !== 'social').flatMap((name): Permission[] => [`${name}.create`, `${name}.update`]);
const saving = (name: Area) => (req: { body?: { id?: string } }): Needs => `${name}.${req.body?.id ? 'update' : 'create'}`;
// Unknown areas fall through to the handler, which answers 404.
const area = (req: { params: { kind: string } }) => areas.find(name => name === req.params.kind);

const pending = (req: FastifyRequest) => req.headers.cookie?.match(/(?:^|;\s*)ts_mfa=([\w.-]+)/)?.[1];
const renewal = (req: FastifyRequest) => req.headers.cookie?.match(/(?:^|;\s*)ts_refresh=([\w.-]+)/)?.[1];
/** However busy someone is, they enter a new authenticator code after this many seconds. */
const longest = 12 * 3600;
/** Seconds until then. Supabase keeps the time of the code in every renewed token. Call it only with a token it accepted. */
function remaining(token: string) {
  try {
    const { amr } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { amr?: { method: string; timestamp: number }[] };
    const entered = Math.max(...(amr ?? []).filter(item => item.method === 'totp').map(item => item.timestamp));
    return Number.isFinite(entered) ? Math.floor(entered + longest - Date.now() / 1000) : 0;
  } catch { return 0; }
}
type Factor = { id: string; status: string; factor_type: string; friendly_name?: string };
const verified = (f: Factor) => f.status === 'verified';

const assurance = async (env: Env, token: string) => (await membership(env, token))?.assurance;

export async function hasSession(env: Env, cookie?: string) {
  const token = readCookie(cookie);
  return !!token && (await assurance(env, token)) === 'aal2';
}

export function adminRoutes(app: FastifyInstance, env: Env) {
  const production = env.ENVIRONMENT !== 'staging';
  async function request(path: string, token?: string, method = 'GET', data?: unknown, type = 'application/json') {
    const response = await fetch(env.SUPABASE_URL + path, {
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
    // The database refused the change, for example because a role was edited moments ago.
    if (response.status === 403 && path.startsWith('/rest/v1/')) throw new Forbidden();
    return response;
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

  /** Sent only to the session routes, and gone as soon as the session itself would be. */
  const renewalCookie = (token = '', seconds = 0) =>
    'ts_refresh=' + token + '; Path=/api/admin/session; HttpOnly; SameSite=Strict; Max-Age=' + seconds + (production ? '; Secure' : '');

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
        if (error instanceof Forbidden) return reply.code(403).send(forbidden);
        if (error instanceof MailchimpError || error instanceof PostForMeError) return reply.code(error.code).send({ message: error.message });
        if (error instanceof z.ZodError) {
          const issue = error.issues[0];
          return reply
            .code(400)
            .send({ message: [issue.path.join(' '), issue.message].filter(Boolean).join(': ') });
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
        if (req.routeOptions.config.publicAuth) {
          if (
            production &&
            (!env.RATE_LIMITER ||
              !(await env.RATE_LIMITER.limit({ key: req.routeOptions.url + ':' + req.headers['cf-connecting-ip'] })).success)
          )
            return reply.code(429).send({ message: 'Wait a minute before trying again.' });
          return;
        }
        const token = access(req);
        const session = token ? await membership(env, token) : null;
        if (session?.assurance !== 'aal2') return reply.header('Set-Cookie', cookie()).code(401).send(expired);
        setSession(req, session);
      });
      requirePermissions(admin);

      attendanceRoutes(admin, env.LUMA_API_KEY, (req, path, method, body) =>
        request('/rest/v1' + path, access(req), method, body)
      );
      walkInRoutes(admin, env, (req, path, method, body) => request('/rest/v1' + path, access(req), method, body));
      staffRoutes(admin, (req, path, method, body) => request(path, access(req), method, body),
        production ? (email, name, url) => sendInvite(env, email, name, url) : undefined);

      settingsRoutes(admin, (req, path, method, body) => request(path, access(req), method, body));
      subscriberRoutes(admin, env);
      socialRoutes(admin, env);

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
        return reply.header('Set-Cookie', [cookie(), cookie(access_token, 300, true), renewalCookie()]).send({ enrolled });
      });

      // Exchanges a one-time link for a short password-only session, then hands over to authenticator setup.
      admin.post('/invite/accept', open, async (req, reply) => {
        const { token_hash, type, password } = z.strictObject({
          token_hash: z.string().regex(/^[\w-]{20,200}$/).optional(),
          type: z.enum(['invite', 'recovery']).optional(),
          password: z.string().min(12, 'Use at least 12 characters.').max(72),
        }).parse(req.body);
        // Links work once. A rejected password can be corrected with the session the link already opened.
        let token = token_hash ? undefined : pending(req);
        if (token_hash) {
          const res = await request('/auth/v1/verify', undefined, 'POST', { type, token_hash });
          if (res.ok) token = (await res.json<{ access_token?: string }>()).access_token;
        }
        if (!token || (await assurance(env, token)) !== 'aal1')
          return reply.code(400).send({ message: 'This link has expired or was already used. Ask the site owner for a new one.' });
        if (token_hash) reply.header('Set-Cookie', [cookie(), cookie(token, 300, true)]);
        const res = await request('/auth/v1/user', token, 'PUT', { password });
        if (!res.ok) {
          const { error_code } = await res.json<{ error_code?: string }>();
          return reply.code(400).send({ opened: true, message: error_code === 'weak_password'
            ? 'This password is too easy to guess. Choose another.' : 'Could not set this password. Choose another and try again.' });
        }
        return { ok: true };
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
        const { access_token, refresh_token, expires_in } = await res.json<{ access_token: string; refresh_token?: string; expires_in: number }>();
        if (!access_token || (await assurance(env, access_token)) !== 'aal2') return reply.code(403).send(expired);
        return reply.header('Set-Cookie', [cookie('', 0, true), cookie(access_token, expires_in), renewalCookie(refresh_token, refresh_token ? expires_in : 0)]).send({ ok: true });
      });
      admin.post('/logout', open, async (req, reply) => {
        reply.header('Set-Cookie', [cookie(), cookie('', 0, true), renewalCookie()]);
        const token = access(req) || pending(req);
        if (token) await request('/auth/v1/logout?scope=local', token, 'POST');
        return { ok: true };
      });

      admin.get('/session', needs('member'), async (req) => ({ ok: true, session: sessionOf(req) }));
      // The portal asks for this while someone is using it, so an idle session still runs out on its own.
      admin.post('/session/renew', needs('member'), async (req, reply) => {
        const token = renewal(req);
        const left = remaining(access(req)!);
        if (!token || left <= 0) return { renewed: false };
        const res = await request('/auth/v1/token?grant_type=refresh_token', undefined, 'POST', { refresh_token: token });
        if (res.status >= 500) throw new Error('Renewal unavailable');
        if (!res.ok) return { renewed: false };
        const { access_token, refresh_token, expires_in } = await res.json<{ access_token: string; refresh_token: string; expires_in: number }>();
        const seconds = Math.min(expires_in, left);
        return reply.header('Set-Cookie', [cookie(access_token, seconds), renewalCookie(refresh_token, seconds)]).send({ renewed: true });
      });
      // Creators may change their own events. The database checks which ones those are.
      const editEvents: Needs = { any: ['events.update', 'events.create'] };
      for (const action of ['archive', 'restore']) {
        admin.post<{ Params: { id: string } }>('/events/:id/' + action, needs(editEvents), async (req, reply) => {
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
      admin.get('/workspace', needs('member'), async (req) => {
        const session = sessionOf(req);
        async function readAll<T>(path: string) {
          const rows: T[] = [];
          const limit = 500;
          for (;;) {
            const res = await request('/rest/v1/' + path + '&limit=' + limit + '&offset=' + rows.length, access(req));
            if (!res.ok) throw new Error('Read failed');
            const chunk = await res.json<T[]>();
            rows.push(...chunk);
            if (chunk.length < limit) return rows;
          }
        }
        // Only the totals leave the server, so the list never carries guest details.
        async function guestCounts() {
          const rows = await readAll<GuestMarks & { event_id: string }>(
            'event_attendees?select=event_id,luma_status,luma_checked_in_at,manual_checked_in_at,manual_added&order=id');
          const byEvent = new Map<string, GuestMarks[]>();
          for (const row of rows) {
            const list = byEvent.get(row.event_id);
            if (list) list.push(row);
            else byEvent.set(row.event_id, [row]);
          }
          return Object.fromEntries([...byEvent].map(([id, list]) => [id, countGuests(list)]));
        }
        const [guests, entries] = await Promise.all([can(session, 'attendees.read') ? guestCounts() : undefined, Promise.all(
          (['events', 'templates', 'featured', ...directories] as const).map(async (key) => {
            if (!can(session, `${key === 'featured' ? 'events' : key}.read`)) return [key, []];
            const path = key === 'events' ? 'admin_events?select=*&order=id' : key === 'featured' ? 'featured?select=position,event_id&order=position' : key + '?select=id,data&order=id';
            return [key, await readAll(path)];
          })
        )]);
        const workspace = Object.fromEntries(entries);
        // Name the people on each event for anyone who can read events but not those directories.
        for (const event of workspace.events) {
          for (const kind of directories) {
            if (kind === 'venues' || can(session, `${kind}.read`)) continue;
            event.credits?.[kind]?.forEach((data: unknown, i: number) => {
              const id = event[kind][i];
              if (!workspace[kind].some((row: { id: string }) => row.id === id)) workspace[kind].push({ id, data });
            });
          }
          delete event.credits;
        }
        return { ...workspace, guests, session };
      });
      admin.post('/featured', needs('events.publish'), async (req, reply) => {
        const slots = z.array(z.string().regex(idPattern).nullable()).length(3).parse(req.body);
        const ids = slots.filter(Boolean);
        if (new Set(ids).size !== ids.length) return reply.code(400).send({ message: 'Choose different events.' });
        const res = await request('/rest/v1/rpc/set_featured', access(req), 'POST', { slots });
        if (res.status === 409) return reply.code(409).send({ message: 'That event has ended or is no longer published. Choose another one.' });
        if (!res.ok) return reply.code(502).send({ message: 'Could not save the featured events. Try again.' });
        return {ok:true};
      });
      admin.post('/templates', {bodyLimit: 256 * 1024, ...needs(saving('templates'))}, async (req, reply) => {
        const {id, name, summary, event} = z.object({id:z.uuid().optional(), name:z.string().trim().min(1).max(100),
          summary:z.string().trim().max(200).optional(),
          event:eventSchema}).parse(req.body);
        const res = await request('/rest/v1/templates?select=id,data' + (id ? '&id=eq.'+id : ''),
          access(req), id ? 'PATCH' : 'POST', { data: {name, summary, event:asTemplate(event)} });
        if (!res.ok) return reply.code(400).send({message:'Could not save template. Choose a unique name.'});
        const [row] = await res.json<unknown[]>();
        if (!row) return reply.code(404).send({message:'Template no longer exists.'});
        return row;
      });
      admin.post('/events', { bodyLimit: 256 * 1024, ...needs(req => req.body?.id ? editEvents : 'events.create') }, async (req, reply) => {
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
      admin.post<{ Params: { kind: string } }>('/directory/:kind', needs(req => area(req) ? saving(area(req)!)(req) : 'member'), async (req, reply) => {
        const kind = directory.parse(req.params.kind);
        const { id, data } = z.object({ id: z.uuid().optional(), data: profiles[kind] }).parse(req.body);
        const res = await request(
          '/rest/v1/' + kind + '?select=id,data' + (id ? '&id=eq.' + id : ''),
          access(req),
          id ? 'PATCH' : 'POST',
          { data: withSocialLinks(data) }
        );
        if (!res.ok) return reply.code(400).send({ message: 'Could not save this record.' });
        const [record] = await res.json<unknown[]>();
        if (!record) return reply.code(404).send({ message: 'Record no longer exists.' });
        return record;
      });
      admin.delete<{ Params: { kind: string; id: string } }>('/:kind/:id', needs(req => area(req) ? `${area(req)!}.delete` : 'member'), async (req, reply) => {
        const { kind, id } = req.params;
        if ((kind !== 'events' && kind !== 'templates' && !directory.safeParse(kind).success) || !idPattern.test(id))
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
      admin.post('/images', { bodyLimit: maxBytes, ...needs({ any: uploads }) }, async (req, reply) => {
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
