// Shared Playwright helpers: API login per role + session seeding, and the "page is healthy" assertion.
//
// Auth (src/api/http.ts + src/auth/AuthProvider.tsx): the app keeps the ACCESS token in sessionStorage['bt.access'] and the
// REFRESH token in localStorage['bt.refresh']; on load AuthProvider calls GET /api/auth/me with them. Identity, role and
// company come from the token server-side. So a test gets tokens from POST /api/auth/login (login_id + password) and seeds
// both keys BEFORE the app boots. The seed runs only when the tab has no access token yet: the backend rotates refresh
// tokens and revokes the whole chain if an old one is replayed, so re-seeding on every navigation would log the tab out.
//
// The demo password comes from PLAYWRIGHT_DEMO_PASSWORD (never hard-coded). API origin: PLAYWRIGHT_API_URL, else
// VITE_API_BASE_URL, else http://localhost:3000.
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { navFor, type NavItem } from '../src/auth/access';
import type { Role } from '../src/api/types';

export const API = (process.env.PLAYWRIGHT_API_URL ?? process.env.VITE_API_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

export const DEMO_LOGINS: Record<Exclude<Role, 'EXTERNAL_COORD'>, string> = {
  ENGINEER: 'DEMO-ENG',
  PURCHASE: 'DEMO-PUR',
  SALES: 'DEMO-SAL',
  STORES_QUALITY: 'DEMO-STO',
  MANAGEMENT: 'DEMO-MGT',
  FINANCE: 'DEMO-FIN',
  SYSTEM_ADMIN: 'DEMO-ADM',
};

export type Session = { access_token: string; refresh_token: string; role: Role };

function demoPassword(): string {
  const p = process.env.PLAYWRIGHT_DEMO_PASSWORD;
  if (!p) throw new Error('Set PLAYWRIGHT_DEMO_PASSWORD (the demo logins\' password) before running the smoke tests.');
  return p;
}

/** POST /api/auth/login for the role's demo login; fails loudly when the API is down or the password is wrong. */
export async function apiLogin(request: APIRequestContext, role: keyof typeof DEMO_LOGINS): Promise<Session> {
  let res;
  try {
    res = await request.post(`${API}/api/auth/login`, { data: { login_id: DEMO_LOGINS[role], password: demoPassword() } });
  } catch (e) {
    throw new Error(`API not reachable at ${API} — start it first (npm run start:dev in brightech-jms). ${String(e)}`);
  }
  expect(res.status(), `login ${DEMO_LOGINS[role]} (${role}) — check PLAYWRIGHT_DEMO_PASSWORD and that the demo logins are seeded`).toBe(200);
  const body = await res.json() as { access_token: string; refresh_token: string };
  const me = await (await request.get(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${body.access_token}` } })).json() as { role: Role };
  expect(me.role, `${DEMO_LOGINS[role]} should be a ${role}`).toBe(role);
  return { ...body, role: me.role };
}

/** Seed the session into this page's storage before any app script runs (once per tab — see the header note). */
export async function seedSession(page: Page, s: Session) {
  await page.addInitScript(([access, refresh]) => {
    try {
      if (!window.sessionStorage.getItem('bt.access')) {
        window.sessionStorage.setItem('bt.access', access);
        window.localStorage.setItem('bt.refresh', refresh);
      }
    } catch { /* storage blocked: the test will fail on the login redirect */ }
  }, [s.access_token, s.refresh_token]);
}

/** Uncaught page errors (a crashed render leaves #root blank — the app has no error boundary). */
export function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const NOT_BUILT = /isn.t built yet|Nothing here for|Screen placeholder|placeholder$/i;

/**
 * The page mounted for this role: not redirected to /login, #root not blank, no "not built" placeholder, no uncaught error,
 * the role's shell is there (desktop top nav, or the engineer's mobile app bar) and the page shows SOMETHING users can read —
 * a page title plus one of: rows / a kit card / a heading / the loading, empty or error state. Data-independent on purpose.
 */
export async function expectHealthy(page: Page, errors: string[], opts: { mobile?: boolean } = {}) {
  await expect(page, 'redirected to /login — the seeded session was rejected').not.toHaveURL(/\/login(\?|$)/);
  // 1. #root rendered something (white-screen guard)
  await expect.poll(async () => (await page.locator('#root').innerText()).trim().length, { message: 'blank #root (white screen)' })
    .toBeGreaterThan(20);
  // 2. the role's shell
  if (opts.mobile) await expect(page.locator('header h1').first(), 'engineer app bar').toBeVisible();
  else await expect(page.getByRole('navigation', { name: 'Main' }), 'desktop top nav').toBeVisible();
  // 3. a page title + one recognisable content element (rows, table, card, state, form or list)
  await expect(page.locator('h1').first(), 'page title').toBeVisible();
  const content = page.locator([
    '[role="row"]', '[role="table"]', '[role="status"]', '[role="alert"]', '[role="tablist"]', 'section', 'table', 'form', 'ul li',
    'main h2', 'h2', 'h3',
    '.glass-strong', // the desktop kit's card / table surface (GlassCard, TableCard, StateCard, detail cards)
  ].join(', '));
  await expect(content.first(), 'no content element (rows / card / loading / empty / error state)').toBeVisible();
  // 4. never the "not built" placeholder, never an uncaught error
  await expect(page.getByText(NOT_BUILT), 'NotBuiltPage / placeholder rendered').toHaveCount(0);
  expect(errors, 'uncaught page errors').toEqual([]);
}

/** The role's nav pills (src/auth/access.ts NAV). */
export function pillsFor(role: Role): NavItem[] {
  return navFor(role); // incl. data-gated pills (e.g. Approvals): the route is mounted for the role either way
}
