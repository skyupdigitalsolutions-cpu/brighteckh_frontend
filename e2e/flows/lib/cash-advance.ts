// Helpers for flows 5 (cash bill) and 6 (advance payment): the BR-11 sale through the UI as flow 2 drives it (Sales enquiry ->
// Purchase quote -> Sales send / ACCEPTED / draft SO + customer PO -> Purchase verify -> terms -> outward -> dispatch), with
// stock put into MAIN STORE by a labelled (api) receipt (the supplier PO / GRN path is flow 2's story, not these).
// Only this run's rows are written; company config is never changed (see ensureProductInvoicingConfig in ./sales).
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  apiAs, apiStep, companyId, drawer, go, RUN, rupees, sql, step, type Panel, type Team, type User,
} from '../fx';
import { attachPng, invoiceTrigger, note, pickOption, type SaleItem } from './sales';

export type Cust = { id: string; customer_code: string; customer_name: string };

/** An APPROVED customer of this run WITHOUT a GSTIN (Karnataka address): the no-GST cash-bill case of migration 028. */
export async function createCashCustomer(label: string): Promise<Cust> {
  const co = await companyId();
  return (await sql<Cust>(
    `INSERT INTO customers(company_id,customer_code,customer_name,status,gstin,state_code,billing_address,credit_days)
     VALUES ($1,$2,$3,'APPROVED',NULL,'29','Flow walk-in address, Bengaluru',0) RETURNING id, customer_code, customer_name`,
    [co, `FL-CUST-${label}-${RUN}`, `Flow Cash Customer ${label} ${RUN}`]))[0];
}

/** `qty` units of this run's item into MAIN STORE (inventory ledger RECEIPT, Purchase). Precondition only. */
export async function stockItem(purchase: User, itemId: string, qty: number) {
  const co = await companyId();
  const main = (await sql<{ id: string }>(
    `SELECT id FROM fdn_inventory_locations WHERE company_id=$1 AND role='MAIN_STORE' ORDER BY code LIMIT 1`, [co]))[0].id;
  await apiAs(purchase, 'POST', '/inventory/receipts', {
    company_id: co, item_id: itemId, uom: 'NOS', qty, to_location_id: main, reference_id: randomUUID(),
  }, { idem: true });
}

const plusDaysIst = (d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + d * 864e5));

/** The value next to an order-header meta label (MetaItem: label <p> then the value element). First match = the header. */
export const metaOf = (p: Panel, label: string) =>
  p.page.getByText(label, { exact: true }).first().locator('xpath=following-sibling::*[1]');

export type Order = { orderId: string; soNo: string; solId: string; custRef: string };

/**
 * UI: Sales enquiry -> Purchase starts / prices / issues the quote -> Sales sends it and records ACCEPTED -> Sales drafts the
 * SO and attaches the customer PO -> Purchase verifies it (SO number). Same screens and handoff checks as flow 2.
 */
export async function saleToVerifiedOrder(o: {
  team: Team; sales: Panel; pur: Panel; cust: Cust; item: SaleItem; qty: number; unitText: string; unitPaise: number; tag: string;
}): Promise<Order> {
  const { team, sales, pur, cust, item, qty } = o;
  const S = sales.page; const P = pur.page;
  const taxable = qty * o.unitPaise;
  const custRef = `CPO-${o.tag}-${RUN}`;
  let enquiryNo = ''; let quoteId = ''; let quoteNo = ''; let orderId = '';

  await step(sales, `registers the product enquiry (catalogue item, qty ${qty})`, async () => {
    await go(sales, '/s/enquiries');
    await S.getByRole('button', { name: 'New enquiry' }).click();
    const d = drawer(S, 'New enquiry');
    await pickOption(d, S, 'Customer', cust.customer_name, cust.customer_name);
    await d.getByRole('radio', { name: 'EMAIL' }).click();
    await d.getByLabel('Enquiry details', { exact: true }).fill(`Need ${qty} units · ${o.tag} · ${RUN}`);
    await d.getByRole('button', { name: 'Add the first line' }).click();
    await pickOption(d, S, 'Catalogue item', item.standard_name, item.item_code);
    await d.getByLabel('Qty', { exact: true }).fill(String(qty));
    await d.getByRole('radio', { name: 'NEW' }).click();
    await d.getByRole('button', { name: 'Add line' }).click();
    await expect(d.getByText(item.item_code)).toBeVisible();
    await d.getByRole('button', { name: 'Save enquiry' }).click();
    await expect(S).toHaveURL(/\/s\/enquiries\/[0-9a-f-]{36}$/);
    await expect(S.locator('h1').first()).toHaveText(/^SE-BLR-\d{6}$/);
    enquiryNo = (await S.locator('h1').first().textContent())!.trim();
  });

  await step(pur, 'sees the RECEIVED enquiry and starts the product quote', async () => {
    await go(pur, '/p/supply/quotes');
    await P.getByRole('button', { name: 'Start quote' }).click();
    const d = drawer(P, 'Start quote');
    await pickOption(d, P, 'Enquiry', enquiryNo, enquiryNo); // handoff: Sales' enquiry is in Purchase's list
    await d.getByLabel('Valid until', { exact: true }).fill(plusDaysIst(30));
    await d.getByLabel('Payment terms').fill('As per order terms');
    await d.getByLabel('Tax terms').fill('GST extra as applicable');
    await d.getByRole('button', { name: 'Start quote' }).click();
    await expect(P).toHaveURL(/\/p\/supply\/quotes\/[0-9a-f-]{36}$/);
    quoteId = P.url().split('/').pop()!;
    await expect(P.locator('h1').first()).toHaveText(/^SQ-BLR-\d{6}$/);
    quoteNo = (await P.locator('h1').first().textContent())!.trim();
  });

  await step(pur, `prices the line (${qty} × ${rupees(o.unitPaise)}) and issues revision 0`, async () => {
    await P.getByRole('button', { name: 'Add line' }).click();
    const d = drawer(P, 'Add quote line');
    await pickOption(d, P, 'Item (catalogue)', item.standard_name, item.item_code);
    await d.getByLabel('Manufacturer').fill('Flow Mfr');
    await d.getByRole('radio', { name: 'NEW' }).click();
    await d.getByLabel('Qty', { exact: true }).fill(String(qty));
    await d.getByLabel('Unit price (₹)', { exact: true }).fill(o.unitText);
    await d.getByRole('button', { name: 'Add line' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText(rupees(taxable)).first()).toBeVisible();
    await P.getByRole('button', { name: 'Issue revision 0' }).click();
    await expect(P.getByText(/Issued revisions are immutable/)).toBeVisible();
    await expect(P.getByRole('button', { name: /Send to customer/ })).toHaveCount(0);
  });

  await step(sales, 'sees the issued quote, sends it and records ACCEPTED', async () => {
    await go(sales, '/s/product-quotes');
    await S.getByLabel('Search product quotes').fill(quoteNo);
    const row = S.getByRole('row').filter({ hasText: quoteNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(rupees(taxable));
    await row.click();
    await expect(S).toHaveURL(new RegExp(`/s/product-quotes/${quoteId}$`));
    await S.getByRole('button', { name: 'Send to customer' }).click();
    let d = drawer(S, 'Send quote');
    await d.getByRole('radio', { name: 'EMAIL' }).click();
    await d.getByLabel('Recipient', { exact: true }).fill('buyer@flow-customer.example');
    await d.getByRole('button', { name: 'Send & log' }).click();
    await expect(d).toHaveCount(0);
    await S.getByRole('button', { name: 'Record response' }).click();
    d = drawer(S, 'Record customer response');
    await d.getByRole('radio', { name: 'ACCEPTED', exact: true }).click();
    await d.getByRole('button', { name: 'Save response' }).click();
    await expect(d).toHaveCount(0);
  });

  await step(sales, 'drafts the sales order from the accepted quote and attaches the customer PO', async () => {
    await S.getByRole('button', { name: 'Draft sales order' }).click();
    const d = drawer(S, 'Draft sales order');
    await d.getByLabel('Customer order reference').fill(custRef);
    await expect(d.getByLabel('Accepted quantity for line 1')).toHaveValue(String(qty));
    await d.getByRole('button', { name: 'Draft sales order' }).click();
    await expect(S).toHaveURL(/\/s\/orders\/[0-9a-f-]{36}$/);
    orderId = S.url().split('/').pop()!;
    await S.getByRole('button', { name: 'Attach', exact: true }).click();
    const a = drawer(S, 'Attach authorisation');
    await a.getByLabel('Reference', { exact: true }).fill(custRef);
    await attachPng(S, a.locator('input[type=file]'), 'customer-po.png');
    await a.getByRole('button', { name: 'Attach', exact: true }).click();
    await expect(a).toHaveCount(0);
    await expect(S.getByText('Evidence attached')).toBeVisible();
    await expect(S.getByRole('button', { name: 'Verify order' })).toHaveCount(0);
  });

  await step(pur, 'sees the draft order, verifies it against the PO (SO number assigned)', async () => {
    await go(pur, '/p/supply/orders');
    await P.getByLabel('Search sales orders').fill(custRef);
    const row = P.getByRole('link').filter({ hasText: cust.customer_name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(rupees(taxable));
    await row.click();
    await expect(P).toHaveURL(new RegExp(`/p/supply/orders/${orderId}$`));
    await P.getByRole('button', { name: 'Verify order' }).click();
    await drawer(P, 'Verify order').getByRole('button', { name: 'Verify & number order' }).click();
    await expect(P.getByText(/Order verified · SO-BLR-\d{6}/)).toBeVisible();
  });
  const so = await apiAs<{ sales_order_number: string; lines: { sales_order_line_id: string }[] }>(team.purchase, 'GET', `/sales-orders/${orderId}`);
  expect(so.sales_order_number).toMatch(/^SO-BLR-\d{6}$/);
  return { orderId, soNo: so.sales_order_number, solId: so.lines[0].sales_order_line_id, custRef };
}

/** UI: Purchase records "no advance" terms (flow 2 path). */
export async function recordNoAdvance(pur: Panel) {
  await step(pur, 'records payment terms: no advance (company policy NONE)', async () => {
    const P = pur.page;
    await P.getByRole('button', { name: 'Record terms' }).click();
    const d = drawer(P, 'Payment terms');
    await expect(d.getByText('Company advance policy: NONE')).toBeVisible();
    await d.getByRole('radio', { name: 'NOT REQUIRED' }).click();
    await attachPng(P, d.locator('input[type=file]'), 'accepted-terms.png');
    await d.getByRole('button', { name: 'Save terms' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText('Payment terms recorded')).toBeVisible();
  });
}

/** Known bug B (README): no Reserve action on a fresh line -> the reservation is an (api) step; asserted on screen after. */
export async function reserveViaApi(team: Team, pur: Panel, order: Order, qty: number) {
  note('bug', 'Order detail: no Reserve action on a verified, unreserved line (README bug B: reservation_pending_qty read as '
    + '"still to reserve", src/pages/supply/order/OrderDetailPage.tsx lineAction) — reservation done via API.');
  await apiStep(team.purchase, `reserve ${qty} from MAIN STORE (ledger reservation CONFIRMED) [bug B: no Reserve button]`, async () => {
    const r = await apiAs<{ state: string }>(team.purchase, 'POST', `/sales-order-lines/${order.solId}/reservations`, { qty }, { idem: true });
    expect(r.state).toBe('CONFIRMED');
  });
  await step(pur, 'sees the reservation CONFIRMED and the Create outward action', async () => {
    await go(pur, `/p/supply/orders/${order.orderId}`);
    await expect(pur.page.getByRole('heading', { name: 'Reservations' }).locator('xpath=../..')).toContainText(/CONFIRMED/);
    await expect(pur.page.getByRole('button', { name: 'Create outward' })).toBeVisible();
  });
}

/** UI: Purchase creates the outward, picks, adds the packing photo, dispatches (+ POD when the trigger is DELIVERY). */
export async function outwardAndDispatch(pur: Panel, order: Order, qty: number): Promise<string> {
  const P = pur.page;
  let outwardId = '';
  await step(pur, 'creates the outward for the reservation (courier)', async () => {
    await P.getByRole('button', { name: 'Create outward' }).click();
    await expect(P).toHaveURL(new RegExp(`/p/supply/outwards\\?create=${order.orderId}`));
    const d = drawer(P, 'New outward');
    await expect(d.getByRole('checkbox').filter({ hasText: String(qty) })).toHaveAttribute('aria-checked', 'true');
    await d.getByRole('radio', { name: 'COURIER' }).click();
    await d.getByLabel('Recipient', { exact: true }).fill('Flow customer stores');
    await d.getByLabel('Carrier', { exact: true }).fill('Flow Courier');
    await d.getByLabel('Destination address', { exact: true }).fill('Flow customer site, Bengaluru');
    await d.getByRole('button', { name: 'Create draft outward' }).click();
    await expect(P).toHaveURL(/\/p\/supply\/outwards\/[0-9a-f-]{36}$/);
    outwardId = P.url().split('/').pop()!;
  });
  let outwardNo = '';
  await step(pur, 'picks, adds the packing photo and dispatches (stock ISSUE out of MAIN)', async () => {
    for (const c of await P.getByRole('checkbox').all()) await c.click();
    await P.getByRole('button', { name: 'Mark picked' }).click();
    await expect(P.getByText(/^Packing evidence · line 1$/)).toBeVisible();
    await attachPng(P, P.locator('input[type=file][capture]'), 'packing.png', /\/api\/sales-outward-lines\/[^/]+\/packing-evidence$/);
    await expect(P.getByText(/ready to dispatch/)).toBeVisible();
    await P.getByRole('button', { name: 'Dispatch outward' }).click();
    const d = drawer(P, 'Dispatch outward');
    await d.getByLabel('Tracking reference').fill(`SHIP-${order.custRef}`);
    await d.getByRole('button', { name: 'Dispatch outward' }).click();
    await expect(d).toHaveCount(0);
    const out = (await sql<{ outward_number: string; status: string }>(
      `SELECT outward_number, status FROM br11_outward_batches WHERE id=$1`, [outwardId]))[0];
    expect(out.status).toBe('DISPATCHED');
    expect(out.outward_number).toMatch(/^SOUT-BLR-\d{6}$/);
    outwardNo = out.outward_number;
    await expect(P.locator('h1').first()).toContainText(outwardNo);
    await expect(P.getByRole('button', { name: /Issue (invoice|cash bill)/ })).toHaveCount(0); // Purchase never invoices
  });
  if (invoiceTrigger() === 'DELIVERY') {
    await step(pur, 'records proof of delivery (invoice trigger is DELIVERY)', async () => {
      await P.reload();
      await P.getByRole('button', { name: 'Record proof of delivery' }).click();
      const d = drawer(P, 'Proof of delivery');
      await d.getByLabel('Received by').fill('Flow customer stores');
      await attachPng(P, d.locator('input[type=file]'), 'signed-dc.png');
      await d.getByRole('button', { name: 'Save POD' }).click();
      await expect(d).toHaveCount(0);
    });
  }
  return outwardNo;
}

/** The Finance invoice-queue row for an order (search by SO number). */
export async function queueRow(fin: Panel, soNo: string) {
  await go(fin, '/f');
  await fin.page.getByLabel('Search invoice queue').fill(soNo);
  return fin.page.getByRole('row').filter({ hasText: soNo });
}

export const gap = (description: string) => test.info().annotations.push({ type: 'gap', description });
