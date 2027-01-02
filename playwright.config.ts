import { defineConfig, devices } from '@playwright/test';

const port = 18789;
const baseURL = `http://127.0.0.1:${port}`;
const vitePort = 18790;
const viteURL = `http://127.0.0.1:${vitePort}`;
const desktop = { viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: './tests/e2e',
  workers: 4,
  metadata: { viteURL },
  use: { baseURL, reducedMotion: 'reduce', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [{
    command: 'node tests/events-api.mjs',
    url: 'http://127.0.0.1:18791/rest/v1/events',
  }, {
    command: `npm run build:preview && npm run dev:worker -- --ip 127.0.0.1 --port ${port} --inspector-port 0 --show-interactive-dev-session=false --env-file /dev/null --var SUPABASE_URL:http://127.0.0.1:18791 --var SUPABASE_PUBLISHABLE_KEY:test --persist-to .wrangler/browser-tests`,
    url: baseURL + '/api/health',
    timeout: 120000,
    env: { CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false' },
  }, {
    command: `npx vite --host 127.0.0.1 --port ${vitePort} --strictPort`,
    url: viteURL,
    env: { THIRD_SPAECE_DEV_WORKER_URL: baseURL },
  }],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...desktop } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], ...desktop } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...desktop } },
    { name: 'android', use: devices['Pixel 7'] },
    { name: 'iphone', use: devices['iPhone 13'] },
    // The other specs already run at phone and desktop sizes in this browser.
    { name: 'ipad', use: devices['iPad (gen 7)'], testMatch: /(responsive|consistency)\.spec\.ts/ },
  ],
});
