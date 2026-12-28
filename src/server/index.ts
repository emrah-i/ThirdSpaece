import { hasSession } from './admin';
import { isAdminPath, redirectAdmin } from '../shared/adminRoutes';
import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import site from '../content/site.json';
import { eventPageFromFeed } from '../shared/events';
import { createApi } from './api';
import { eventFeed } from './events';
import type { WorkerEnv } from './env';

const bindings = env as WorkerEnv;
const api = createApi(bindings);
await api.ready();
api.server.listen(3000);
const handler = httpServerHandler({ port: 3000 });

async function eventPage(url: URL, env: WorkerEnv, id: string) {
  const page = eventPageFromFeed(await eventFeed(env, true, id), id);
  if (page.status === 'ready' && page.event.slug && page.event.slug !== id)
    return new Response(null, { status: 308, headers: { Location: '/events/' + page.event.slug + url.search } });
  const shell = await env.ASSETS.fetch(new URL('/event-detail', url.href));
  if (!shell.ok) return new Response('Event page unavailable.', { status: 503 });
  const headers = new Headers(shell.headers);
  headers.set('Cache-Control', 'no-store');
  headers.delete('Content-Length');
  headers.delete('ETag');
  headers.delete('Last-Modified');

  const status = page.status === 'ready' ? 200 : page.status === 'missing' ? 404 : 503;
  const title = (page.status === 'ready' ? page.event.title : page.status === 'missing' ? 'Event Not Found' : 'Event Unavailable') + ' | Third Spæce';
  const local = env.ENVIRONMENT === 'staging' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const canonical = new URL(url.pathname, local ? url.origin : site.url).href;
  const data = JSON.stringify(page).replaceAll('<', '\\u003c');
  return new HTMLRewriter()
    .on('#event-page-data', { element: element => { element.setInnerContent(data, { html: true }); } })
    .on('title', { element: element => { element.setInnerContent(title); } })
    .on('meta[property="og:title"]', { element: element => { element.setAttribute('content', title); } })
    .on('link[rel="canonical"]', { element: element => { element.setAttribute('href', canonical); } })
    .on('meta[property="og:url"]', { element: element => { element.setAttribute('content', canonical); } })
    .on('meta[name="robots"]', { element: element => {
      if (page.status === 'ready' && env.ENVIRONMENT === 'production') element.remove();
    } })
    .transform(new Response(shell.body, { status, headers }));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const production = env.ENVIRONMENT === 'production';
    if (production && url.origin !== site.url) return Response.redirect(site.url + url.pathname + url.search, 308);
    const path = url.pathname;
    if (isAdminPath(path)) {
      const headers = { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' };
      try {
        const redirect = redirectAdmin(url, await hasSession(env, request.headers.get('cookie') ?? undefined));
        if (redirect) return new Response(null, {status:302, headers:{...headers, Location:redirect}});
        const shell = await env.ASSETS.fetch(new URL('/admin', url));
        const result = new Response(shell.body, shell);
        for (const [key,value] of Object.entries(headers)) result.headers.set(key,value);
        // Only the portal uploads to Post for Me, so public pages keep the stricter policy.
        const policy = result.headers.get('Content-Security-Policy');
        if (policy && env.POST_FOR_ME_UPLOAD_ORIGIN)
          result.headers.set('Content-Security-Policy', policy.replace("connect-src 'self'", "connect-src 'self' " + env.POST_FOR_ME_UPLOAD_ORIGIN));
        return result;
      } catch {
        return new Response('Admin service unavailable. Try again.', {status:503, headers});
      }
    }
    const detail = /^\/events\/([^/]+)$/.exec(path);
    let response: Response;
    if (path.startsWith('/api/')) {
      response = await handler.fetch!(request, env, ctx);
    } else if (path === '/partners' || path === '/partners/') {
      response = new Response(null, { status: 308, headers: { Location: '/contact' + url.search } });
    } else if (path !== '/qr-code' && path.toLowerCase() === '/qr-code') {
      // The address may be typed or printed as /QR-code.
      response = new Response(null, { status: 308, headers: { Location: '/qr-code' + url.search } });
    } else if (path === '/event-detail') {
      response = new Response(null, { status: 302, headers: { Location: '/events' } });
    } else if (detail) {
      response = await eventPage(url, env, detail[1]);
    } else {
      response = await env.ASSETS.fetch(request);
    }
    if (production) return response;
    const result = new Response(response.body, response);
    result.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return result;
  },
} satisfies ExportedHandler<WorkerEnv>;
