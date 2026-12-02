// Runs once before the smoke tests:
// 1. fail fast with a clear message when the API is down or PLAYWRIGHT_DEMO_PASSWORD is missing;
// 2. warm up Vite. The dev server compiles modules on the FIRST page load, which can take longer than a test's wait, and a
//    cold first test would look like a white screen. Load the app once and wait for it to render the login page.
import { chromium, request, type FullConfig } from '@playwright/test';
import { API } from './support';

export default async function globalSetup(config: FullConfig) {
  if (!process.env.PLAYWRIGHT_DEMO_PASSWORD) {
    throw new Error('Set PLAYWRIGHT_DEMO_PASSWORD (the demo logins\' password) before running the smoke tests — see e2e/README.md.');
  }
  const api = await request.newContext();
  try {
    const health = await api.get(`${API}/api/health`, { timeout: 10_000 });
    if (!health.ok()) throw new Error(`status ${health.status()}`);
  } catch (e) {
    throw new Error(`API not reachable at ${API}/api/health — start it first (brightech-jms: npm run start:dev). ${String(e)}`);
  } finally {
    await api.dispose();
  }

  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:5173';
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    try {
      await page.goto(`${baseURL}/login`, { timeout: 60_000 });
    } catch (e) {
      throw new Error(`UI not reachable at ${baseURL} — start Vite first (brightech-frontend: npm run dev). ${String(e)}`);
    }
    await page.waitForFunction(() => (document.getElementById('root')?.innerText.trim().length ?? 0) > 0, undefined, { timeout: 120_000 });
  } finally {
    await browser.close();
  }
}
