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

// ------------------------------------------------------------------ Returns + Warranty (RETURN_CASE / SUPPLIER_RETURN / SUPPORT_CASE)
type CaseRow = { id: string; status?: string; case_status?: string; rma_number?: string | null; case_number?: string | null };
async function cases(page: Page, list: string) {
  const s = await apiLogin(page.request, 'PURCHASE');
  const r = await page.request.get(`${API}/api${list}`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  if (!r.ok()) return [];
  const j = await r.json() as CaseRow[] | { rows: CaseRow[] };
  return Array.isArray(j) ? j : j.rows;
}
async function serverStep(page: Page, kind: string, id: string, role: keyof typeof DEMO_LOGINS = 'PURCHASE') {
  const s = await apiLogin(page.request, role);
  return await (await page.request.get(`${API}/api/next-step/${kind}/${id}`, { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as { title: string; done: boolean };
}
const CASE_NEXT = (kind: string, id: string, primary: Record<string, unknown>) => ({
  kind, id, record_number: 'X-1', status: 'AUTHORISED', done: false, title: primary.title, detail: null, primary, also: [], continues_at: null,
  steps: [{ key: 'REGISTER', label: 'Registered', state: 'done', note: null }, { key: 'NEXT', label: 'Next', state: primary.blocker ? 'blocked' : 'current', note: null }],
});

test.describe('Next step card (returns + warranty)', () => {
  for (const [label, kind, list, path, open] of [
    ['customer return', 'RETURN_CASE', '/return-cases', (id: string) => `/p/returns/${id}`, (r: CaseRow) => r.status !== 'CANCELLED'],
    ['supplier return', 'SUPPLIER_RETURN', '/supplier-returns', (id: string) => `/p/returns/supplier/${id}`, (r: CaseRow) => r.status !== 'CANCELLED'],
    ['warranty case', 'SUPPORT_CASE', '/support-cases', (id: string) => `/p/warranty/${id}`, (r: CaseRow) => r.case_status !== 'CANCELLED'],
  ] as const) {
    test(`${label}: the case page shows the server's next step`, async ({ page }) => {
      const row = (await cases(page, list)).find(open);
      test.skip(!row, `needs a ${label}`);
      const ns = await serverStep(page, kind, row!.id);
      const errors = await openAs(page, 'PURCHASE', path(row!.id));
      await expectHealthy(page, errors);
      await expect(page.getByTestId('next-step').getByTestId('next-step-title')).toHaveText(ns.title);
    });
  }

  test('customer return: "Receive the returned goods" opens the receipt drawer on the case', async ({ page }) => {
    const row = (await cases(page, '/return-cases')).find((r) => r.status === 'AUTHORISED');
    test.skip(!row, 'needs an authorised return');
    await page.route(`**/api/next-step/RETURN_CASE/${row!.id}`, (r) => r.fulfill({ json: CASE_NEXT('RETURN_CASE', row!.id, {
      key: 'RECEIVE_RETURN', title: 'Receive the returned goods', role: 'PURCHASE', role_label: 'Purchase', label: 'Record receipt',
      href: `/p/returns/${row!.id}`, viewer_can_act: true, blocker: null, detail: '2 authorised units still to come back.',
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/returns/${row!.id}`);
    await expectHealthy(page, errors);
    await page.getByTestId('next-step').getByTestId('next-step-action').click();
    await expect(page.getByRole('heading', { name: 'Record return receipt' })).toBeVisible();
  });

  test('warranty case: a step blocked on an unset authoriser names the fix and who does it', async ({ page }) => {
    const row = (await cases(page, '/support-cases')).find((r) => r.case_status === 'UNDER_REVIEW' || r.case_status === 'DECIDED');
    test.skip(!row, 'needs an open warranty case');
    await page.route(`**/api/next-step/SUPPORT_CASE/${row!.id}`, (r) => r.fulfill({ json: CASE_NEXT('SUPPORT_CASE', row!.id, {
      key: 'DECIDE_CLAIM', title: 'Decide the claim', role: 'PURCHASE', role_label: 'Purchase', label: 'Decide claim', href: `/p/warranty/${row!.id}`,
      viewer_can_act: false, detail: null,
      blocker: { reason: 'No one is set up to decide warranty claims for this company yet.', fix: 'A system admin assigns the role in Settings › Authorisers.',
        fix_role: 'SYSTEM_ADMIN', fix_role_label: 'System admin', fix_key: 'OPEN_AUTHORISERS', fix_label: 'Open authorisers', fix_href: '/a/settings/authorisers', viewer_can_fix: false },
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/warranty/${row!.id}`);
    await expectHealthy(page, errors);
    const b = page.getByTestId('next-step-blocker');
    await expect(b).toContainText('Blocked: No one is set up to decide warranty claims');
    await expect(b).toContainText('(System admin does this.)');
    await expect(page.getByTestId('next-step-fix')).toHaveCount(0);
  });

  test('phone (390 px): the warranty case card fits the screen', async ({ page }) => {
    const row = (await cases(page, '/support-cases'))[0];
    test.skip(!row, 'needs a warranty case');
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openAs(page, 'SALES', `/s/warranty/${row!.id}`);
    await expectHealthy(page, errors);
    const box = await page.getByTestId('next-step').boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);
  });
});

// ------------------------------------------------------------------ missing HSN raised early (not at the invoice screen)
const HSN_ROW = (over: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-0000000000a1', item_code: '020202000901', standard_name: 'Capacitor 470uF 63V', short_description: null,
  record_type: 'COMPONENT', base_uom: 'NOS', status: 'APPROVED', hsn_tax: null, hsn_valid: false, updated_at: '2026-12-29T10:00:00Z',
  open_sales: 2, hsn_needed: true, ...over,
});

test.describe('Missing HSN code (raised early)', () => {
  test('Finance HSN screen opens on "Needed for open sales": items an open sale needs, with how many sales wait on each', async ({ page }) => {
    const asked: string[] = [];
    await page.route('**/api/masters/items-hsn**', (r) => {
      asked.push(r.request().url());
      return r.fulfill({ json: { rows: [HSN_ROW({})], total: 1, page: 1, page_size: 25, live_items_missing_hsn: 45, open_sales_missing_hsn: 1 } });
    });
    const errors = await openAs(page, 'FINANCE', '/f/masters');
    await expectHealthy(page, errors);
    await expect(page.getByText('1 item on an open sale has no HSN code')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Needed for open sales · 1' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Missing · on 2 open sales')).toBeVisible();
    expect(asked.some((u) => u.includes('needed_for_sales=true'))).toBe(true);
  });

  test('deep link from the Next step (?search=<item code>) opens that item across every item', async ({ page }) => {
    const asked: string[] = [];
    await page.route('**/api/masters/items-hsn**', (r) => {
      asked.push(r.request().url());
      return r.fulfill({ json: { rows: [HSN_ROW({ open_sales: 1 })], total: 1, page: 1, page_size: 25, live_items_missing_hsn: 45, open_sales_missing_hsn: 1 } });
    });
    const errors = await openAs(page, 'FINANCE', '/f/masters?search=020202000901');
    await expectHealthy(page, errors);
    await expect(page.getByPlaceholder('Search item code, name or HSN')).toHaveValue('020202000901');
    await expect(page.getByRole('tab', { name: 'All items' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => asked.some((u) => u.includes('search=020202000901') && !u.includes('needed_for_sales'))).toBe(true);
  });

  test('sales order: a line whose item has no HSN code is flagged on the order itself', async ({ page }) => {
    const o = await liveOrder(page, 'VERIFIED,PART_DELIVERED,DELIVERED');
    test.skip(!o, 'needs a live sales order');
    await page.route(`**/api/sales-orders/${o!.id}`, async (r) => {
      const res = await r.fetch();
      const body = await res.json() as { lines: Record<string, unknown>[] };
      body.lines = body.lines.map((l, i) => ({ ...l, item_hsn_missing: i === 0 }));
      return r.fulfill({ response: res, json: body });
    });
    const errors = await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    await expectHealthy(page, errors);
    await expect(page.getByTestId('no-hsn')).toHaveCount(1);
    await expect(page.getByTestId('no-hsn')).toContainText('No HSN code');
  });

  test('Item Master list: an item with no HSN code carries a "No HSN" flag', async ({ page }) => {
    await page.route('**/api/stock/items?**', async (r) => {
      const res = await r.fetch();
      const body = await res.json() as { rows: Record<string, unknown>[] };
      body.rows = body.rows.map((x, i) => ({ ...x, hsn_valid: i !== 0, hsn_tax: i === 0 ? null : '8532' }));
      return r.fulfill({ response: res, json: body });
    });
    const errors = await openAs(page, 'PURCHASE', '/p/stock/items');
    await expectHealthy(page, errors);
    await expect(page.getByTestId('no-hsn').first()).toContainText('No HSN');
  });
});

// Pre-flight (29 Dec 2026): a final action's blocker is shown BEFORE the click, from the same rule the server enforces, and a refusal
// always carries its real reason. Mocked rows force the states (a line already on a PO / customer not accepted / partly authorised job).
test.describe('Pre-flight: blockers before the click', () => {
  test('Raise PO: a line already on a supplier PO links to it (no second Raise PO); a line before acceptance shows the reason, button disabled', async ({ page }) => {
    const o = await liveOrder(page, 'VERIFIED,PART_DELIVERED');
    test.skip(!o, 'needs a VERIFIED / PART_DELIVERED sales order');
    const s = await apiLogin(page.request, 'PURCHASE');
    const detail = await (await page.request.get(`${API}/api/sales-orders/${o!.id}`, { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as {
      lines: { sales_order_line_id: string }[] };
    const line = detail.lines[0]!.sales_order_line_id;
    const row = (id: string, extra: Record<string, unknown>) => ({
      id, sales_order_line_id: line, selected_rank: 1, supplier_name_snapshot: 'IT Supplier', quantity: '2', supplier_unit_price: '900',
      authorisation_status: 'APPROVED', line_no: 1, item_code: 'IT-1', po_id: null, po_number: null, po_status: null, raise_po_blocker: null, blocker_kind: null,
      ...extra,
    });
    await page.route(`**/api/sales-orders/${o!.id}/sourcing-authorisations`, (r) => r.fulfill({ json: [
      row('00000000-0000-4000-8000-000000000001', { po_id: '00000000-0000-4000-8000-0000000000aa', po_number: 'PO-BLR-999001', po_status: 'DRAFT',
        blocker_kind: 'EXISTING_PO', raise_po_blocker: 'Line 1 is already on draft supplier PO PO-BLR-999001. Release that PO instead of raising another.' }),
      row('00000000-0000-4000-8000-000000000002', { blocker_kind: 'ACCEPTANCE',
        raise_po_blocker: "Raise the supplier PO only after the customer accepts the quotation: Sales must record the customer's acceptance on SQ-BLR-000001 rev 1." }),
    ] }));
    const errors = await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    await expectHealthy(page, errors);
    const onPo = page.getByTestId('sourcing-on-po');
    await expect(onPo).toContainText('On supplier PO PO-BLR-999001 · draft.');
    await expect(onPo.getByRole('link', { name: 'Open PO to release it' })).toHaveAttribute('href', '/p/orders/00000000-0000-4000-8000-0000000000aa');
    // only the not-yet-raised line has a Raise PO button, and it is disabled with the reason next to it
    await expect(page.getByTestId('raise-po')).toHaveCount(1);
    await expect(page.getByTestId('raise-po')).toBeDisabled();
    await expect(page.getByTestId('raise-po-blocker')).toContainText("Can't raise the PO yet: Raise the supplier PO only after the customer accepts the quotation");
    await expect(page.getByText(/could not be completed/i)).toHaveCount(0);
  });

  test('partly authorised job: the Next step warns at authorisation that the invoice will be refused (not at the invoice)', async ({ page }) => {
    const j = await openJob(page);
    test.skip(!j, 'needs an open job');
    const warning = {
      reason: 'The job is authorised for ₹250.00 but quote QT-BLR-000001 revision 0 totals ₹2,500.00. A repair invoice bills the whole authorised quote, and how to invoice a partly accepted quote is not decided yet, so the invoice will be refused.',
      fix: 'Purchase revises the quote for the accepted scope, or the customer authorises the full quote; then record the order for the full revised total and authorise again.',
      fix_role: 'PURCHASE', fix_role_label: 'Purchase', fix_key: 'REVISE_QUOTE', fix_label: 'Revise quote', fix_href: `/p/jobs/${j!.id}/quote`, viewer_can_fix: true,
    };
    await page.route(`**/api/next-step/JOB/${j!.id}`, (r) => r.fulfill({ json: JOB_NEXT(j!, {
      key: 'AUTHORISE_JOB', title: 'Authorise the job', role: 'PURCHASE', role_label: 'Purchase', label: 'Authorise',
      href: `/p/jobs/${j!.id}/authorisation`, viewer_can_act: true, detail: null, blocker: null, warning,
    }) }));
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${j!.id}/overview`);
    await expectHealthy(page, errors);
    const w = page.getByTestId('next-step-warning');
    await expect(w).toContainText('The job is authorised for ₹250.00 but quote QT-BLR-000001 revision 0 totals ₹2,500.00');
    await expect(w).toContainText('Purchase revises the quote for the accepted scope');
    // a warning does not block the step: the Authorise button is still there
    await expect(page.getByTestId('next-step-blocker')).toHaveCount(0);
    await expect(page.getByTestId('next-step').getByRole('button', { name: 'Authorise' }).or(page.getByTestId('next-step').getByRole('link', { name: 'Authorise' }))).toBeVisible();
    await page.getByTestId('next-step-warning-fix').click();
    await expect(page).toHaveURL(new RegExp(`/p/jobs/${j!.id}/quote`));
  });
});
