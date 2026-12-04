// Helpers for the unhappy-path flows (08-unhappy-paths.spec.ts) and the replacement outward (09-replacement-outward.spec.ts):
// API fast-forwards to the state each story starts from (same calls as brightech-jms test/br11 / br12 / br13 e2e suites),
// and the BR-12 UI actions both specs share (register, authorise, receive + verify, inspect, dispose). Only THIS run's rows.
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { RUN, apiAs, companyId, drawer, go, sql, type Panel, type Team } from '../fx';
import { png } from './returns';

const pastIso = () => new Date(Date.now() - 5000).toISOString();

/** Receipt of `qty` into this company's MAIN_STORE (ledger RECEIPT, as the backend BR-12 suite does for its sale stock). */
export async function stockIn(t: Team, itemId: string, qty: number) {
  const co = await companyId();
  const main = (await sql<{ id: string }>(`SELECT id FROM fdn_inventory_locations WHERE company_id=$1 AND role='MAIN_STORE' ORDER BY code LIMIT 1`, [co]))[0].id;
  await apiAs(t.purchase, 'POST', '/inventory/receipts', {
    company_id: co, item_id: itemId, uom: 'NOS', qty, to_location_id: main, reference_id: randomUUID(),
  }, { idem: true });
}

export type Order = { soId: string; soNumber: string; solId: string };

/**
 * A VERIFIED BR-11 sales order of `qty` x `pricePaise` for `customerId` on `itemId`: enquiry -> priced quote -> issue -> send ->
 * ACCEPTED -> SO -> customer-PO authorisation -> Purchase verify (SO number). Nothing reserved / shipped.
 */
export async function verifiedOrder(t: Team, o: { customerId: string; itemId: string; qty: number; pricePaise: number; ref: string }): Promise<Order> {
  const co = await companyId();
  const validity = (await sql<{ d: string }>(`SELECT to_char(br08_local_today($1)+30,'YYYY-MM-DD') AS d`, [co]))[0].d;
  const enq = await apiAs(t.sales, 'POST', '/sales-enquiries', {
    customer_id: o.customerId, enquiry_channel: 'EMAIL', enquiry_details: `Need ${o.qty} units (${o.ref} ${RUN})`,
    source_evidence_uri: `s3://flow/${o.ref}-enq-${RUN}.eml`,
    lines: [{ product_description: 'Capacitor', item_id: o.itemId, requested_qty: o.qty, uom: 'NOS', desired_condition: 'NEW' }],
  });
  const q = await apiAs(t.purchase, 'POST', '/sales-quotes', {
    enquiry_id: enq.id, validity_until: validity, payment_terms: '30 days', delivery_terms: 'Ex-works', warranty_terms: '3 months', tax_terms: 'GST extra',
  });
  const rev = q.revisions[0];
  const qline = await apiAs(t.purchase, 'POST', `/sales-quote-revisions/${rev.id}/lines`, {
    item_id: o.itemId, product_condition: 'NEW', qty: o.qty, unit_price_paise: o.pricePaise, list_unit_price_paise: o.pricePaise,
    manufacturer: 'Flow Mfr', part_number: `CAP-${o.ref}`,
  });
  await apiAs(t.purchase, 'POST', `/sales-quote-revisions/${rev.id}/issue`);
  await apiAs(t.sales, 'POST', `/sales-quote-revisions/${rev.id}/dispatch`, { channel: 'EMAIL', recipient: 'buyer@flow.example' });
  await apiAs(t.sales, 'POST', `/sales-quote-revisions/${rev.id}/responses`, { response_kind: 'ACCEPTED' });
  const so = await apiAs(t.sales, 'POST', '/sales-orders', {
    quote_revision_id: rev.id, customer_order_reference: `PO-${o.ref}-${RUN}`, lines: [{ quote_line_id: qline.id, accepted_qty: o.qty }],
  });
  const ev = await apiAs(t.sales, 'POST', `/sales-orders/${so.id}/authorisations`, {
    source_kind: 'CUSTOMER_PO', source_reference: `PO-${o.ref}-${RUN}`, received_at: pastIso(), evidence_uri: `s3://flow/${o.ref}-po-${RUN}.pdf`,
  });
  await apiAs(t.purchase, 'POST', `/sales-orders/${so.id}/verify`, { authorisation_event_id: ev.id });
  const soNumber = (await sql<{ n: string }>(`SELECT sales_order_number AS n FROM br11_sales_orders WHERE id=$1`, [so.id]))[0].n;
  return { soId: so.id, soNumber, solId: so.lines[0].sales_order_line_id };
}

/** Ledger reservation of `qty` on a sales-order line (fdn_reserve; CONFIRMED). */
export async function reserve(t: Team, solId: string, qty: number) {
  const r = await apiAs<{ id: string; state: string }>(t.purchase, 'POST', `/sales-order-lines/${solId}/reservations`, { qty }, { idem: true });
  expect(r.state, `reservation of ${qty}`).toBe('CONFIRMED');
  return r;
}

type Po = { id: string; po_number: string; lines: { id: string }[] };

/**
 * A SALES_ORDER supplier PO of `qty` @ `rate` rupees from `supplier`: sales order -> L1 sourcing -> PO -> released ->
 * acknowledged -> shipment recorded (Stores receives it in the UI).
 */
export async function shippedSupplierPo(t: Team, o: {
  customerId: string; supplier: { id: string; legal_name: string }; itemId: string; qty: number; rate: number;
}): Promise<{ po: Po; soNumber: string }> {
  const order = await verifiedOrder(t, { customerId: o.customerId, itemId: o.itemId, qty: o.qty, pricePaise: o.rate * 100 * 2, ref: 'GRN' });
  const auth = await apiAs(t.purchase, 'POST', `/sales-order-lines/${order.solId}/sourcing-authorisations`, {
    quantity: o.qty, supplier_id: o.supplier.id, supplier_name: o.supplier.legal_name, supplier_unit_price: o.rate,
    supplier_offer_evidence_uri: `s3://flow/offer-${RUN}.pdf`, comparison_evidence_uri: `s3://flow/cmp-${RUN}.xlsx`, selected_rank: 1,
  });
  const po = await apiAs<Po>(t.purchase, 'POST', `/sales-orders/${order.soId}/purchase-orders`, { sourcing_authorisation_ids: [auth.id] });
  await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/release`);
  await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/acknowledge`, { supplier_reference: `ACK-U8-${RUN}` });
  await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/shipment`, { carrier: 'Flow Freight', awb_or_lr_number: `AWB-U8-${RUN}` });
  return { po, soNumber: order.soNumber };
}

/** The value of a kit pipeline "Count" (label + mono value) on the order page, e.g. count(page, 'Delivered'). */
export const pipelineCount = (page: Page, label: string) =>
  page.locator('div.shrink-0').filter({ has: page.getByText(label, { exact: true }) }).locator('span.font-mono');

/** A step whose API errors are a SOFT failure + `bug` annotation (the flow then continues through the API). */
export async function softStep(panel: Panel, title: string, bug: string, fn: () => Promise<void>) {
  await test.step(`[${panel.role}] ${title}`, async () => {
    panel.errors.length = 0;
    try {
      await fn();
    } finally {
      const path = test.info().outputPath(`soft-${panel.role.toLowerCase()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.png`);
      await panel.page.screenshot({ path, fullPage: true }).catch(() => { /* page closed */ });
      await test.info().attach(`[${panel.role}] ${title}`, { path, contentType: 'image/png' }).catch(() => { /* no file */ });
    }
    const seen = [...panel.errors];
    if (seen.length) test.info().annotations.push({ type: 'bug', description: `${bug} — saw: ${seen.join(' | ')}` });
    expect.soft(seen, `APP BUG: ${bug}`).toEqual([]);
  });
}

// ------------------------------------------------------------------ BR-12 UI actions shared by flows 8c and 9

/** SALES: Register customer return of `qty` on the sales order; returns the new case id (page is on /s/returns/:id). */
export async function registerReturn(sales: Panel, o: { soNumber: string; delivered: string; qty: number; reason: string; summary: string }) {
  const page = sales.page;
  await go(sales, '/s/returns');
  await page.getByRole('button', { name: 'Register return' }).first().click();
  const d = drawer(page, 'Register customer return');
  await d.getByPlaceholder('Search SO number, customer').fill(o.soNumber);
  await d.getByText(o.soNumber, { exact: true }).click();
  await expect(d.getByText(o.delivered)).toBeVisible();
  await d.getByLabel('Return qty').fill(String(o.qty));
  await d.getByLabel('Reason', { exact: true }).fill(o.reason);
  await d.getByRole('radio', { name: 'Defective' }).click();
  await d.getByRole('radio', { name: 'Email' }).click();
  await d.getByLabel('Complaint summary').fill(o.summary);
  return d;
}

/** PURCHASE: authorise the case (assigns the RMA). Returns the RMA number. */
export async function authoriseReturn(purchase: Panel, caseId: string, reason: string) {
  const page = purchase.page;
  await go(purchase, `/p/returns/${caseId}`);
  await page.getByRole('button', { name: 'Authorise / reject / hold' }).click();
  const d = drawer(page, 'Decide return request');
  await d.getByRole('radio', { name: 'Authorise' }).click();
  await d.getByLabel('Reason').fill(reason);
  await d.getByRole('button', { name: 'Authorise · assign RMA' }).click();
  await expect(d).toHaveCount(0);
  await expect(page.locator('h1').first()).toHaveText(/^RMA-BLR-\d{6}$/);
  return (await page.locator('h1').first().textContent())!.trim();
}

/** PURCHASE: record the receipt of `qty`, add the condition photo, verify -> QUARANTINE. */
export async function receiveAndVerify(purchase: Panel, qty: number) {
  const page = purchase.page;
  await page.getByRole('button', { name: 'Record receipt' }).click();
  const d = drawer(page, 'Record return receipt');
  await d.getByLabel('Received', { exact: true }).fill(String(qty));
  await d.getByRole('radio', { name: 'Damaged' }).click();
  await d.getByRole('button', { name: 'Record receipt' }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByText(/^RREC-BLR-\d{6}$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify · post to quarantine' })).toHaveCount(0); // photo gate
  await page.locator('input[type=file]').setInputFiles(png('return-condition.png'));
  await expect(page.getByText('1 photo', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Verify · post to quarantine' }).click();
  await expect(page.getByText('In quarantine · awaiting engineer inspection (Engineer role).')).toBeVisible();
}

/** ENGINEER (mobile): inspect the quarantined line of `rma` as Unfit. */
export async function inspectUnfit(engineer: Panel, o: { rma: string; caseId: string; line: string; fault: string }) {
  const page = engineer.page;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/jobs/returns');
  const card = page.getByRole('link').filter({ hasText: o.rma });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(o.line);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/jobs/returns/inspect/${o.caseId}/`));
  await page.getByRole('radio', { name: /^Unfit/ }).click();
  await page.getByLabel('Observed fault').fill(o.fault);
  await page.getByRole('button', { name: 'Record inspection' }).click();
  await expect(page).toHaveURL(/\/jobs\/returns$/);
  await expect(page.getByRole('link').filter({ hasText: o.rma })).toHaveCount(0);
}

/** PURCHASE: decide the disposition of the inspected line. */
export async function dispose(purchase: Panel, o: { kind: 'Credit' | 'Refund' | 'Replace'; qty: number; left: number; reason: string }) {
  const page = purchase.page;
  await page.reload();
  await page.getByRole('button', { name: `Decide disposition · ${o.left} left` }).click();
  const d = drawer(page, 'Decide disposition');
  await d.getByRole('radio', { name: o.kind, exact: true }).click();
  await d.getByLabel('Quantity').fill(String(o.qty));
  await d.getByLabel('Reason').fill(o.reason);
  await d.getByRole('button', { name: 'Record disposition' }).click();
  await expect(d).toHaveCount(0);
}
