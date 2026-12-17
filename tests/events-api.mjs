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
    if (email !== 'editor@example.test' || password !== 'fixture-only') return response.writeHead(400).end();
    const token = crypto.randomUUID();
    sessions.set(token, { events: [], hosts: [], vendors: [], venues: [], speakers: [] });
    return json({ access_token: token, expires_in: 3600 });
  }
  const state = sessions.get(request.headers.authorization?.slice(7));
  if (state) {
    const key = url.pathname.split('/').at(-1);
    if (key === 'event_admins') return json([{ user_id: 'test' }]);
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
    if (request.method === 'GET') return json(state[key === 'admin_events' ? 'events' : key] ?? []);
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
    if (key === 'save_event') {
      if (state.events.some((e) => e.id === body.item.id && e.archived_at)) return response.writeHead(409).end();
      const item = { id: crypto.randomUUID(), ...body.item };
      state.events = [...state.events.filter((e) => e.id !== item.id), item];
      return json(item.id);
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
