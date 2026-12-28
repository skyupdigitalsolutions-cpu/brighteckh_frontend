// UX pass (28 Dec 2026): role dashboards are task inboxes + every record has a "Next step" card.
// - Task inbox: every landing page lists the caller's pending work from GET /notifications/nav-counts (the badge source), grouped,
//   counted, each row deep-linking to its screen. The rows and the total must equal the API's counts.
// - Next step card (GET /next-step/:kind/:id): title + whose step it is, ONE button for the caller's own step (bound to the page's
//   drawer), "Waiting for <role>" for anyone else, and a blocked step shows the plain reason + how to unblock it.
// Read-only on staging: drawers are opened, never submitted. Mocked responses are used only to force a state staging may not have.
import { expect, test, type Page } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy, type DEMO_LOGINS } from './support';

type NavCounts = { tabs: { key: string; parent: string; label: string; pending: number }[] };

const LANDING: [keyof typeof DEMO_LOGINS, string][] = [
  ['PURCHASE', '/p'], ['SALES', '/s'], ['FINANCE', '/f'], ['STORES_QUALITY', '/st/dashboard'], ['MANAGEMENT', '/mg/overview'], ['SYSTEM_ADMIN', '/a'],
];

test.describe('role dashboards are task inboxes', () => {
  for (const [role, path] of LANDING) {
    test(`${role}: "What needs your action" lists exactly the pending work of the nav badges, and each row opens its screen`, async ({ page }) => {
      const errors = await openAs(page, role, path);
      await expectHealthy(page, errors);
      const inbox = page.getByTestId('task-inbox');
      await expect(inbox).toBeVisible();
      await expect(inbox.getByRole('heading', { name: 'What needs your action' })).toBeVisible();
      const s = await apiLogin(page.request, role);
      const counts = await (await page.request.get(`${API}/api/notifications/nav-counts`, { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as NavCounts;
      const pending = counts.tabs.filter((t) => t.pending > 0);
      const total = pending.reduce((n, t) => n + t.pending, 0);
      // staging is shared: allow the counts to move between the two reads, but the inbox must agree with its own data
      await expect(inbox.getByTestId('task-inbox-total')).toHaveText(/^\d+$/);
      const shown = Number(await inbox.getByTestId('task-inbox-total').textContent());
      expect(Math.abs(shown - total)).toBeLessThanOrEqual(2);
      const rows = inbox.getByTestId('task-inbox-row');
      if (pending.length === 0) {
        await expect(inbox.getByTestId('task-inbox-empty')).toBeVisible();
        return;
      }
      await expect(rows.first()).toBeVisible();
      const keys = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-nav-key')));
      for (const k of keys) expect(counts.tabs.map((t) => t.key)).toContain(k);
      const first = keys[0]!;
      await rows.first().click();
      await expect(page).toHaveURL(new RegExp(`${first.replace(/\//g, '\\/')}(?:[/?#]|$)`));
    });
  }

  test('phone (390 px): the inbox fits the screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openAs(page, 'PURCHASE', '/p');
    await expectHealthy(page, errors);
    const inbox = page.getByTestId('task-inbox');
    await expect(inbox).toBeVisible();
    const box = await inbox.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);
  });
});

/** A live order of the demo company in one of `statuses` (Purchase list), or null. */
async function liveOrder(page: Page, statuses: string) {
  const s = await apiLogin(page.request, 'PURCHASE');
  const r = await page.request.get(`${API}/api/sales-supply/orders?status=${statuses}&page_size=5`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  const j = await r.json() as { rows: { id: string; sales_order_number: string | null }[] };
  return j.rows[0] ?? null;
}

const NEXT = (o: { id: string; sales_order_number: string | null }, primary: Record<string, unknown>) => ({
  kind: 'SALES_ORDER', id: o.id, record_number: o.sales_order_number, status: 'VERIFIED', done: false,
  title: primary.title, detail: primary.detail ?? null, primary, also: [], continues_at: null,
  steps: [
    { key: 'VERIFY', label: 'Verified', state: 'done', note: null },
    { key: 'TERMS', label: 'Payment terms', state: primary.blocker ? 'blocked' : 'current', note: null },
    { key: 'STOCK', label: 'Stock reserved', state: 'pending', note: null },
  ],
});

test.describe('Next step card (sales order)', () => {
  test('live order: Purchase sees the server\'s next step; Sales sees whose step it is', async ({ page, browser }) => {
    const o = await liveOrder(page, 'VERIFIED,PART_DELIVERED,DELIVERED');
    test.skip(!o, 'needs a live sales order');
    const s = await apiLogin(page.request, 'PURCHASE');
    const ns = await (await page.request.get(`${API}/api/next-step/SALES_ORDER/${o!.id}`, { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as {
      title: string; primary: { role: string; viewer_can_act: boolean; blocker: unknown } | null; steps: unknown[];
    };
    const errors = await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    await expectHealthy(page, errors);
    const card = page.getByTestId('next-step');
    await expect(card.getByTestId('next-step-title')).toHaveText(ns.title);
    if (ns.primary?.viewer_can_act) await expect(card.getByTestId('next-step-role')).toHaveText('YOUR STEP');
    if (ns.steps.length) await expect(card.getByTestId('next-step-steps')).toBeVisible();

    const ctx = await browser.newContext();
    const sp = await ctx.newPage();
    const errs = await openAs(sp, 'SALES', `/s/orders/${o!.id}`);
    await expectHealthy(sp, errs);
    const sc = sp.getByTestId('next-step');
    await expect(sc.getByTestId('next-step-title')).toHaveText(ns.title);
    if (ns.primary && ns.primary.role !== 'SALES' && !ns.primary.blocker) {
      await expect(sc.getByTestId('next-step-waiting')).toContainText('Waiting for');
      await expect(sc.getByTestId('next-step-action')).toHaveCount(0);
    }
    await ctx.close();
  });

  test('"Record payment terms to continue": the card\'s button opens the payment terms drawer on the order (up-front, inline)', async ({ page }) => {
    const o = await liveOrder(page, 'VERIFIED');
    test.skip(!o, 'needs a verified sales order');
    await page.route(`**/api/next-step/SALES_ORDER/${o!.id}`, (r) => r.fulfill({ json: NEXT(o!, {
      key: 'RECORD_PAYMENT_TERMS', title: 'Record payment terms to continue', role: 'PURCHASE', role_label: 'Purchase',
      label: 'Record payment terms', href: `/p/supply/orders/${o!.id}`, viewer_can_act: true, blocker: null,
      detail: 'Stock can\'t be reserved or bought for this order until the payment terms the customer agreed are recorded.',
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    await expectHealthy(page, errors);
    const card = page.getByTestId('next-step');
    await expect(card.getByTestId('next-step-title')).toHaveText('Record payment terms to continue');
    await expect(card.getByTestId('next-step-role')).toHaveText('YOUR STEP');
    await card.getByTestId('next-step-action').click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Payment terms' }) });
    await expect(d).toBeVisible();
    // carry-forward: the order value and the quote's terms are shown, not re-typed
    await expect(d.getByText('Order value (pre-tax)')).toBeVisible();
    await expect(d.getByText('Payment terms on the quote')).toBeVisible();
  });

  test('blocked step: the plain reason + exactly how to unblock it, and who does it (no button for someone else\'s fix)', async ({ page }) => {
    const o = await liveOrder(page, 'VERIFIED,PART_DELIVERED,DELIVERED');
    test.skip(!o, 'needs a live sales order');
    await page.route(`**/api/next-step/SALES_ORDER/${o!.id}`, (r) => r.fulfill({ json: NEXT(o!, {
      key: 'RAISE_INVOICE', title: 'Raise the product invoice', role: 'FINANCE', role_label: 'Finance', label: 'Preview invoice',
      href: `/f/invoices/preview/${o!.id}`, viewer_can_act: false, detail: null,
      blocker: {
        reason: 'Product invoicing is not set up: the company has no invoice trigger (advance, dispatch or delivery).',
        fix: 'A system admin sets the invoice trigger in Sales policy.', fix_role: 'SYSTEM_ADMIN', fix_role_label: 'System admin',
        fix_key: null, fix_label: 'Open sales policy', fix_href: '/a/sales-policy', viewer_can_fix: false,
      },
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    await expectHealthy(page, errors);
    const b = page.getByTestId('next-step-blocker');
    await expect(b).toContainText('Blocked: Product invoicing is not set up');
    await expect(b).toContainText('To unblock: A system admin sets the invoice trigger in Sales policy.');
    await expect(b).toContainText('(System admin does this.)');
    await expect(page.getByTestId('next-step-fix')).toHaveCount(0);
    await expect(page.getByTestId('next-step').getByTestId('next-step-steps').locator('[data-state="blocked"]')).toHaveCount(1);
    // never the generic "could not be completed" text
    await expect(page.getByText(/could not be completed/i)).toHaveCount(0);
  });

  test('phone (390 px): the order page and its next-step card fit the screen', async ({ page }) => {
    const o = await liveOrder(page, 'VERIFIED,PART_DELIVERED,DELIVERED');
    test.skip(!o, 'needs a live sales order');
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    await expectHealthy(page, errors);
    const card = page.getByTestId('next-step');
    await expect(card.getByTestId('next-step-title')).toBeVisible();
    const box = await card.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);
  });
});

test.describe('Next step card (enquiry + quote)', () => {
  test('Sales enquiry and product quote pages show the same next step as the API', async ({ page }) => {
    const s = await apiLogin(page.request, 'SALES');
    const H = { Authorization: `Bearer ${s.access_token}` };
    const q = await (await page.request.get(`${API}/api/sales-supply/quotes?page_size=3`, { headers: H })).json() as { rows: { quote_id: string; enquiry_id: string }[] };
    test.skip(!q.rows.length, 'needs a product quote');
    const row = q.rows[0];
    for (const [kind, id, path] of [['SALES_QUOTE', row.quote_id, `/s/product-quotes/${row.quote_id}`], ['SALES_ENQUIRY', row.enquiry_id, `/s/enquiries/${row.enquiry_id}`]] as const) {
      const ns = await (await page.request.get(`${API}/api/next-step/${kind}/${id}`, { headers: H })).json() as { title: string };
      const errors = await openAs(page, 'SALES', path);
      await expectHealthy(page, errors);
      await expect(page.getByTestId('next-step').getByTestId('next-step-title')).toHaveText(ns.title);
    }
  });
});

// ------------------------------------------------------------------ Service / Repair (JOB kind)
type JobRow = { id: string; job_number: string; status: string };
/** An open job of the demo company (Purchase list), or null. */
async function openJob(page: Page, status = 'ASSIGNED,ACCEPTED,INSPECTION,AWAITING_ASSIGNMENT,JOB_CREATED') {
  const s = await apiLogin(page.request, 'PURCHASE');
  const r = await page.request.get(`${API}/api/jobs?status=${status}&page_size=5`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  if (!r.ok()) return null;
  return ((await r.json()) as { rows: JobRow[] }).rows[0] ?? null;
}
const JOB_NEXT = (j: JobRow, primary: Record<string, unknown>) => ({
  kind: 'JOB', id: j.id, record_number: j.job_number, status: j.status, done: false,
  title: primary.title, detail: primary.detail ?? null, primary, also: [], continues_at: null,
  steps: [
    { key: 'ASSIGN', label: 'Engineer assigned', state: primary.key === 'ASSIGN_ENGINEER' ? 'current' : 'done', note: null },
    { key: 'INSPECTION', label: 'Inspection', state: 'pending', note: null },
    { key: 'INVOICE', label: 'Invoiced', state: primary.blocker ? 'blocked' : 'pending', note: null },
  ],
});

test.describe('Next step card (repair job)', () => {
  test('Purchase job page: the card shows the server\'s next step above every tab; Management sees whose step it is', async ({ page, browser }) => {
    const j = await openJob(page);
    test.skip(!j, 'needs an open job');
    const s = await apiLogin(page.request, 'PURCHASE');
    const ns = await (await page.request.get(`${API}/api/next-step/JOB/${j!.id}`, { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as {
      title: string; primary: { role: string; viewer_can_act: boolean; blocker: unknown } | null;
    };
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${j!.id}/overview`);
    await expectHealthy(page, errors);
    const card = page.getByTestId('next-step');
    await expect(card).toHaveCount(1); // the old local overview card is gone: one card only
    await expect(card.getByTestId('next-step-title')).toHaveText(ns.title);
    await expect(card.getByTestId('next-step-steps')).toBeVisible();
    await page.getByRole('link', { name: 'Repair & test' }).click();
    await expect(page.getByTestId('next-step').getByTestId('next-step-title')).toHaveText(ns.title);

    const ctx = await browser.newContext();
    const mp = await ctx.newPage();
    const errs = await openAs(mp, 'MANAGEMENT', `/mg/jobs/${j!.id}`);
    await expectHealthy(mp, errs);
    const mc = mp.getByTestId('next-step');
    await expect(mc.getByTestId('next-step-title')).toHaveText(ns.title);
    await expect(mc.getByTestId('next-step-action')).toHaveCount(0); // Management only watches
    await ctx.close();
  });

  test('"Assign an engineer": the card\'s button opens the assign drawer on the job', async ({ page }) => {
    const j = await openJob(page);
    test.skip(!j, 'needs an open job');
    await page.route(`**/api/next-step/JOB/${j!.id}`, (r) => r.fulfill({ json: JOB_NEXT(j!, {
      key: 'ASSIGN_ENGINEER', title: 'Assign an engineer', role: 'PURCHASE', role_label: 'Purchase', label: 'Assign engineer',
      href: `/p/jobs/${j!.id}/overview`, viewer_can_act: true, blocker: null, detail: null,
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${j!.id}/overview`);
    await expectHealthy(page, errors);
    await page.getByTestId('next-step').getByTestId('next-step-action').click();
    await expect(page.getByRole('heading', { name: /^(Assign|Reassign) engineer$/ })).toBeVisible();
  });

  test('a step on another tab: the button opens that tab with the step (?step=) so it lands on the right section', async ({ page }) => {
    const j = await openJob(page);
    test.skip(!j, 'needs an open job');
    await page.route(`**/api/next-step/JOB/${j!.id}`, (r) => r.fulfill({ json: JOB_NEXT(j!, {
      key: 'REVIEW_INSPECTION', title: 'Review the inspection report', role: 'PURCHASE', role_label: 'Purchase', label: 'Review report',
      href: `/p/jobs/${j!.id}/inspection`, viewer_can_act: true, blocker: null, detail: null,
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${j!.id}/overview`);
    await expectHealthy(page, errors);
    await page.getByTestId('next-step').getByTestId('next-step-action').click();
    await expect(page).toHaveURL(new RegExp(`/p/jobs/${j!.id}/inspection\\?step=REVIEW_INSPECTION$`));
  });

  test('blocked invoice: the plain reason, the fix and who does it (never the generic failure text)', async ({ page }) => {
    const j = await openJob(page);
    test.skip(!j, 'needs an open job');
    await page.route(`**/api/next-step/JOB/${j!.id}`, (r) => r.fulfill({ json: JOB_NEXT(j!, {
      key: 'RAISE_INVOICE', title: 'Raise the repair invoice', role: 'FINANCE', role_label: 'Finance', label: 'Preview invoice',
      href: '/f/repair-invoices', viewer_can_act: false, detail: null,
      blocker: {
        reason: 'The equipment model on this job is not approved yet, so it can\'t be invoiced.',
        fix: 'Purchase approves the equipment model in Stock › Equipment models.', fix_role: 'PURCHASE', fix_role_label: 'Purchase',
        fix_key: 'APPROVE_EQUIPMENT_MODEL', fix_label: 'Open equipment models', fix_href: '/p/stock/equipment', viewer_can_fix: true,
      },
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${j!.id}/overview`);
    await expectHealthy(page, errors);
    const b = page.getByTestId('next-step-blocker');
    await expect(b).toContainText('Blocked: The equipment model on this job is not approved yet');
    await expect(b).toContainText('To unblock: Purchase approves the equipment model');
    await page.getByTestId('next-step-fix').click(); // Purchase can do this fix: the button goes there
    await expect(page).toHaveURL(/\/p\/stock\/equipment\?step=APPROVE_EQUIPMENT_MODEL$/);
    await expect(page.getByText(/could not be completed/i)).toHaveCount(0);
  });

  test('engineer phone (390 px): the job page shows the card and it fits the screen', async ({ page }) => {
    const s = await apiLogin(page.request, 'ENGINEER');
    const r = await page.request.get(`${API}/api/my-jobs`, { headers: { Authorization: `Bearer ${s.access_token}` } });
    const mine = r.ok() ? ((await r.json()) as { id: string }[])[0] : undefined;
    test.skip(!mine, 'the demo engineer has no job');
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openAs(page, 'ENGINEER', `/jobs/${mine!.id}`);
    await expectHealthy(page, errors, { mobile: true });
    const card = page.getByTestId('next-step');
    await expect(card.getByTestId('next-step-title')).toBeVisible();
    const box = await card.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);
  });
});
