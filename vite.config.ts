import { hasSession } from './src/server/admin';
import { isAdminPath, redirectAdmin } from './src/shared/adminRoutes';
import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import tailwindcss from '@tailwindcss/vite';
import { createApi } from './src/server/api';
import config from './wrangler.json';

const workerUrl = process.env.THIRD_SPAECE_DEV_WORKER_URL;

export default defineConfig(({ mode, isSsrBuild }) => ({
  plugins: [solid({ ssr: true }), tailwindcss(), {
    name: 'local-fastify',
    async configureServer(server) {
      const env = { ...config.env.staging.vars, ENVIRONMENT: 'staging' as const };
      const api = workerUrl ? null : createApi(env);
      await api?.ready();
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost');
        if (api && url.pathname.startsWith('/api/')) return api.routing(req, res);
        // Wrangler sees its own port. Translate only same-origin requests between loopback servers.
        if (workerUrl && url.pathname.startsWith('/api/admin/') &&
            /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(req.headers.origin || '') &&
            req.headers.origin === 'http://' + req.headers.host &&
            ['localhost', '127.0.0.1', '[::1]'].includes(new URL(workerUrl).hostname)) {
          req.headers.origin = new URL(workerUrl).origin;
        }
        if (!isAdminPath(url.pathname)) return next();
        res.setHeader('Cache-Control','no-store');
        res.setHeader('X-Robots-Tag','noindex, nofollow');
        try {
          const cookie = req.headers.cookie || '';
          const signedIn = workerUrl
            ? (await fetch(workerUrl + '/api/admin/session', {headers:{cookie}})).ok
            : await hasSession(env, cookie);
          const redirect = redirectAdmin(url, signedIn);
          if (redirect) return res.writeHead(302,{Location:redirect}).end();
          req.url = '/index.html';
          next();
        } catch { res.writeHead(503).end('Admin service unavailable. Try again.'); }
      });
      server.httpServer?.once('close', () => void api?.close());
    },
  }],
  build: {
    outDir: `dist/${mode === 'local-preview' ? 'preview/' : ''}${isSsrBuild ? 'server' : 'client'}`,
    target: 'es2022',
    copyPublicDir: !isSsrBuild,
  },
  server: { proxy: workerUrl ? { '/api': workerUrl } : undefined },
}));
