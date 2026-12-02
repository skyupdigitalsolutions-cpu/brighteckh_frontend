// One smoke suite per role: log in as the role's demo user (API), then visit every nav pill route from
// src/auth/access.ts NAV (+ the role's sub-tab routes that have no pill of their own) and assert the page is healthy.
// Each test gets a fresh login + browser context: no refresh-token reuse between tests.
import { test, type Page } from '@playwright/test';
import type { Role } from '../src/api/types';
import { apiLogin, DEMO_LOGINS, expectHealthy, pillsFor, seedSession, trackPageErrors } from './support';

export async function openAs(page: Page, role: keyof typeof DEMO_LOGINS, path: string) {
  const session = await apiLogin(page.request, role);
  await seedSession(page, session);
  const errors = trackPageErrors(page);
  // No networkidle wait: some screens poll, and expectHealthy already waits for real content.
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  return errors;
}

export function roleSmoke(role: keyof typeof DEMO_LOGINS, extraRoutes: { path: string; label: string }[] = []) {
  const mobile = role === 'ENGINEER';
  const routes = [...pillsFor(role as Role).map((p) => ({ path: p.to, label: `pill · ${p.label}` })), ...extraRoutes];
  test.describe(`${role} (${DEMO_LOGINS[role]}) — ${routes.length} screens`, () => {
    for (const r of routes) {
      test(`${r.label} (${r.path}) renders`, async ({ page }) => {
        const errors = await openAs(page, role, r.path);
        await expectHealthy(page, errors, { mobile });
      });
    }
  });
}
