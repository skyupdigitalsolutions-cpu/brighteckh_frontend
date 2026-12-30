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

// ------------------------------------------------------------------ P4 · nav badges (backend 047, nested in 051)
// GET /notifications/nav-counts: `tabs` = one count per sub-tab route (leaf, with its `parent` pill), `groups` = one per pill
// (sum of its sub-tabs). Each pill shows its group's `fresh` (hidden at 0); opening a badged sub-tab clears it (POST
// /notifications/nav-seen {leaf}). Writes only the demo user's "seen" stamps.
type Leaf = { key: string; parent: string; label: string; pending: number; fresh: number };
type Group = { key: string; pending: number; fresh: number };
type NavCountsBody = { unread: number; tabs: Leaf[]; groups: Group[] };

// The top bar is one row (header change, 29 Dec 2026): pills that don't fit are not rendered in it, they sit in the "More"
// popover with their own badge. A pill's badge is looked up in the bar, else inside "More" (opened on demand).
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function settledNav(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  // the row is measured after mount / fonts: wait until the pill split stops changing
  let last = '';
  await expect.poll(async () => {
    const now = `${await nav.getByRole('link').count()}|${await page.getByTestId('nav-more').count()}`;
    const same = now === last; last = now; return same;
  }, { intervals: [250, 250, 250, 500, 500, 1000] }).toBe(true);
  return nav;
}
async function pillBadge(page: Page, label: string) {
  const nav = await settledNav(page);
  const inBar = nav.getByRole('link', { name: new RegExp(`^${esc(label)}`) });
  if (await inBar.count()) return inBar.first().getByTestId(`nav-badge-${label}`);
  const menu = page.getByTestId('nav-more-menu');
  if (!(await menu.isVisible())) await page.getByTestId('nav-more').click();
  await expect(menu).toBeVisible();
  return menu.getByRole('link', { name: new RegExp(`^${esc(label)}`) }).first().getByTestId(`nav-badge-${label}`);
}
for (const role of ROLES.filter((r) => r !== 'ENGINEER')) {
  test(`${role} · pill badges = sum of this role's sub-tabs; opening a badged sub-tab clears it`, async ({ page }) => {
    const first = page.waitForResponse((r) => r.url().endsWith('/api/notifications/nav-counts') && r.status() === 200);
    await openAs(page, role, homeFor(role as Role));
    const body = await (await first).json() as NavCountsBody;
    const own = new Set(navFor(role as Role).map((i) => i.to));
    for (const t of body.tabs) {
      expect(own.has(t.parent), `${t.key} sits under ${t.parent}, not one of ${role}'s pills`).toBe(true);
      expect(t.key === t.parent || t.key.startsWith(`${t.parent}/`), `${t.key} is not under ${t.parent}`).toBe(true);
    }
    for (const g of body.groups) {
      expect(g.fresh).toBe(body.tabs.filter((t) => t.parent === g.key).reduce((n, t) => n + t.fresh, 0));
    }

    await settledNav(page);
    const home = homeFor(role as Role);
    // "More" badge = sum of the pills it holds (the home pill never badges)
    const more = page.getByTestId('nav-more');
    if (await more.count()) {
      const label = (await more.getAttribute('aria-label')) ?? '';
      const moreLabel = label.split(':')[0];
      const hiddenLabels = label.slice(label.indexOf(':') + 1).split(',').map((x) => x.trim()).filter(Boolean);
      const sum = navFor(role as Role).filter((i) => hiddenLabels.includes(i.label) && i.to !== home)
        .reduce((n, i) => n + (body.groups.find((x) => x.key === i.to)?.fresh ?? 0), 0);
      const mb = more.getByTestId(`nav-badge-${moreLabel}`);
      if (sum > 0) await expect(mb).toHaveText(sum > 99 ? '99+' : String(sum));
      else await expect(mb).toHaveCount(0);
    }
    for (const item of navFor(role as Role)) {
      const g = body.groups.find((x) => x.key === item.to);
      const b = await pillBadge(page, item.label);
      if (!g || g.fresh === 0 || item.to === home) {
        if (item.to !== home) await expect(b).toHaveCount(0);
        continue;
      }
      await expect(b).toHaveText(g.fresh > 99 ? '99+' : String(g.fresh));
    }
    await page.keyboard.press('Escape');

    // open the first badged sub-tab (not the home page): its share leaves the pill badge
    const leaf = body.tabs.find((t) => t.fresh > 0 && t.parent !== home);
    if (leaf) {
      const item = navFor(role as Role).find((i) => i.to === leaf.parent)!;
      const group = body.groups.find((x) => x.key === leaf.parent)!;
      const seen = page.waitForRequest((r) => r.url().endsWith('/api/notifications/nav-seen') && r.postDataJSON()?.nav_key === leaf.key);
      await page.goto(leaf.key, { waitUntil: 'domcontentloaded' });
      await seen;
      const rest = group.fresh - leaf.fresh;
      const pb = await pillBadge(page, item.label);
      if (rest > 0) await expect(pb).toHaveText(rest > 99 ? '99+' : String(rest));
      else await expect(pb).toHaveCount(0);
    }
  });
}

// Nested badges, deterministic: the nav-counts response is mocked (no data written), so the numbers are known.
test('PURCHASE · pill shows the sum of its sub-tabs; each sub-tab shows its own; opening one clears only its share', async ({ page }) => {
  let ordersSeen = false;
  await page.route('**/api/notifications/nav-seen', async (r) => {
    if (r.request().postDataJSON()?.nav_key === '/p/supply/orders') ordersSeen = true;
    await r.fulfill({ status: 201, json: { nav_key: r.request().postDataJSON()?.nav_key, seen_at: new Date().toISOString() } });
  });
  await page.route('**/api/notifications/nav-counts', (r) => r.fulfill({ json: {
    unread: 0,
    tabs: [
      { key: '/p/supply/quotes', parent: '/p/supply', label: 'Enquiries awaiting a quote', pending: 2, fresh: 2 },
      { key: '/p/supply/orders', parent: '/p/supply', label: 'Orders', pending: 3, fresh: ordersSeen ? 0 : 3 },
      { key: '/p/returns', parent: '/p/returns', label: 'Customer returns', pending: 1, fresh: 1 },
      { key: '/p/returns/supplier', parent: '/p/returns', label: 'Supplier returns', pending: 4, fresh: 4 },
    ],
    groups: [
      { key: '/p/supply', pending: 5, fresh: ordersSeen ? 2 : 5 },
      { key: '/p/returns', pending: 5, fresh: 5 },
    ],
  } satisfies NavCountsBody }));

  await openAs(page, 'PURCHASE', '/p/returns/supplier');
  await expect(await pillBadge(page, 'Sales & Supply')).toHaveText('5');
  await expect(await pillBadge(page, 'Returns')).toHaveText('5');
  await page.keyboard.press('Escape');
  // sub-tabs of Returns: each its own count
  await expect(page.getByTestId('nav-badge-Customer returns (RMA)')).toHaveText('1');
  await expect(page.getByTestId('nav-badge-Supplier returns')).toHaveText('4');

  // open Sales & Supply › Orders: Orders is marked seen, Quotes to price keeps its badge, the pill drops to 2
  await page.goto('/p/supply/orders', { waitUntil: 'domcontentloaded' });
  await expect(await pillBadge(page, 'Sales & Supply')).toHaveText('2');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('nav-badge-Quotes to price')).toHaveText('2');
  await expect(page.getByTestId('nav-badge-Orders')).toHaveCount(0);
  expect(ordersSeen).toBe(true);
});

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
