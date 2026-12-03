// Playwright smoke tests (e2e/). Needs BOTH servers up: the API on :3000 and Vite on :5173 (see e2e/README.md).
// Headless Chromium, one worker (each role logs in once through POST /api/auth/login; serial keeps the login rate low and
// the refresh-token chain simple), retries 1, screenshot + trace kept on failure, HTML report in playwright-report/.
import { defineConfig, devices } from '@playwright/test';

// `npm run test:e2e:preview` builds the app and serves the production bundle on :4173 (vite preview, started by Playwright):
// about 4x faster than the dev server, which compiles modules per request. Default (`npm run test:e2e`) = the dev server.
const preview = process.env.PLAYWRIGHT_PREVIEW === '1' || process.env.npm_lifecycle_event === 'test:e2e:preview';

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/flows/**'], // the cross-role flow suite has its own config + disposable stack (playwright.flows.config.ts)
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? (preview ? 'http://localhost:4173' : 'http://localhost:5173'),
    headless: true,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: preview
    ? { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 120_000 }
    : undefined,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
