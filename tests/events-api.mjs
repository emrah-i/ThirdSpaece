import { createServer } from 'node:http';
import { sampleEvents } from '../scripts/sample-events.mjs';

// Playwright expects fixed event counts even after real events are published.
const suffixes = ['383c18', '68076a', '201750', '892cbb', 'a47023', 'c399f3',
  'ad2472', '086f18', 'f7e692', '3c3119', 'a54faf', 'c77c1b'];
const rows = sampleEvents().map((event, i) => ({
  ...event, slug: event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + suffixes[i],
})).sort((a, b) => a.start.localeCompare(b.start));
const sessions = new Map();
const refreshes = new Map();
/** Tokens for a session confirmed with a code. As in Supabase, the token itself says when that was, and renewing keeps it. */
function grant(session) {
  const claims = Buffer.from(JSON.stringify({ amr: [{ method: 'totp', timestamp: session.entered }] })).toString('base64url');
  const access_token = 'a.' + claims + '.' + crypto.randomUUID(), refresh_token = crypto.randomUUID();
  sessions.set(access_token, session);
  refreshes.set(refresh_token, session);
  return { access_token, refresh_token, expires_in: 3600 };
}
const imageFiles = new Map();
const links = new Map();
// Playwright runs this file with Node, so list the permissions here instead of importing TypeScript.
const areas = ['events', 'attendees', 'hosts', 'vendors', 'collaborators', 'venues', 'speakers', 'templates', 'subscribers', 'social'];
const all = areas.flatMap(area => ['create', 'read', 'update', 'delete', ...(['events', 'social'].includes(area) ? ['publish'] : [])].map(action => area + '.' + action));
const role = (name, permissions) => ({ id: crypto.randomUUID(), name, description: '', permissions });
// An invited person shares the store of the Owner who invited them.
const newStore = () => ({ templates: [], featured: [], events: [], attendance: [], hosts: [], vendors: [], collaborators: [], venues: [], speakers: [],
  admin_settings: [], staff: [], staff_roles: [
    role('Event Editor', all.filter(p => !/^attendees|^subscribers|^social|delete$|publish$/.test(p))),
    role('Viewer', all.filter(p => p.endsWith('.read') && !/^(subscribers|social)/.test(p))),
  ] });
function sessionFor(state) {
  if (state.aal === 'aal1') return { assurance: 'aal1' };
  if (!state.member) return { assurance: 'aal2', id: 'owner', owner: true, name: 'Owner', role: 'Owner', permissions: all };
  const person = state.store.staff.find(row => row.id === state.member);
  if (!person?.active) return null;
  const { name, permissions } = state.store.staff_roles.find(row => row.id === person.role_id);
  return { assurance: 'aal2', id: person.id, owner: false, name: person.name, role: name, permissions };
}
async function read(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return JSON.parse(body);
}
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const json = (data) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
    const { refresh_token } = await read(request);
    const session = refreshes.get(refresh_token);
    refreshes.delete(refresh_token);
    return session ? json(grant(session)) : response.writeHead(400).end('{}');
  }
  if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { email, password } = JSON.parse(body);
    if (!['editor@example.test', 'setup@example.test'].includes(email) || password !== 'fixture-only') return response.writeHead(400).end();
    const token = crypto.randomUUID();
    const factors = email.startsWith('setup') ? [] : [{ id: crypto.randomUUID(), status: 'verified', factor_type: 'totp' }];
    sessions.set(token, { factors, aal: 'aal1', store: newStore() });
    return json({ access_token: token, expires_in: 3600, user: { factors } });
  }
  if (url.pathname === '/auth/v1/verify') {
    const { token_hash } = await read(request);
    const link = links.get(token_hash);
    links.delete(token_hash);
    if (!link) return response.writeHead(403, { 'Content-Type': 'application/json' }).end('{}');
    const token = crypto.randomUUID();
    sessions.set(token, { factors: [], aal: 'aal1', ...link });
    return json({ access_token: token });
  }
  const session = sessions.get(request.headers.authorization?.slice(7));
  if (session) {
    const state = session.store;
    const key = url.pathname.split('/').at(-1);
    if (key === 'admin_session') return json(sessionFor(session));
    if (key === 'staff-accounts') {
      const { action, id = crypto.randomUUID(), name, email, role_id } = await read(request);
      if (action === 'delete') state.staff = state.staff.filter(row => row.id !== id);
      else {
        if (action === 'invite') {
          if (state.staff.some(row => row.email === email))
            return response.writeHead(409, { 'Content-Type': 'application/json' }).end('{"message":"This person already has an account."}');
          state.staff.push({ id, name, email, role_id, active: true, ready: false });
        } else state.staff.find(row => row.id === id).ready = false;
        const token = crypto.randomUUID();
        links.set(token, { store: state, member: id });
        return json({ id, email: state.staff.find(row => row.id === id).email, token, type: 'invite' });
      }
      return json({ id });
    }
    if (key === 'staff_list') return json(state.staff);
    if (key === 'staff') {
      Object.assign(state.staff.find(row => row.id === url.searchParams.get('user_id').slice(3)), await read(request));
      return json([{}]);
    }
    if (key === 'staff_roles' && request.method !== 'GET') {
      const id = url.searchParams.get('id')?.slice(3) ?? crypto.randomUUID();
      const previous = state.staff_roles.find(row => row.id === id);
      state.staff_roles = state.staff_roles.filter(row => row.id !== id);
      if (request.method !== 'DELETE') state.staff_roles.push({ id, ...previous, ...await read(request) });
      return json([{ id }]);
    }
    if (key === 'user' && request.method === 'PUT') {
      const { password } = await read(request);
      if (password.startsWith('password')) return response.writeHead(422, { 'Content-Type': 'application/json' }).end('{"error_code":"weak_password"}');
      return json({});
    }
    if (key === 'user') return json({ factors: session.factors });
    if (key === 'factors') {
      const id = crypto.randomUUID();
      session.factors = [{ id, status: 'unverified', friendly_name: 'Third Spæce Admin', factor_type: 'totp' }];
      return json({ id, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg"/>', secret: 'TESTONLY' } });
    }
    if (key === 'challenge') {
      session.challenge = crypto.randomUUID();
      return json({ id: session.challenge });
    }
    if (key === 'verify') {
      let body = '';
      for await (const chunk of request) body += chunk;
      const { challenge_id, code } = JSON.parse(body);
      if (challenge_id !== session.challenge || code !== '012345') return response.writeHead(400).end();
      session.challenge = null;
      session.factors[0].status = 'verified';
      if (session.member) state.staff.find(row => row.id === session.member).ready = true;
      return json(grant({ ...session, aal: 'aal2', entered: Math.floor(Date.now() / 1000) }));
    }
    if (url.pathname.startsWith('/storage/v1/bucket')) return json({ id: 'event-media' });
    if (url.pathname.startsWith('/storage/v1/object/')) {
      if (request.method === 'POST') {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        imageFiles.set(key, { data: Buffer.concat(chunks), type: request.headers['content-type'] });
        return json({ Key: key });
      }
      const file = imageFiles.get(key);
      if (!file) return response.writeHead(404).end();
      return response.writeHead(200, { 'Content-Type': file.type }).end(file.data);
    }
    if (key === 'logout') {
      sessions.delete(request.headers.authorization.slice(7));
      return json({});
    }
    if (key === 'admin_events') {
      const id = url.searchParams.get('id')?.slice(3);
      return json(state.events.filter(row => !id || row.id === id).map(({write_id, ...row}) => row));
    }
    if (key === 'event_attendees' && request.method === 'GET') {
      const id = url.searchParams.get('event_id')?.slice(3);
      return json(state.attendance.filter(row => !id || row.event_id === id));
    }
    if (request.method === 'GET') return json(state[key] ?? []);
    const id = url.searchParams.get('id')?.slice(3);
    const event = state.events.find((row) => row.id === id);
    const ended = event?.end && Date.parse(event.end) <= Date.now();
    if (request.method === 'DELETE') {
      if (key === 'event_attendees') {
        state.attendance = state.attendance.filter(row => row.id !== id);
        return json([{ id }]);
      }
      if (key === 'events' && ended && !event.archived_at) return response.writeHead(409).end();
      state[key] = state[key].filter((row) => row.id !== id);
      return json([{ id }]);
    }
    let bytes = '';
    for await (const chunk of request) bytes += chunk;
    const body = JSON.parse(bytes);
    if (key === 'events' && request.method === 'PATCH') {
      if (!event || !!event.archived_at === !!body.archived_at) return json([]);
      if (!ended) return response.writeHead(409).end();
      event.archived_at = body.archived_at;
      if (event.archived_at) {
        event.was_published = event.published;
        event.published = false;
      } else {
        event.published = event.was_published;
        event.was_published = null;
      }
      return json([{ id }]);
    }
    if (key === 'admin_settings') {
      state.admin_settings = [body];
      return json([body]);
    }
    if (key === 'mark_attendance') {
      const changed = state.attendance.filter(row => row.event_id === body.p_event && body.p_ids.includes(row.id) && !!row.manual_checked_in_at !== body.p_attended);
      for (const row of changed) row.manual_checked_in_at = body.p_attended ? new Date().toISOString() : null;
      return json(changed.map(row => row.id));
    }
    if (key === 'save_event_attendee') {
      const row = state.attendance.find(a => a.event_id === body.p_event && a.id === body.p_id);
      const event = state.events.find(e => e.id === body.p_event);
      if (!event) return response.writeHead(404).end();
      if (body.p_new && !row) {
        state.attendance.push({ id: body.p_id, event_id: event.id, imported: {}, edits: body.p_edits,
          manual_added: true, manual_checked_in_at: event.end && Date.parse(event.end) <= Date.now() ? new Date().toISOString() : null });
      } else if (!body.p_new && row) {
        row.edits = { ...row.edits, ...body.p_edits };
        if (body.p_attended !== null) row.manual_checked_in_at = body.p_attended ? new Date().toISOString() : null;
      }
      return json(null);
    }
    if (key === 'set_featured') {
      state.featured=body.slots.map((event_id,i)=>({event_id,position:i+1})).filter(p=>p.event_id);
      return json(null);
    }
    if (key === 'save_event_versioned') {
      const id = body.item.id ?? body.write_id.replaceAll('-', '');
      // Every sign-in starts an empty store. Signing in again while editing keeps the event being edited.
      const previous = state.events.find(e => e.id === id)
        ?? [...sessions.values()].flatMap(s => s.store.events).find(e => e.id === body.item.id);
      if (previous?.write_id === body.write_id) return json({ id, updated_at: previous.updated_at });
      if (previous?.archived_at || previous?.updated_at !== body.item.updated_at) return response.writeHead(409).end();
      const item = { ...body.item, id, updated_at: new Date().toISOString(), write_id: body.write_id,
        created_by: previous ? previous.created_by : session.member ?? 'owner' };
      if(item.published) item.slug=previous?.slug || 'coffee-and-conversation-afe239';
      state.events = [...state.events.filter((e) => e.id !== item.id), item];
      return json({ id, updated_at: item.updated_at });
    }
    const row = { id: id || crypto.randomUUID(), data: body.data };
    state[key] = [...state[key].filter((r) => r.id !== row.id), row];
    return json([row]);
  }
  if (url.pathname==='/rest/v1/home_photos') return json([]);
  if (request.method !== 'GET' || url.pathname !== '/rest/v1/events') {
    return response.writeHead(404).end();
  }
  // The people filter: one exact name in any role, with PostgREST's backslash escapes inside the quoted value.
  const person = url.searchParams.get('or')?.match(/^\(hosts\.cs\."((?:\\.|[^"\\])*)",vendors\.cs\./)?.[1];
  if (person) {
    const [{ name }] = JSON.parse(person.replace(/\\(.)/g, '$1'));
    const past = rows.filter(row => row.end <= url.searchParams.get('end').slice(4) &&
      (row.venue?.name === name || ['hosts', 'vendors', 'collaborators', 'speakers'].some(role => row[role]?.some(entry => entry.name === name))))
      .sort((a, b) => b.end.localeCompare(a.end));
    const limit = Number(url.searchParams.get('limit'));
    return response.writeHead(200, { 'Content-Type': 'application/json',
      'Content-Range': (past.length ? '0-' + (Math.min(limit, past.length) - 1) : '*') + '/' + past.length }).end(JSON.stringify(past.slice(0, limit)));
  }
  const lookup=url.searchParams.get('or')?.match(/id.eq.([\w-]+)/)?.[1];
  if (lookup === 'credits-aabbcc') return json([{ ...rows[0], id: 'credits', slug: lookup, vendors: null,
    collaborators: [
      { name: 'Alex Lee', role: 'Videographer', socialUrl: 'https://example.com/' },
      { name: 'Jamie', logo: '/images/coffee-meetup-560.webp', focus: '30% 70%', zoom: 1.5, fit: 'contain', role: null },
    ] }]);
  if (lookup === 'socials-ddeeff') return json([{ ...rows.at(-1), id: 'socials', slug: lookup, url: 'https://luma.com/example',
    location: 'Community Hall, 12 Main St, Arlington, VA', venue: { name: 'Community Hall', bio: 'A bright room for up to 80 people, two blocks from the Metro.', logo: '/images/workshop-560.webp', zoom: 1.4, socialLinks: [
      { platform: 'facebook', url: 'https://www.facebook.com/hall' }, { platform: 'website', url: 'https://hall.example/' }] },
    hosts: [{ name: 'Old Host', socialUrl: 'https://www.linkedin.com/company/old' }, { name: 'Cleared Host', socialLinks: [] },
      { name: 'Many Host', bio: 'We bring neighbors together over food, music and games. '.repeat(10), socialLinks: [
        { platform: 'instagram', url: 'https://www.instagram.com/first/' }, { platform: 'instagram', url: 'https://www.instagram.com/second/' },
        { platform: 'x', url: 'https://x.com/many' }] }],
    vendors: [{ name: 'One Vendor', socialLinks: [{ platform: 'threads', url: 'https://www.threads.com/@one' }] }],
    speakers: [
      { ...rows[0].speakers[0], name: 'Quiet Speaker', socialLinks: undefined },
      { ...rows[0].speakers[0], name: 'One Speaker', socialLinks: [{ platform: 'youtube', url: 'https://www.youtube.com/@one' }] },
      { ...rows[0].speakers[0], name: 'Many Speaker', socialLinks: [
        { platform: 'youtube', url: 'https://www.youtube.com/@many' }, { platform: 'tiktok', url: 'https://www.tiktok.com/@many' }] },
    ] }]);
  if (lookup === 'weekend-ddff11') return json([{ ...rows.at(-1), id: 'weekend', slug: lookup, title: 'Weekend Workshop',
    start: '2030-05-16T14:00:00Z', end: '2030-05-23T01:00:00Z', timeZone: 'America/New_York',
    days: [{ start: '2030-05-16T14:00:00Z', end: '2030-05-16T20:00:00Z' }, { start: '2030-05-22T22:00:00Z', end: '2030-05-23T01:00:00Z' }],
    agenda: [[0, 'Coffee'], [60, 'Morning session'], [9120, 'Evening session', 'Upstairs']] }]);
  if (lookup === 'recap-gallery-c7db21') return json([{...rows[0], id:'recap-gallery', slug:lookup,
    event_galleries:{photos:[{src:'/api/media/00000000-1111-2222-3333-444444444444.webp',
      alt:'Coffee at the table',caption:'Our first gathering',home:true}]}}]);
  if (lookup === 'legacy-link' || lookup === 'meetup-fa3902' ||
      url.searchParams.get('or')?.includes('legacy_slug.eq.meetup-2030-01-01)')) {
    return json([{...rows.at(-1),id:'legacy-link',slug:'meetup-fa3902',legacy_slug:'meetup-2030-01-01'}]);
  }
  const id = lookup ? 'eq.'+lookup : url.searchParams.get('id');
  const end = url.searchParams.get('end');
  const events = rows.filter((row) => (!id || id === 'eq.' + row.id || lookup === row.slug) && (!end || row.end > end.slice(3)));
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(events));
}).listen(18791, '127.0.0.1');
