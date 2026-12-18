import { createServer } from 'node:http';
import { sampleEvents } from '../scripts/sample-events.mjs';

// Playwright expects fixed event counts even after real events are published.
const rows = sampleEvents().sort((a, b) => a.start.localeCompare(b.start));
const sessions = new Map();
const imageFiles = new Map();
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const json = (data) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
  if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { email, password } = JSON.parse(body);
    if (!['editor@example.test', 'setup@example.test'].includes(email) || password !== 'fixture-only') return response.writeHead(400).end();
    const token = crypto.randomUUID();
    const factors = email.startsWith('setup') ? [] : [{ id: crypto.randomUUID(), status: 'verified', factor_type: 'totp' }];
    sessions.set(token, { factors, aal: 'aal1', events: [], hosts: [], vendors: [], venues: [], speakers: [] });
    return json({ access_token: token, expires_in: 3600, user: { factors } });
  }
  const state = sessions.get(request.headers.authorization?.slice(7));
  if (state) {
    const key = url.pathname.split('/').at(-1);
    if (key === 'admin_assurance') return json(state.aal);
    if (key === 'user') return json({ factors: state.factors });
    if (key === 'factors') {
      const id = crypto.randomUUID();
      state.factors = [{ id, status: 'unverified', friendly_name: 'Third Spæce Admin', factor_type: 'totp' }];
      return json({ id, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg"/>', secret: 'TESTONLY' } });
    }
    if (key === 'challenge') {
      state.challenge = crypto.randomUUID();
      return json({ id: state.challenge });
    }
    if (key === 'verify') {
      let body = '';
      for await (const chunk of request) body += chunk;
      const { challenge_id, code } = JSON.parse(body);
      if (challenge_id !== state.challenge || code !== '012345') return response.writeHead(400).end();
      state.challenge = null;
      state.factors[0].status = 'verified';
      const token = crypto.randomUUID();
      sessions.set(token, { ...state, aal: 'aal2' });
      return json({ access_token: token, expires_in: 3600 });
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
    if (key === 'admin_events') return json(state.events.map(({write_id, ...row}) => row));
    if (request.method === 'GET') return json(state[key] ?? []);
    const id = url.searchParams.get('id')?.slice(3);
    const event = state.events.find((row) => row.id === id);
    const ended = event?.end && Date.parse(event.end) <= Date.now();
    if (request.method === 'DELETE') {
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
    if (key === 'save_event_versioned') {
      const id = body.item.id ?? body.write_id.replaceAll('-', '');
      const previous = state.events.find(e => e.id === id);
      if (previous?.write_id === body.write_id) return json({ id, updated_at: previous.updated_at });
      if (previous?.archived_at || previous?.updated_at !== body.item.updated_at) return response.writeHead(409).end();
      const item = { ...body.item, id, updated_at: new Date().toISOString(), write_id: body.write_id };
      state.events = [...state.events.filter((e) => e.id !== item.id), item];
      return json({ id, updated_at: item.updated_at });
    }
    const row = { id: id || crypto.randomUUID(), data: body.data };
    state[key] = [...state[key].filter((r) => r.id !== row.id), row];
    return json([row]);
  }
  if (request.method !== 'GET' || url.pathname !== '/rest/v1/events') {
    return response.writeHead(404).end();
  }
  const id = url.searchParams.get('id');
  const end = url.searchParams.get('end');
  const events = rows.filter((row) => (!id || id === 'eq.' + row.id) && (!end || row.end > end.slice(3)));
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(events));
}).listen(18791, '127.0.0.1');
