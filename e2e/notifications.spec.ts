// In-app notification centre (backend migration 042): the bell in the desktop top nav and in the engineer's mobile app bar
// (src/layout/NotificationBell.tsx), and the admin Settings › Notifications tab.
// Per demo login: the bell renders, its panel opens and shows the empty state or alert rows, Escape closes it, and
// "Mark all read" clears the unread badge. Data-independent: a login with no unread alerts asserts the button is disabled and
// the badge hidden. Logins + password come from e2e/support.ts (PLAYWRIGHT_DEMO_PASSWORD, never hard-coded).
// "Mark all read" changes the demo user's read flags (POST /notifications/read-all) — nothing else is written.
import { expect, test, type Page } from '@playwright/test';
import { homeFor, navFor } from '../src/auth/access';
import type { Role } from '../src/api/types';
import { openAs } from './role-smoke';
import { API, DEMO_LOGINS, apiLogin, expectHealthy } from './support';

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

// ENGINEER: the bell is the Alerts tab of the engineer tab bar (EngineerShell), tested below.
for (const role of ROLES.filter((r) => r !== 'ENGINEER')) {
  test.describe(`${role} (${DEMO_LOGINS[role]}) · notifications`, () => {
    test('bell renders; panel opens with the empty state or rows; Escape closes it', async ({ page }) => {
      const errors = await openAs(page, role, homeFor(role as Role));
      await expectHealthy(page, errors);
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

// ------------------------------------------------------------------ P4 · nav tab count badges (backend 047)
// The badge on each pill = `fresh` from GET /notifications/nav-counts (work for THIS role that arrived since the user last
// opened that tab). Per role: the API only names this role's own tabs; every pill shows exactly its own count (hidden at
// 0); opening a badged tab clears its badge (POST /notifications/nav-seen). Writes only the demo user's "seen" stamps.
type NavCountsBody = { unread: number; tabs: { key: string; label: string; pending: number; fresh: number }[] };
for (const role of ROLES.filter((r) => r !== 'ENGINEER')) {
  test(`${role} · tab badges show only this role's own pending work and clear when the tab is opened`, async ({ page }) => {
    const first = page.waitForResponse((r) => r.url().endsWith('/api/notifications/nav-counts') && r.status() === 200);
    await openAs(page, role, homeFor(role as Role));
    const body = await (await first).json() as NavCountsBody;
    const own = new Set(navFor(role as Role).map((i) => i.to));
    // a key is one of this role's nav tabs, or a sub-tab inside one (e.g. /p/supply/quotes "Quotes to price")
    const ownOrSub = (k: string) => own.has(k) || [...own].some((to) => to !== '/' && k.startsWith(`${to}/`));
    for (const t of body.tabs) expect(ownOrSub(t.key), `${t.key} is not one of ${role}'s tabs`).toBe(true);

    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav).toBeVisible();
    const home = homeFor(role as Role);
    for (const item of navFor(role as Role)) {
      const t = body.tabs.find((x) => x.key === item.to);
      const pill = nav.getByRole('link', { name: new RegExp(`^${item.label}`) }).first();
      if (!t || t.fresh === 0 || item.to === home) {
        if (item.to !== home) await expect(pill.getByTestId(`nav-badge-${item.label}`)).toHaveCount(0);
        continue;
      }
      await expect(pill.getByTestId(`nav-badge-${item.label}`)).toHaveText(t.fresh > 99 ? '99+' : String(t.fresh));
    }

    // open the first badged tab: its badge clears
    const badged = body.tabs.find((t) => t.fresh > 0 && t.key !== home);
    if (badged) {
      const item = navFor(role as Role).find((i) => i.to === badged.key)!;
      const seen = page.waitForResponse((r) => r.url().endsWith('/api/notifications/nav-seen') && r.status() === 201);
      await nav.getByRole('link', { name: new RegExp(`^${item.label}`) }).first().click();
      await seen;
      await expect(nav.getByTestId(`nav-badge-${item.label}`)).toHaveCount(0);
    }
  });
}

test('ENGINEER · Alerts tab (with the unread badge) opens the full-screen alert list', async ({ page }) => {
  const errors = await openAs(page, 'ENGINEER', '/jobs');
  await expectHealthy(page, errors, { mobile: true });
  const tab = page.getByRole('navigation', { name: 'Engineer' }).getByRole('link', { name: /^Alerts/ });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(page).toHaveURL(/\/jobs\/alerts$/);
  const list = panel(page);
  await expect(list).toBeVisible();
  await expect(list.getByText("You're all caught up").or(list.getByRole('list', { name: 'Latest notifications' })).first()).toBeVisible();
  await expect(tab).toHaveAttribute('aria-current', 'page');
});

// Invoice reminders (backend 050) match the Finance screens: a product reminder names the customer + ORDER (the number the
// Product invoices list shows), its link opens that order's invoice preview, and the order is in the list. Read-only; skips
// (with a note) when the staging data has no open product reminder for DEMO-FIN.
test('FINANCE · product invoice reminder names customer + order, opens its preview, and the order is in Product invoices', async ({ page, request }) => {
  const s = await apiLogin(request, 'FINANCE');
  const res = await request.get(`${API}/api/notifications?page_size=100`, { headers: { authorization: `Bearer ${s.access_token}` } });
  expect(res.ok()).toBeTruthy();
  type Row = { notif_type: string; entity_table: string | null; entity_id: string | null; body: string | null; link: string | null; resolved_at: string | null };
  const rows = (await res.json()).rows as Row[];
  // no outward-only reminder is left open
  expect(rows.filter((r) => r.entity_table === 'br11_outward_batches' && !r.resolved_at)).toEqual([]);
  const open = rows.find((r) => r.notif_type === 'INVOICE_TO_RAISE' && r.entity_table === 'br11_sales_orders' && !r.resolved_at);
  test.skip(!open, 'no open product invoice reminder for DEMO-FIN on this database');
  const m = /^(.+) · order (SO-[A-Z]+-\d{6})( \(outward SOUT-[A-Z]+-\d{6}\)| \(advance confirmed\))?$/.exec(open!.body ?? '');
  expect(m, `reminder body "${open!.body}"`).not.toBeNull();
  const [, customer, so] = m!;
  expect(open!.link).toBe(`/f/invoices/preview/${open!.entity_id}`);

  const errors = await openAs(page, 'FINANCE', '/f');
  await expectHealthy(page, errors);
  await page.getByRole('searchbox', { name: 'Search invoice queue' }).fill(so);
  const row = page.getByRole('row').filter({ hasText: so });
  await expect(row).toBeVisible();
  await expect(row).toContainText(customer);
  await expect(row).toHaveAttribute('href', open!.link!); // the list row and the reminder open the same record

  // deep link straight from the reminder (no list state): the preview names the same order + customer, ready or blocked
  await page.goto(open!.link!);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(so);
  await expect(page.getByText(customer).first()).toBeVisible();
});
