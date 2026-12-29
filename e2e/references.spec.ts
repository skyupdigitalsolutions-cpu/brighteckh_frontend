// Carry-forward of reference numbers (migration 057, 29 Dec 2026): a customer PO / DC no., a supplier reference and a part number
// are entered ONCE at their source step; every downstream screen shows them read-only (with where they came from) instead of
// asking again. The backend side (store once, read live, a correction propagates) is test/buy-to-order.e2e-spec.ts "R1" +
// the flow suite in brightech-jms.
// Read-only on staging: real records are opened and their detail response is given known reference values (so the assertion
// doesn't depend on what staging happens to hold); nothing is submitted, and every non-GET call is aborted.
import { expect, test, type Page } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy, type DEMO_LOGINS } from './support';

const PO_REF = 'PO-UI-4471';
const SUP_REF = 'ACK-UI-88';
const SUP_QUOTE = 'SQ-UI-9';
const PART = 'B41231-UI';

/** First row id of a list the role can read, or null (staging has none). */
async function firstId(page: Page, role: keyof typeof DEMO_LOGINS, path: string, key = 'id'): Promise<string | null> {
  const s = await apiLogin(page.request, role);
  const res = await page.request.get(`${API}/api${path}`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  if (!res.ok()) return null;
  const rows = ((await res.json()) as { rows?: Record<string, string>[] }).rows ?? [];
  return rows[0]?.[key] ?? null;
}

/** Block writes; give the record's detail GET the reference values via `patch` (the rest of the response is real). */
async function patchDetail(page: Page, glob: string, patch: (j: Record<string, unknown>) => void) {
  await page.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.fallback() : r.abort('blockedbyclient')));
  await page.route(glob, async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const res = await r.fetch();
    if (!res.ok()) return r.fulfill({ response: res });
    const j = (await res.json()) as Record<string, unknown>;
    patch(j);
    return r.fulfill({ response: res, json: j });
  });
}

const withPart = (lines: unknown, source: string) =>
  ((lines as Record<string, unknown>[] | undefined) ?? []).forEach((l) => { l.part_number = PART; l.part_source = source; });

test('Stores GRN: the supplier reference + quote no. Purchase recorded and the line part numbers show without re-entry', async ({ page }) => {
  const id = await firstId(page, 'STORES_QUALITY', '/stores/grns?page_size=1', 'grn_id');
  test.skip(!id, 'no GRN on staging');
  await patchDetail(page, `**/api/stores/grns/${id}`, (j) => {
    j.supplier_reference = SUP_REF; j.supplier_quote_refs = [SUP_QUOTE]; withPart(j.lines, 'SUPPLIER_QUOTE');
  });
  const errors = await openAs(page, 'STORES_QUALITY', `/st/grns/${id}`);
  await expectHealthy(page, errors);
  await expect(page.getByText(`Supplier ref ${SUP_REF}`).first()).toBeVisible();
  await expect(page.getByText(`Supplier quote ${SUP_QUOTE}`).first()).toBeVisible();
  const part = page.getByTestId('part-no').first();
  await expect(part).toContainText(PART);
  await expect(part).toContainText('from supplier quote');
  // read-only for Stores: no input carries these values
  await expect(page.locator(`input[value="${SUP_REF}"], input[value="${PART}"]`)).toHaveCount(0);
});

test('Purchase PO: supplier reference + quote no. in the header, part number on every line', async ({ page }) => {
  const id = await firstId(page, 'PURCHASE', '/purchase-orders?page_size=1');
  test.skip(!id, 'no PO on staging');
  await patchDetail(page, `**/api/purchase-orders/${id}`, (j) => {
    j.supplier_reference = SUP_REF; j.supplier_quote_refs = [SUP_QUOTE]; withPart(j.lines, 'ENGINEER_REQUEST');
  });
  const errors = await openAs(page, 'PURCHASE', `/p/orders/${id}`);
  await expectHealthy(page, errors);
  await expect(page.getByText(`supplier ref ${SUP_REF}`).first()).toBeVisible();
  await expect(page.getByText(`supplier quote ${SUP_QUOTE}`).first()).toBeVisible();
  await expect(page.getByTestId('part-no').first()).toContainText(PART);
  await expect(page.getByTestId('part-no').first()).toContainText("from engineer's request");
});

test('Sales order: the customer PO is shown and the evidence drawer reuses it (read-only, never typed twice)', async ({ page }) => {
  const id = await firstId(page, 'SALES', '/sales-supply/orders?page_size=1');
  test.skip(!id, 'no sales order on staging');
  await patchDetail(page, `**/api/sales-orders/${id}`, (j) => {
    j.customer_order_reference = PO_REF; j.customer_reference = PO_REF; j.customer_reference_source = 'SALES_ORDER';
    withPart(j.lines, 'ENQUIRY');
  });
  const errors = await openAs(page, 'SALES', `/s/orders/${id}`);
  await expectHealthy(page, errors);
  await expect(page.getByText(PO_REF).first()).toBeVisible();
  await expect(page.getByTestId('part-no').first()).toContainText(PART);
  await expect(page.getByTestId('part-no').first()).toContainText('from Sales enquiry');
  const attach = page.getByRole('button', { name: 'Attach', exact: true }).first();
  test.skip(!(await attach.count()), 'this order takes no more evidence (closed / cancelled)');
  await attach.click();
  const drawer = page.getByRole('dialog').first();
  await expect(drawer).toBeVisible();
  const ref = drawer.getByLabel('Reference');
  await expect(ref).toHaveValue(PO_REF);
  await expect(ref).toHaveAttribute('readonly', '');
  await expect(drawer.getByText('From the sales order')).toBeVisible();
});

test('Outward: the customer PO of its orders and the line part numbers show without re-entry', async ({ page }) => {
  const id = await firstId(page, 'PURCHASE', '/sales-supply/outwards?page_size=1');
  test.skip(!id, 'no outward on staging');
  await patchDetail(page, `**/api/sales-outwards/${id}`, (j) => {
    const orders = (j.orders as Record<string, unknown>[] | undefined) ?? [];
    j.orders = orders.length ? orders.map((o) => ({ ...o, customer_reference: PO_REF })) : [{ sales_order_id: null, sales_order_number: null, customer_reference: PO_REF }];
    withPart(j.lines, 'QUOTE');
  });
  const errors = await openAs(page, 'PURCHASE', `/p/supply/outwards/${id}`);
  await expectHealthy(page, errors);
  await expect(page.getByText(`customer PO ${PO_REF}`).first()).toBeVisible();
  await expect(page.getByTestId('part-no').first()).toContainText(PART);
});
