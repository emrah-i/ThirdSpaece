import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEvent } from '../src/admin/editor';
import site from '../src/content/site.json';
import { createApi } from '../src/server/api';
import { issueToken } from '../src/server/confirm';
import { withoutLiveServices, type Env } from '../src/server/env';
import { signedMedia } from '../src/server/postforme';
import { nameTagDefaults } from '../src/shared/nameTag';
import { newContent } from '../src/shared/social';
import config from '../wrangler.json';
import { membership } from './session';

/**
 * One entry for every endpoint: a request that works, what it must ask of the service behind it, and requests it must
 * refuse. Each is then repeated signed out and with that service down. A new endpoint without an entry fails the test.
 */
const confirmationKey = btoa('a'.repeat(32));
const env: Env = {
  SUPABASE_URL: 'https://test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public',
  RATE_LIMITER: { limit: async () => ({ success: true }) }, DOOR_LIMITER: { limit: async () => ({ success: true }) }, TURNSTILE_SECRET_KEY: 'testonly', CONFIRMATION_KEY: confirmationKey,
  RESEND_API_KEY: 'testonly',
  MAILCHIMP_API_KEY: 'testonly-us12', MAILCHIMP_AUDIENCE_ID: 'audience',
  LUMA_API_KEY: 'testonly', POST_FOR_ME_API_KEY: 'testonly', POST_FOR_ME_UPLOAD_ORIGIN: 'https://files.example.test',
};
const id = '00000000-0000-4000-8000-000000000002';
const contact = 'a'.repeat(32);
const session = 'ts_session=example';
const pending = 'ts_mfa=example';
const fresh = 'a.' + Buffer.from(JSON.stringify({ amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] })).toString('base64url') + '.c';
const draft = { ...newEvent(), title: 'Meetup' };
const upcoming = { id: 'a', slug: 'meetup-a1b2c3', title: 'Meetup', location: 'Arlington, VA', url: '', description: 'Join us.',
  start: '2099-01-01T15:00:00Z', end: '2099-01-01T17:00:00Z', timeZone: 'America/New_York', allDay: false, reminders: [] };
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(16)]);
const totp = { id, status: 'verified', factor_type: 'totp' };
const post = { id: 'sp_1', external_id: `ts.${id}.-.none`, caption: 'Hello', status: 'draft', scheduled_at: null, platform_configurations: {},
  media: [], social_accounts: [{ id: 'spc_ig' }], created_at: '2026-12-01T00:00:00Z', updated_at: 'v1' };
const save = { key: id, intent: 'draft', at: null, content: { ...newContent(), accounts: ['spc_ig'], caption: 'Hello' } };
const person = { name: 'Jane', email: 'jane@example.test', role_id: id };
const member = { id: contact, email_address: 'jane@example.test', status: 'subscribed', tags: [] };
const guest = { id: 'gst-1', approval_status: 'approved', user_name: 'Jane Doe', event_tickets: [] };

type Request = { url?: string; body?: unknown; cookie?: string; type?: string };
type Case = Request & {
  /** Part of "METHOD address" of the outside request that proves the work was done. */
  asks?: string;
  /** Answers that differ from the usual ones, by part of the address. */
  answers?: Record<string, unknown>;
  returns?: unknown;
  /** Requests it must refuse, each with the expected status. */
  refuses?: [Request, number][];
  /** The status while the service behind it is down, when that isn't an error. */
  down?: number;
  status?: number;
};

const code = 'a'.repeat(20);
const walkIn = { token: 'valid', code, id, name: 'Jane Doe', email: 'jane@example.test' };
const door = { title: 'Meetup', luma_event: 'evt-1', open: true };
const badId: [Request, number][] = [[{ url: '/not-an-id' }, 400]];
const cases: Record<string, Case> = {
  'GET /api/health': { returns: { ok: true }, down: 200 },
  'GET /api/home-photos': { asks: 'GET /rest/v1/home_photos', answers: { home_photos: [{ src: 'a' }] }, returns: [{ src: 'a' }] },
  'GET /api/people/events': { url: '/api/people/events?name=Jane', asks: 'GET /rest/v1/events', returns: { count: 1 },
    refuses: [[{ url: '/api/people/events' }, 400]] },
  'GET /api/events': { asks: 'GET /rest/v1/events', returns: { events: [{ id: 'a' }] } },
  'GET /api/events/:id': { url: '/api/events/a', asks: 'id.eq.a', returns: { events: [{ id: 'a' }], pastEvents: [] } },
  'GET /api/events/:id/calendar.ics': { url: '/api/events/a/calendar.ics', asks: 'id.eq.a',
    refuses: [[{ url: '/api/events/not%20real/calendar.ics' }, 404]] },
  'GET /api/media/:file': { url: '/api/media/' + id + '.png', cookie: '', asks: 'GET /storage/v1/object/authenticated/event-media/' + id,
    refuses: [[{ url: '/api/media/secrets.txt' }, 404]] },
  'POST /api/inquiries': { body: { token: 'valid', key: id, name: 'Jane', email: 'jane@example.test', topic: 'general', message: 'Hello' }, cookie: '',
    asks: 'POST api.resend.com/emails/batch', status: 202, returns: { accepted: true },
    refuses: [[{ body: { token: 'valid', key: id, name: 'Jane', email: 'jane', topic: 'general', message: 'Hello' } }, 400], [{ body: [] }, 400]] },
  'POST /api/subscribe': { body: { token: 'valid', email: 'jane@example.test' }, cookie: '', asks: 'POST api.resend.com/emails', status: 202,
    returns: { accepted: true }, refuses: [[{ body: { token: 'valid', email: 'jane' } }, 400], [{ body: { email: 'jane@example.test' } }, 403]] },
  'POST /api/subscribe/confirm': { body: { token: 'valid', confirmation: 'set below' }, cookie: '', asks: 'PUT us12.api.mailchimp.com',
    answers: { 'api.mailchimp.com': member }, returns: { accepted: true, unsubscribed: false },
    refuses: [[{ body: { token: 'valid', confirmation: 'a'.repeat(80) } }, 410]] },
  'GET /api/check-in/:code': { url: '/api/check-in/' + code, cookie: '', asks: 'POST /rest/v1/rpc/walk_in_door', answers: { walk_in_door: door },
    returns: { title: 'Meetup', open: true }, refuses: [[{ url: '/api/check-in/guess' }, 404]] },
  'POST /api/check-in': { body: walkIn, cookie: '', asks: 'POST /rest/v1/rpc/add_walk_in', answers: { walk_in_door: door, 'guests/get': guest }, status: 202,
    returns: { accepted: true }, refuses: [[{ body: { ...walkIn, name: ' ' } }, 400], [{ body: { ...walkIn, code: 'x' } }, 400], [{ body: { ...walkIn, id: '1' } }, 400], [{ body: { ...walkIn, token: '' } }, 403]] },
  'POST /api/check-in/search': { body: { token: 'valid', code, query: 'jane' }, cookie: '', asks: 'GET public-api.luma.com/v1/events/guests/list',
    answers: { walk_in_door: door, 'guests/list': { entries: [guest], has_more: false } }, returns: { accepted: true, matches: [{ name: 'Jane D.' }], more: false },
    refuses: [[{ body: { token: 'valid', code, query: 'j' } }, 400], [{ body: { token: 'valid', code: 'x', query: 'jane' } }, 400], [{ body: { code, query: 'jane' } }, 403]] },
  'POST /api/check-in/pick': { body: { code, ref: 'set below' }, cookie: '', asks: 'POST /rest/v1/rpc/add_walk_in', status: 202, returns: { accepted: true },
    refuses: [[{ body: { code } }, 400], [{ body: { code, ref: 'made-up' } }, 409], [{ body: { code: 'b'.repeat(20), ref: 'made-up' } }, 409]] },
  'GET /api/check-in/status/:id': { url: '/api/check-in/status/' + id, cookie: '', asks: 'POST /rest/v1/rpc/walk_in_state', answers: { walk_in_state: new Response('"done"') },
    returns: { state: 'done' }, refuses: [[{ url: '/api/check-in/status/1' }, 404]] },

  'POST /api/admin/login': { body: { email: 'jane@example.test', password: 'testonly' }, cookie: '', asks: 'POST /auth/v1/token',
    answers: { '/auth/v1/token': { access_token: 'new', user: { factors: [totp] } }, admin_session: { assurance: 'aal1' } }, returns: { enrolled: true },
    refuses: [[{ body: { email: 'jane', password: 'x' } }, 400], [{ body: {} }, 400]] },
  'POST /api/admin/invite/accept': { body: { token_hash: 'a'.repeat(40), type: 'invite', password: 'long enough to use' }, cookie: '', asks: 'PUT /auth/v1/user',
    answers: { '/auth/v1/verify': { access_token: 'new' }, admin_session: { assurance: 'aal1' } }, returns: { ok: true },
    refuses: [[{ body: { password: 'short' } }, 400]] },
  'POST /api/admin/mfa/enroll': { cookie: pending, body: {}, asks: 'POST /auth/v1/factors',
    answers: { 'POST /auth/v1/factors': { totp: { qr_code: 'qr', secret: 'secret' } }, '/auth/v1/user': { factors: [] }, admin_session: { assurance: 'aal1' } },
    returns: { qr: 'qr', secret: 'secret' }, refuses: [[{ cookie: '' }, 401]] },
  'POST /api/admin/mfa/challenge': { cookie: pending, body: {}, asks: 'POST /auth/v1/factors/' + id + '/challenge',
    answers: { '/challenge': { id }, '/auth/v1/user': { factors: [totp] }, admin_session: { assurance: 'aal1' } },
    returns: { challenge: id }, refuses: [[{ cookie: '' }, 401]] },
  'POST /api/admin/mfa/verify': { cookie: pending, body: { challenge: id, code: '012345' }, asks: 'POST /auth/v1/factors/' + id + '/verify',
    answers: { '/verify': { access_token: 'full', expires_in: 60 }, '/auth/v1/user': { factors: [totp] }, admin_session: { assurance: 'aal1' }, 'admin_session as full': { assurance: 'aal2' } },
    returns: { ok: true }, refuses: [[{ cookie: '' }, 401], [{ body: { challenge: id, code: 'abc' } }, 400]] },
  'POST /api/admin/logout': { body: {}, asks: 'POST /auth/v1/logout', returns: { ok: true }, down: 200 },
  'GET /api/admin/session': { asks: 'admin_session', returns: { ok: true, session: { owner: true } }, down: 200 },
  'POST /api/admin/session/renew': { cookie: 'ts_session=' + fresh + '; ts_refresh=again', body: {}, asks: 'POST /auth/v1/token?grant_type=refresh_token',
    answers: { '/auth/v1/token': { access_token: 'new', refresh_token: 'next', expires_in: 3600 } }, returns: { renewed: true }, refuses: [[{ cookie: '' }, 401]] },
  'GET /api/admin/workspace': { asks: 'GET /rest/v1/admin_events', returns: { events: [], hosts: [], templates: [], featured: [] } },

  'POST /api/admin/events': { body: draft, asks: 'POST /rest/v1/rpc/save_event_versioned', answers: { save_event_versioned: { id: 'a', updated_at: 'now' } },
    returns: { id: 'a' }, refuses: [[{ body: { ...draft, title: '' } }, 400]] },
  'POST /api/admin/events/:id/archive': { url: '/api/admin/events/a/archive', asks: 'PATCH /rest/v1/events?id=eq.a', returns: { ok: true },
    refuses: [[{ url: '/api/admin/events/a%20b/archive' }, 404]] },
  'POST /api/admin/events/:id/restore': { url: '/api/admin/events/a/restore', asks: 'PATCH /rest/v1/events?id=eq.a', returns: { ok: true },
    refuses: [[{ url: '/api/admin/events/a%20b/restore' }, 404]] },
  'POST /api/admin/featured': { body: ['a', null, 'b'], asks: 'POST /rest/v1/rpc/set_featured', returns: { ok: true },
    refuses: [[{ body: ['a', 'a', null] }, 400], [{ body: ['a'] }, 400]] },
  'POST /api/admin/templates': { body: { name: 'Coffee', event: draft }, asks: 'POST /rest/v1/templates', returns: { id }, refuses: [[{ body: { name: '' } }, 400]] },
  'POST /api/admin/directory/:kind': { url: '/api/admin/directory/hosts', body: { data: { name: 'Jane' } }, asks: 'POST /rest/v1/hosts', returns: { id },
    refuses: [[{ url: '/api/admin/directory/unknown' }, 400], [{ body: { data: { name: '' } } }, 400]] },
  'DELETE /api/admin/:kind/:id': { url: '/api/admin/hosts/' + id, asks: 'DELETE /rest/v1/hosts?id=eq.' + id, returns: { ok: true },
    refuses: [[{ url: '/api/admin/unknown/' + id }, 404]] },
  'POST /api/admin/images': { body: png, type: 'image/png', asks: 'POST /storage/v1/object/event-media/', returns: { path: expect.stringMatching(/^\/api\/media\/.+\.png$/) },
    refuses: [[{ body: Buffer.from('not an image') }, 400], [{ body: {}, type: 'application/json' }, 400]] },

  'GET /api/admin/events/:eventId/attendance': { url: '/api/admin/events/a/attendance', asks: 'GET /rest/v1/event_attendees?event_id=eq.a',
    returns: { attendees: [{ id }] }, refuses: [[{ url: '/api/admin/events/a%20b/attendance' }, 400]] },
  'POST /api/admin/events/:eventId/attendance/attendee': { url: '/api/admin/events/a/attendance/attendee', body: { id, create: true, edits: { firstName: 'Jane' } },
    asks: 'POST /rest/v1/rpc/save_event_attendee', returns: { ok: true }, refuses: [[{ body: { id, create: true } }, 400]] },
  'POST /api/admin/events/:eventId/attendance/check-in': { url: '/api/admin/events/a/attendance/check-in', body: { ids: [id], attended: true },
    asks: 'POST /rest/v1/rpc/mark_attendance', answers: { mark_attendance: [id] }, returns: [id],
    refuses: [[{ body: { ids: [], attended: true } }, 400], [{ body: { ids: [id] } }, 400], [{ body: { ids: ['1'], attended: true } }, 400]] },
  'DELETE /api/admin/events/:eventId/attendance/attendee/:id': { url: '/api/admin/events/a/attendance/attendee/' + id,
    asks: 'DELETE /rest/v1/event_attendees', returns: { ok: true }, refuses: [[{ url: '/api/admin/events/a/attendance/attendee/1' }, 400]] },
  'POST /api/admin/events/:eventId/attendance/luma/sync': { url: '/api/admin/events/a/attendance/luma/sync', body: {}, asks: 'POST /rest/v1/rpc/sync_event_attendance',
    answers: { admin_events: [{ url: 'https://luma.com/meetup' }], 'entities/lookup': { entity: { type: 'event', event: { id: 'evt-1', name: 'Meetup', start_at: '2099-01-01T15:00:00Z' } } },
      'guests/list': { entries: [guest], has_more: false } },
    returns: { ok: true }, refuses: [[{ url: '/api/admin/events/a%20b/attendance/luma/sync' }, 400]] },

  'GET /api/admin/events/:eventId/attendance/walk-in-code': { url: '/api/admin/events/a/attendance/walk-in-code', asks: 'POST /rest/v1/rpc/saved_walk_in_code',
    answers: { saved_walk_in_code: new Response('null') }, returns: { link: null, create: true }, refuses: [[{ url: '/api/admin/events/a%20b/attendance/walk-in-code' }, 400]] },
  'POST /api/admin/events/:eventId/attendance/walk-in-code': { url: '/api/admin/events/a/attendance/walk-in-code', body: {}, asks: 'POST /rest/v1/rpc/walk_in_code',
    answers: { admin_events: [{ url: 'https://luma.com/meetup' }], 'entities/lookup': { entity: { type: 'event', event: { id: 'evt-1', name: 'Meetup', start_at: '2099-01-01T15:00:00Z' } } },
      walk_in_code: new Response(JSON.stringify(code)) }, returns: { link: 'https://thirdspaece.com/check-in?code=' + code },
    refuses: [[{ url: '/api/admin/events/a%20b/attendance/walk-in-code' }, 400]] },

  'GET /api/admin/settings/name-tag': { asks: 'GET /rest/v1/admin_settings', answers: { admin_settings: [{ name_tag: { ...nameTagDefaults, nameSize: 30 } }] },
    returns: { short: 60, long: 86, nameSize: 30, items: nameTagDefaults.items } },
  'POST /api/admin/settings/name-tag': { body: nameTagDefaults, asks: 'PATCH /rest/v1/admin_settings?id=eq.true', returns: { ok: true },
    refuses: [[{ body: { ...nameTagDefaults, nameSize: 0 } }, 400], [{ body: { ...nameTagDefaults, short: 90 } }, 400],
      [{ body: { ...nameTagDefaults, items: { ...nameTagDefaults.items, name: 'custom' } } }, 400], [{ body: {} }, 400]] },

  'GET /api/admin/staff': { asks: 'GET /rest/v1/rpc/staff_list', returns: { people: [{ id }], roles: [{ id }] } },
  'POST /api/admin/staff': { body: person, asks: 'POST /functions/v1/staff-accounts', answers: { 'staff-accounts': { id, token: 'once', type: 'invite' } },
    returns: { url: expect.stringContaining('/admin/invite#token=once'), emailed: true }, refuses: [[{ body: { ...person, email: 'jane' } }, 400]] },
  'PATCH /api/admin/staff/:id': { url: '/api/admin/staff/' + id, body: { active: false }, asks: 'PATCH /rest/v1/staff?', returns: { ok: true },
    refuses: [[{ body: {} }, 400], [{ url: '/api/admin/staff/1' }, 400]] },
  'POST /api/admin/staff/:id/link': { url: '/api/admin/staff/' + id + '/link', body: { name: 'Jane' }, asks: 'POST /functions/v1/staff-accounts',
    answers: { 'staff-accounts': { id, email: 'jane@example.test', token: 'once', type: 'recovery' } }, returns: { url: expect.stringContaining('type=recovery') },
    refuses: [[{ body: {} }, 400]] },
  'DELETE /api/admin/staff/:id': { url: '/api/admin/staff/' + id, asks: 'POST /functions/v1/staff-accounts', answers: { 'staff-accounts': { id } },
    returns: { ok: true }, refuses: [[{ url: '/api/admin/staff/1' }, 400]] },
  'POST /api/admin/roles': { body: { name: 'Editor', permissions: ['events.read'] }, asks: 'POST /rest/v1/staff_roles', returns: { id },
    refuses: [[{ body: { name: 'Editor', permissions: [] } }, 400], [{ body: { name: 'Editor', permissions: ['unknown'] } }, 400]] },
  'DELETE /api/admin/roles/:id': { url: '/api/admin/roles/' + id, asks: 'DELETE /rest/v1/staff_roles', returns: { ok: true },
    refuses: [[{ url: '/api/admin/roles/1' }, 400]] },

  'GET /api/admin/subscribers': { asks: '/lists/audience/members?', answers: { '/members?': { members: [member], total_items: 1 } }, returns: { total: 1 },
    refuses: [[{ url: '/api/admin/subscribers?offset=-1' }, 400]] },
  'GET /api/admin/subscribers/counts': { asks: 'status=subscribed', answers: { '/members?': { total_items: 3 } }, returns: { subscribed: 3 } },
  'POST /api/admin/subscribers/search': { body: { query: 'jane' }, asks: '/search-members?',
    answers: { 'search-members': { exact_matches: { members: [member], total_items: 1 }, full_search: { members: [], total_items: 0 } } },
    returns: { total: 1 }, refuses: [[{ body: { query: 'j' } }, 400]] },
  'GET /api/admin/subscribers/:id': { url: '/api/admin/subscribers/' + contact, asks: '/members/' + contact, answers: { 'api.mailchimp.com': member },
    returns: { member: { id: contact } }, refuses: [[{ url: '/api/admin/subscribers/1' }, 400]] },
  'POST /api/admin/subscribers': { body: { email: 'jane@example.test' }, asks: 'POST us12.api.mailchimp.com/3.0/lists/audience/members',
    answers: { 'GET us12': new Response('{}', { status: 404 }) }, returns: { existing: false }, refuses: [[{ body: { email: 'jane' } }, 400]] },
  'PATCH /api/admin/subscribers/:id': { url: '/api/admin/subscribers/' + contact, body: { vip: true }, asks: 'PATCH us12', returns: { ok: true },
    refuses: [[{ body: {} }, 400], [{ body: { status: 'subscribed' } }, 400]] },
  'POST /api/admin/subscribers/:id/unsubscribe': { url: '/api/admin/subscribers/' + contact + '/unsubscribe', asks: 'PATCH us12',
    answers: { 'api.mailchimp.com': member }, returns: { ok: true }, refuses: [[{ url: '/api/admin/subscribers/1/unsubscribe' }, 400]] },
  'POST /api/admin/subscribers/:id/invite': { url: '/api/admin/subscribers/' + contact + '/invite', asks: 'PUT us12',
    answers: { 'api.mailchimp.com': { ...member, status: 'archived' } }, returns: { ok: true }, refuses: [[{ url: '/api/admin/subscribers/1/invite' }, 400]] },
  'POST /api/admin/subscribers/:id/archive': { url: '/api/admin/subscribers/' + contact + '/archive', asks: 'DELETE us12',
    answers: { 'api.mailchimp.com': member }, returns: { ok: true }, refuses: [[{ url: '/api/admin/subscribers/1/archive' }, 400]] },
  'POST /api/admin/subscribers/:id/delete': { url: '/api/admin/subscribers/' + contact + '/delete', asks: '/actions/delete-permanent',
    answers: { 'api.mailchimp.com': member }, returns: { ok: true }, refuses: [[{ url: '/api/admin/subscribers/1/delete' }, 400]] },
  'POST /api/admin/subscribers/:id/tags': { url: '/api/admin/subscribers/' + contact + '/tags', body: { name: 'VIP', active: true }, asks: '/tags',
    returns: { ok: true }, refuses: [[{ body: { name: '', active: true } }, 400]] },
  'POST /api/admin/subscribers/:id/notes': { url: '/api/admin/subscribers/' + contact + '/notes', body: { note: 'Met at coffee' }, asks: 'POST us12',
    returns: { ok: true }, refuses: [[{ body: { note: ' ' } }, 400]] },
  'PATCH /api/admin/subscribers/:id/notes/:note': { url: '/api/admin/subscribers/' + contact + '/notes/7', body: { note: 'Edited' }, asks: 'PATCH us12',
    returns: { ok: true }, refuses: [[{ body: {} }, 400]] },
  'DELETE /api/admin/subscribers/:id/notes/:note': { url: '/api/admin/subscribers/' + contact + '/notes/7', asks: 'DELETE us12',
    returns: { ok: true }, refuses: [[{ url: '/api/admin/subscribers/' + contact + '/notes/x' }, 400]] },

  'GET /api/admin/social/accounts': { asks: '/social-accounts', returns: [{ id: 'spc_ig', network: 'instagram' }] },
  'POST /api/admin/social/accounts/connect': { body: { network: 'tiktok' }, asks: 'POST api.postforme.dev/v1/social-accounts/auth-url',
    answers: { 'auth-url': { url: 'https://example.test/sign-in' } }, returns: { url: 'https://example.test/sign-in' }, refuses: [[{ body: { network: 'unknown' } }, 400]] },
  'GET /api/admin/social/posts': { asks: '/social-posts?', returns: { posts: [], next: null }, refuses: [[{ url: '/api/admin/social/posts?offset=-1' }, 400]] },
  'GET /api/admin/social/posts/:id': { url: '/api/admin/social/posts/sp_1', asks: '/social-posts/sp_1', returns: { id: 'sp_1', status: 'Draft' },
    refuses: [[{ url: '/api/admin/social/posts/a%20b' }, 400]] },
  'GET /api/admin/social/feed': { asks: '/social-account-feeds/spc_ig', returns: { items: [], failed: [] }, refuses: [[{ url: '/api/admin/social/feed?days=0' }, 400]] },
  'GET /api/admin/social/media': { url: signedMedia(env, 'https://files.example.test/a.png'), asks: 'GET files.example.test/a.png',
    refuses: [[{ url: '/api/admin/social/media?url=https://files.example.test/a.png&key=wrong' }, 400]] },
  'POST /api/admin/social/uploads': { body: { type: 'image/jpeg' }, asks: '/media/create-upload-url',
    answers: { 'create-upload-url': { upload_url: 'https://files.example.test/up', media_url: 'https://files.example.test/a.png' } },
    returns: { upload: 'https://files.example.test/up' }, refuses: [[{ body: { type: 'text/html' } }, 400]] },
  'POST /api/admin/social/posts': { body: save, asks: 'POST api.postforme.dev/v1/social-posts', returns: { id: 'sp_1' }, refuses: [[{ body: { ...save, content: {} } }, 400]] },
  'DELETE /api/admin/social/posts/:id': { url: '/api/admin/social/posts/sp_1?version=v1', asks: 'DELETE api.postforme.dev/v1/social-posts/sp_1',
    returns: { ok: true }, refuses: [[{ url: '/api/admin/social/posts/sp_1' }, 400], [{ url: '/api/admin/social/posts/sp_1?version=old' }, 409]] },
};

/** The usual answer of each outside service. `down` makes everything fail except the session check. */
function services(answers: Record<string, unknown> = {}, down?: 'errors' | 'offline') {
  const asked: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (address: string | URL, init: RequestInit = {}) => {
    const url = String(address);
    const token = new Headers(init.headers).get('authorization')?.slice(7) ?? '';
    const call = (init.method ?? 'GET') + ' ' + decodeURIComponent(url.replace(env.SUPABASE_URL, '').replace('https://', ''));
    asked.push(call);
    const own = answers[url.includes('admin_session') ? 'admin_session as ' + token : ''] ??
      Object.entries(answers).find(([part]) => call.includes(part))?.[1];
    if (url.includes('admin_session')) return own ? Response.json(own) : membership();
    if (down === 'offline') throw new TypeError('fetch failed');
    if (down) return new Response('{"message":"internal detail"}', { status: 500 });
    if (own instanceof Response) return own.clone();
    if (own) return Response.json(own);
    if (url.includes('turnstile')) return Response.json({ success: true, hostname: new URL(site.url).hostname, action: turnstile });
    if (url.includes('emails/batch')) return Response.json({ data: [{ id: 'a' }, { id: 'b' }] });
    if (url.includes('resend.com/emails')) return Response.json({ id: 'a' });
    if (url.includes('/storage/v1/object/authenticated') || url.startsWith('https://files.')) return new Response(png, { headers: { 'content-type': 'image/png' } });
    if (url.includes('postforme.dev')) {
      if (/social-accounts/.test(url)) return Response.json({ data: [{ id: 'spc_ig', platform: 'instagram', username: 'x', profile_photo_url: null, status: 'connected' }], meta: {} });
      return Response.json(/social-posts(\/sp_1)?$/.test(url) ? post : { data: [], meta: {} });
    }
    if (/\/rest\/v1\/events\?/.test(url) && !init.method) return Response.json([upcoming]);
    if (/\/rest\/v1\/(admin_events|templates|featured|hosts|vendors|collaborators|venues|speakers)\?/.test(url) && /limit=500/.test(url)) return Response.json([]);
    return Response.json([{ id }]);
  }));
  return asked;
}
let turnstile = '';

const routes: string[] = [];
const watch = (message: unknown) => (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', route => {
  if (route.method !== 'HEAD') routes.push(route.method + ' ' + route.url);
});

async function send(route: string, settings: Case, change: Request = {}) {
  const [method, pattern] = route.split(' ');
  const { url = settings.url ?? pattern, body = settings.body, cookie = settings.cookie ?? session, type = settings.type } = change;
  turnstile = pattern === '/api/check-in/search' ? 'check-in' : pattern.split('/').at(-1)!;
  return createApi(env).inject({
    method: method as 'GET', url: url === '/not-an-id' ? pattern.replace(/:\w+/g, '1') : url,
    headers: { origin: site.url, ...(cookie && { cookie }), ...(type && { 'content-type': type }) },
    payload: (body ?? (method === 'POST' ? {} : undefined)) as object,
  });
}

beforeAll(async () => {
  // Fastify announces each new app, so the list comes from the real API.
  subscribe('fastify.initialization', watch);
  await createApi(env).ready();
  unsubscribe('fastify.initialization', watch);
  (cases['POST /api/subscribe/confirm'].body as { confirmation: string }).confirmation = await issueToken('jane@example.test', confirmationKey);
  const search = 'POST /api/check-in/search';
  // Its own event, because the website keeps a guest list for a moment.
  services({ ...cases[search].answers, walk_in_door: { ...door, luma_event: 'evt-0' } });
  site.turnstileSiteKey = 'test';
  (cases['POST /api/check-in/pick'].body as { ref: string }).ref = (await send(search, cases[search])).json().matches[0].ref;
  vi.unstubAllGlobals();
});
const siteKey = site.turnstileSiteKey;
beforeEach(() => { site.turnstileSiteKey = 'test'; vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(() => { site.turnstileSiteKey = siteKey; });

it('has a case for every endpoint, and none for endpoints that are gone', () => {
  expect(Object.keys(cases).sort()).toEqual([...new Set(routes)].sort());
});

describe.each(Object.entries(cases))('%s', (route, settings) => {
  it('works', async () => {
    const asked = services(settings.answers);
    const response = await send(route, settings);
    expect(response.statusCode, response.body).toBe(settings.status ?? 200);
    if (settings.asks) expect(asked.filter(call => call.includes(settings.asks!)), asked.join('\n')).not.toEqual([]);
    if (settings.returns) expect(response.json()).toMatchObject(settings.returns as object);
    expect(response.headers['cache-control']).toMatch(/no-store|private/);
  });

  it.runIf(settings.refuses)('refuses bad requests with a message', async () => {
    for (const [change, status] of settings.refuses!) {
      services(settings.answers);
      const response = await send(route, settings, change);
      expect(response.statusCode, JSON.stringify(change) + ' ' + response.body).toBe(status);
      expect(response.json().message).toEqual(expect.any(String));
    }
  });

  it('fails clearly while the service behind it is down', async () => {
    for (const failure of ['errors', 'offline'] as const) {
      services(settings.answers?.admin_session ? { admin_session: settings.answers.admin_session } : {}, failure);
      const response = await send(route, settings);
      if (settings.down) { expect(response.statusCode, failure).toBe(route.endsWith('/logout') && failure === 'offline' ? 503 : settings.down); continue; }
      expect(response.statusCode, failure + ' ' + response.body).toBeGreaterThanOrEqual(400);
      expect(response.body).not.toMatch(/internal detail|fetch failed|at \w+ \(/);
    }
  });

  const open = !route.includes('/api/admin') || /\/(login|logout|accept|enroll|challenge|verify)$/.test(route);
  it.skipIf(open)('is closed to anyone signed out or signed in with only a password', async () => {
    let asked = services();
    expect((await send(route, settings, { cookie: '' })).statusCode).toBe(401);
    expect(asked).toEqual([]);
    asked = services({ admin_session: { assurance: 'aal1' } });
    expect((await send(route, settings)).statusCode).toBe(401);
    expect(asked).toHaveLength(1);
  });
});

it('answers unknown endpoints with a message', async () => {
  services();
  for (const url of ['/api/unknown', '/api/admin/unknown']) {
    const response = await createApi(env).inject({ url, headers: { cookie: session } });
    expect([response.statusCode, response.json()]).toEqual([404, { message: expect.any(String) }]);
  }
});

it('never gives development the keys of live services', () => {
  const keys = ['LUMA_API_KEY', 'MAILCHIMP_API_KEY', 'RESEND_API_KEY', 'POST_FOR_ME_API_KEY'] as const;
  const development = withoutLiveServices({ ...env, ...config.env.staging.vars, ENVIRONMENT: 'staging' });
  for (const key of keys) expect(development[key]).toBeUndefined();
  expect(development.RATE_LIMITER).toBe(env.RATE_LIMITER);
  const production = withoutLiveServices({ ...env, ...config.vars });
  for (const key of keys) expect(production[key]).toBe(env[key]);
});
