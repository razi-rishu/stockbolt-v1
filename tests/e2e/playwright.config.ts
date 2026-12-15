/**
 * Browser smoke tests. The app is built in mode "teststack", so Vite reads
 * .env.teststack.local (written by `npm run stack:start`), and every request
 * to a host other than this machine is blocked (fixtures.ts).
 *
 *   npm run stack:start && npm run test:smoke && npm run stack:stop
 */
import { defineConfig } from '@playwright/test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const PORT = 5199;
// A real build, kept apart from dist/ (which may be the live or Android one).
const DIST = 'node_modules/.cache/smoke-dist';
const ci = !!process.env.CI;

export default defineConfig({
  testDir: HERE,
  testMatch: '*.spec.ts',
  outputDir: resolve(ROOT, 'test-results'),
  // One company, documents built on each other: in order, one at a time.
  workers: 1,
  retries: ci ? 1 : 0,
  forbidOnly: ci,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-GB',
    viewport: { width: 1366, height: 900 },
    // Locally the installed Edge is used, so nothing has to be downloaded.
    ...(ci ? {} : { channel: 'msedge' }),
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite build --mode teststack --outDir ${DIST} --emptyOutDir && npx vite preview --outDir ${DIST} --port ${PORT} --strictPort`,
    cwd: ROOT,
    url: `http://localhost:${PORT}`,
    timeout: 300_000,
    reuseExistingServer: false,
  },
});
