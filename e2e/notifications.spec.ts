// In-app notification centre (backend migration 042): the bell in the desktop top nav and in the engineer's mobile app bar
// (src/layout/NotificationBell.tsx), and the admin Settings › Notifications tab.
// Per demo login: the bell renders, its panel opens and shows the empty state or alert rows, Escape closes it, and
// "Mark all read" clears the unread badge. Data-independent: a login with no unread alerts asserts the button is disabled and
// the badge hidden. Logins + password come from e2e/support.ts (PLAYWRIGHT_DEMO_PASSWORD, never hard-coded).
// "Mark all read" changes the demo user's read flags (POST /notifications/read-all) — nothing else is written.
import { expect, test, type Page } from '@playwright/test';
import { homeFor } from '../src/auth/access';
import type { Role } from '../src/api/types';
import { openAs } from './role-smoke';
import { DEMO_LOGINS, expectHealthy } from './support';

const ROLES = Object.keys(DEMO_LOGINS) as (keyof typeof DEMO_LOGINS)[];

const bell = (page: Page) => page.locator('[data-notification-bell]').first();
const badge = (page: Page) => page.getByTestId('notification-badge');
const panel = (page: Page) => page.getByTestId('notification-panel');

async function openPanel(page: Page) {
  await bell(page).click();
  await expect(panel(page)).toBeVisible();
  // loaded = the empty state or at least one alert row (not the skeleton, not an error)
  const loaded = panel(page).getByText("You're all caught up").or(panel(page).getByRole('list', { name: 'Latest notifications' }));
  await expect(loaded.first()).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
}

for (const role of ROLES) {
  test.describe(`${role} (${DEMO_LOGINS[role]}) · notifications`, () => {
    test('bell renders; panel opens with the empty state or rows; Escape closes it', async ({ page }) => {
      const errors = await openAs(page, role, homeFor(role as Role));
      await expectHealthy(page, errors, { mobile: role === 'ENGINEER' });
      await expect(bell(page)).toBeVisible();
      await expect(bell(page)).toHaveAttribute('aria-label', /^Notifications/);

      await openPanel(page);
      const rows = panel(page).getByRole('list', { name: 'Latest notifications' }).getByRole('button');
      if (await rows.count()) {
        expect(await rows.count()).toBeLessThanOrEqual(20);
        await expect(rows.first().locator('time')).toBeVisible();
      }

      await page.keyboard.press('Escape');
      await expect(panel(page)).toBeHidden();
      await expect(bell(page)).toBeFocused();
    });

    test('"Mark all read" clears the badge', async ({ page }) => {
      await openAs(page, role, homeFor(role as Role));
      await expect(bell(page)).toBeVisible();
      await openPanel(page);
      const markAll = panel(page).getByRole('button', { name: 'Mark all read' });
      await expect(markAll).toBeVisible();
      if (await markAll.isEnabled()) {
        await markAll.click();
        await expect(badge(page)).toHaveCount(0);
        await expect(markAll).toBeDisabled();
        await expect(panel(page).locator('[data-unread]')).toHaveCount(0);
      } else {
        await expect(badge(page)).toHaveCount(0);
      }
      await expect(bell(page)).toHaveAttribute('aria-label', 'Notifications');
    });
  });
}

test('SYSTEM_ADMIN · Settings › Notifications tab renders', async ({ page }) => {
  // read-only: every non-GET API call is aborted, so nothing is saved or run
  await page.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort('blockedbyclient')));
  const errors = await openAs(page, 'SYSTEM_ADMIN', '/a/settings/notifications');
  await expectHealthy(page, errors);
  await expect(page.getByRole('switch', { name: /Send external notifications/ })).toBeVisible();
  await expect(page.getByText('Off = messages are only logged to the outbox')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Provider credentials' }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('combobox', { name: 'Outbox status' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run reminders now' })).toBeVisible();
});
