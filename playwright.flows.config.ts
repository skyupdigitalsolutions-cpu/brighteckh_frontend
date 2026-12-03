// Cross-role FLOW suite (e2e/flows): real multi-role workflows driven through the UI, one browser context per role.
// Runs against a DISPOSABLE stack only (e2e/flows/stack.mjs): throwaway Docker Postgres + the built API on :3100 + this app's
// production build served by `vite preview` on :4174 (compiled with VITE_API_BASE_URL = that API). Never the Neon dataset.
//   npm run test:e2e:flows            stack up -> build + preview -> flows -> stack down
//   FLOW_KEEP=1 npm run test:e2e:flows  leave the stack up afterwards (inspect the DB / API)
// Every test records video + trace (replay: npx playwright show-trace test-results/flows/<test>/trace.zip) and a screenshot
// per step; e2e/flows/matrix-reporter.ts prints the flow x role pass/fail matrix and writes test-results/flows/matrix.{json,md}.
import { defineConfig, devices } from '@playwright/test';

const API_PORT = Number(process.env.FLOW_API_PORT ?? 3100);
const UI_PORT = Number(process.env.FLOW_UI_PORT ?? 4174);

export default defineConfig({
  testDir: './e2e/flows',
  testMatch: /.*\.spec\.ts/,
  outputDir: './test-results/flows',
  globalSetup: './e2e/flows/global-setup.ts',
  globalTeardown: './e2e/flows/global-teardown.ts',
  timeout: 15 * 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0, // a flow is a story: a retry would hide a broken handoff
  reporter: [['list'], ['./e2e/flows/matrix-reporter.ts'], ['html', { open: 'never', outputFolder: 'playwright-report/flows' }]],
  use: {
    baseURL: `http://localhost:${UI_PORT}`,
    headless: true,
    viewport: { width: 1440, height: 900 },
    video: 'on',
    trace: 'on',
    screenshot: 'on',
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
  },
  webServer: {
    // Own output folder (dist-e2e) so the normal dist/ build is never overwritten with the test API origin.
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${UI_PORT} --strictPort`,
    url: `http://localhost:${UI_PORT}`,
    env: { VITE_API_BASE_URL: `http://localhost:${API_PORT}` },
    reuseExistingServer: !!process.env.FLOW_REUSE_UI,
    timeout: 240_000,
  },
  projects: [{ name: 'flows', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
