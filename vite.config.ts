import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode, isSsrBuild }) => ({
  plugins: [solid({ ssr: true }), tailwindcss()],
  build: {
    outDir: `dist/${mode === 'local-preview' ? 'preview/' : ''}${isSsrBuild ? 'server' : 'client'}`,
    target: 'es2022',
    copyPublicDir: !isSsrBuild,
  },
  server: { proxy: { '/api': process.env.THIRD_SPAECE_DEV_WORKER_URL ?? 'http://127.0.0.1:8787' } },
}));
