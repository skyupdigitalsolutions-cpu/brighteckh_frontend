// 2 · BR-11 sales / supply order, across roles, in ONE story:
//   SALES enquiry -> PURCHASE prices + issues the product quote -> SALES sends it, records ACCEPTED, drafts the SO and
//   attaches the customer PO -> PURCHASE verifies (SO number), records terms (no advance: policy NONE), tries to reserve
//   (no stock -> refused), authorises sourcing + raises the SALES_ORDER supplier PO, releases / acknowledges / ships it ->
//   STORES receives it (GRN + photo + post into MAIN STORE) -> PURCHASE reserves, creates the outward, picks, packs (photo),
//   dispatches -> FINANCE sees the order READY (trigger DISPATCH), previews and issues the PRODUCT_SALES invoice.
// Money: 10 × ₹12,450.00 = ₹1,24,500.00 taxable, intra-state (KA customer, KA company) CGST 9 % + SGST 9 %.
import { expect, test } from '@playwright/test';
import {
  apiAs, apiStep, closeDb, closePanels, createCustomer, createSupplier, createTeam, drawer, go, openPanel, rupees, RUN, sql, step, todayIst,
} from './fx';
import { attachPng, ensureProductInvoicingConfig, invoiceTrigger, note, pickOption, seedSaleItem, totalOf } from './lib/sales';

test.afterAll(closeDb);

const QTY = 10;
const UNIT_PAISE = 1_245_000; // ₹12,450.00
const TAXABLE = QTY * UNIT_PAISE; // ₹1,24,500.00
const CGST = Math.round(TAXABLE * 0.09); // ₹11,205.00
const SGST = CGST;
const TOTAL = TAXABLE + CGST + SGST; // ₹1,46,910.00
const HSN = '8532';
const plusDaysIst = (d: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + d * 864e5));

test('2 · Sales order: quote → order → receive → product invoice', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,STORES_QUALITY,FINANCE' },
}, async ({ browser }, info) => {
  // ---------------------------------------------------------------- seed (this run only)
  const team = await createTeam('SO');
  const cust = await createCustomer('SO');
  const sup = await createSupplier('SO');
  const item = await seedSaleItem(team, 'drive capacitor', HSN);
  note('gap', 'Item HSN: no API field (CreateItemDto) and no screen writes fdn_item_master.hsn_tax, yet product invoices refuse an '
    + 'item without one (migration 026, PRODUCT_SALE rate row has HSN NULL) — set on this run\'s item by SQL. '
    + 'brightech-jms/src/modules/masters/dto (CreateItemDto); frontend hint "Set the HSN on the item in Stock › Items" '
    + '(src/pages/supply/outward/invoice/InvoicePreviewPage.tsx Blocked) points at a screen that cannot do it.');
  const cfg = await test.step('setup: product-invoicing config (fill only what is missing)', () => ensureProductInvoicingConfig(team));
  for (const c of cfg) note('config', c);

  const sales = await openPanel(browser, info, team.sales);
  const pur = await openPanel(browser, info, team.purchase);
  const sto = await openPanel(browser, info, team.stores);
  const fin = await openPanel(browser, info, team.finance);
  const S = sales.page; const P = pur.page; const ST = sto.page; const F = fin.page;
  const custRef = `CPO-${RUN}`;
  let enquiryNo = ''; let quoteId = ''; let quoteNo = ''; let orderId = ''; let soNo = ''; let poNo = ''; let outwardId = '';

  // ---------------------------------------------------------------- 11A enquiry -> quote
  await step(sales, 'registers the product enquiry (catalogue item, qty 10)', async () => {
    await go(sales, '/s/enquiries');
    await S.getByRole('button', { name: 'New enquiry' }).click();
    const d = drawer(S, 'New enquiry');
    await pickOption(d, S, 'Customer', cust.customer_name, cust.customer_name);
    await d.getByRole('radio', { name: 'EMAIL' }).click();
    await d.getByLabel('Enquiry details', { exact: true }).fill(`Need ${QTY} drive capacitors · ${RUN}`);
    await d.getByRole('button', { name: 'Add line' }).click();
    await pickOption(d, S, 'Catalogue item', item.standard_name, item.item_code);
    await d.getByLabel('Qty', { exact: true }).fill(String(QTY));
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
    // handoff: the enquiry Sales just registered is in Purchase's "RECEIVED enquiries" list
    await pickOption(d, P, 'Enquiry', enquiryNo, enquiryNo);
    await d.getByLabel('Valid until', { exact: true }).fill(plusDaysIst(30));
    await d.getByLabel('Payment terms').fill('30 days from invoice');
    await d.getByLabel('Tax terms').fill('GST extra as applicable');
    await d.getByRole('button', { name: 'Start quote' }).click();
    await expect(P).toHaveURL(/\/p\/supply\/quotes\/[0-9a-f-]{36}$/);
    quoteId = P.url().split('/').pop()!;
    await expect(P.locator('h1').first()).toHaveText(/^SQ-BLR-\d{6}$/);
    quoteNo = (await P.locator('h1').first().textContent())!.trim();
  });

  await step(pur, `prices the line (${QTY} × ${rupees(UNIT_PAISE)}) and issues revision 0`, async () => {
    await P.getByRole('button', { name: 'Add line' }).click();
    const d = drawer(P, 'Add quote line');
    await pickOption(d, P, 'Item (catalogue)', item.standard_name, item.item_code);
    await d.getByLabel('Manufacturer').fill('Flow Mfr');
    await d.getByRole('radio', { name: 'NEW' }).click();
    await d.getByLabel('Qty', { exact: true }).fill(String(QTY));
    await d.getByLabel('Unit price (₹)', { exact: true }).fill('12,450.00');
    await d.getByRole('button', { name: 'Add line' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText(rupees(TAXABLE)).first()).toBeVisible();
    await P.getByRole('button', { name: 'Issue revision 0' }).click();
    await expect(P.getByText(/Issued revisions are immutable/)).toBeVisible(); // the transient 'Revision 0 issued' banner is not reliable after the refetch
    // boundary: sending to the customer is Sales' action, never on the Purchase builder
    await expect(P.getByRole('button', { name: /Send to customer/ })).toHaveCount(0);
  });

  await step(sales, 'sees the issued quote, sends it and records ACCEPTED', async () => {
    await go(sales, '/s/product-quotes');
    await S.getByLabel('Search product quotes').fill(quoteNo);
    const row = S.getByRole('row').filter({ hasText: quoteNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(S).toHaveURL(new RegExp(`/s/product-quotes/${quoteId}$`));
    // boundary: Sales never edits price / issues revisions
    await expect(S.getByRole('button', { name: /Add line|Issue revision|New revision/ })).toHaveCount(0);
    await S.getByRole('button', { name: 'Send to customer' }).click();
    let d = drawer(S, 'Send quote');
    await d.getByRole('radio', { name: 'EMAIL' }).click();
    await d.getByLabel('Recipient', { exact: true }).fill('buyer@flow-customer.example');
    await d.getByRole('button', { name: 'Send & log' }).click();
    await expect(d).toHaveCount(0);
    await S.getByRole('button', { name: 'Record response' }).click();
    d = drawer(S, 'Record customer response');
    await d.getByRole('radio', { name: 'ACCEPTED', exact: true }).click();
    await d.getByLabel('Notes').fill('Customer PO to follow');
    await d.getByRole('button', { name: 'Save response' }).click();
    await expect(d).toHaveCount(0);
  });

  // ---------------------------------------------------------------- 11B order
  await step(sales, 'drafts the sales order from the accepted quote and attaches the customer PO', async () => {
    await S.getByRole('button', { name: 'Draft sales order' }).click();
    const d = drawer(S, 'Draft sales order');
    await d.getByLabel('Customer order reference').fill(custRef);
    await expect(d.getByLabel('Accepted quantity for line 1')).toHaveValue(String(QTY));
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
    // boundary: verification is Purchase's (Sales sees no Verify action)
    await expect(S.getByRole('button', { name: 'Verify order' })).toHaveCount(0);
  });

  await step(pur, 'sees the draft order, verifies it against the PO (SO number assigned)', async () => {
    await go(pur, '/p/supply/orders');
    await P.getByLabel('Search sales orders').fill(custRef);
    const row = P.getByRole('link').filter({ hasText: cust.customer_name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(P).toHaveURL(new RegExp(`/p/supply/orders/${orderId}$`));
    await P.getByRole('button', { name: 'Verify order' }).click();
    await drawer(P, 'Verify order').getByRole('button', { name: 'Verify & number order' }).click();
    await expect(P.getByText(/Order verified · SO-BLR-\d{6}/)).toBeVisible();
    soNo = (await apiAs<{ sales_order_number: string }>(team.purchase, 'GET', `/sales-orders/${orderId}`)).sales_order_number;
    expect(soNo).toMatch(/^SO-BLR-\d{6}$/);
  });

  await step(pur, 'records payment terms: no advance (company policy NONE)', async () => {
    await P.getByRole('button', { name: 'Record terms' }).click();
    const d = drawer(P, 'Payment terms');
    await expect(d.getByText('Company advance policy: NONE')).toBeVisible();
    await d.getByRole('radio', { name: 'NOT REQUIRED' }).click();
    await attachPng(P, d.locator('input[type=file]'), 'accepted-terms.png');
    await d.getByRole('button', { name: 'Save terms' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText('Payment terms recorded')).toBeVisible();
  });

  await step(sales, 'sees the verified order in Orders; no stock / sourcing / invoice actions', async () => {
    await go(sales, '/s/orders');
    await S.getByLabel('Search sales orders').fill(soNo);
    const row = S.getByRole('link').filter({ hasText: soNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(S.getByText(soNo).first()).toBeVisible();
    await expect(S.getByRole('button', { name: /^(Reserve|Record terms|Create outward|Issue invoice|Close order)$/ })).toHaveCount(0);
    await expect(S.getByRole('heading', { name: /Sourcing|Supplier POs/ })).toHaveCount(0);
  });

  // APP BUG (contract mismatch): the order screen treats `reservation_pending_qty` as "still to reserve" and shows the line's
  // Reserve button (the only entry to the Reserve -> "Authorise sourcing" drawers) only when it is > 0
  // (src/pages/supply/order/OrderDetailPage.tsx:271-276, PurchaseDrawers.tsx:208 max = pending). The API defines it as the
  // sum of reservation requests in state REQUESTED (in flight) — brightech-jms db/migrations/018 view br11_v_sales_order_lines
  // — which is 0 for a fresh line. So Purchase never gets a Reserve / Authorise-sourcing action: those handoffs are API.
  await step(pur, `verified order with terms: the line offers NO Reserve action (pending shows 0 of ${QTY} unreserved)`, async () => {
    await expect(P.getByText('Payment terms recorded')).toBeVisible();
    await expect(P.getByText('None yet. Reserve from MAIN STORE allocatable stock per line.')).toBeVisible();
    await expect(P.getByRole('button', { name: 'Reserve', exact: true }), 'Reserve action on an unreserved verified line').toHaveCount(0);
  });
  note('bug', 'Order detail: no Reserve / Authorise sourcing action on a verified, unreserved line. Frontend reads '
    + 'reservation_pending_qty as "qty still to reserve" (src/pages/supply/order/OrderDetailPage.tsx:271-276, '
    + 'PurchaseDrawers.tsx:208); the API returns only REQUESTED (in-flight) requests (brightech-jms db/migrations/'
    + '018_br11_sales_supply.sql view br11_v_sales_order_lines) = 0. Reservation + sourcing + SALES_ORDER PO done via API.');
  note('gap', 'Reserve stock / Authorise sourcing + raise SALES_ORDER PO: UI unreachable (see bug) — apiStep fast-forwards.');

  const sol = (await apiAs<{ lines: { sales_order_line_id: string }[] }>(team.purchase, 'GET', `/sales-orders/${orderId}`)).lines[0].sales_order_line_id;
  await apiStep(team.purchase, `reserve ${QTY} with no stock: the ledger refuses (409 INSUFFICIENT_STOCK)`, async () => {
    const r = await apiAs(team.purchase, 'POST', `/sales-order-lines/${sol}/reservations`, { qty: QTY }, { idem: true, expectStatus: 409 });
    expect(JSON.stringify(r)).toMatch(/INSUFFICIENT_STOCK/);
  });
  await apiStep(team.purchase, 'authorise L1 sourcing for 10 and raise the SALES_ORDER supplier PO', async () => {
    const auth = await apiAs<{ id: string }>(team.purchase, 'POST', `/sales-order-lines/${sol}/sourcing-authorisations`, {
      quantity: QTY, supplier_id: sup.id, supplier_name: sup.legal_name, supplier_unit_price: 9800, selected_rank: 1,
      supplier_offer_evidence_uri: `s3://flow/offer-${RUN}.pdf`, comparison_evidence_uri: `s3://flow/cmp-${RUN}.xlsx`,
    });
    const po = await apiAs<{ po_number: string; purchase_purpose: string }>(team.purchase, 'POST', `/sales-orders/${orderId}/purchase-orders`,
      { sourcing_authorisation_ids: [auth.id] });
    expect(po.purchase_purpose).toBe('SALES_ORDER');
    poNo = po.po_number;
    expect(poNo).toMatch(/^PO-BLR-\d{6}$/);
  });

  await step(pur, 'sees the sourcing and the SALES_ORDER supplier PO on the order', async () => {
    await P.reload();
    await expect(P.getByRole('heading', { name: 'Sourcing' })).toBeVisible();
    await expect(P.getByText(`${sup.legal_name}`).first()).toBeVisible();
    await expect(P.getByText(poNo)).toBeVisible();
  });

  await step(pur, `releases ${'PO'}, records acknowledgement and shipment`, async () => {
    await go(pur, '/p/orders');
    await P.getByLabel('Search PO, supplier, job').fill(poNo);
    const row = P.getByRole('row').filter({ hasText: poNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(soNo);
    await row.getByText(poNo).click();
    await expect(P.locator('h1').first()).toContainText(poNo);
    await P.getByRole('button', { name: 'Release PO' }).click();
    await expect(P.getByText('PO released').first()).toBeVisible();
    await P.getByLabel('Supplier reference').fill(`ACK-${RUN}`);
    await P.getByRole('button', { name: 'Mark acknowledged' }).click();
    await expect(P.getByText('Acknowledgement recorded').first()).toBeVisible();
    await P.getByLabel('Carrier').fill('Flow Carrier');
    await P.getByLabel('Tracking / AWB').fill(`AWB-${RUN}`);
    await P.getByLabel('Expected').fill(todayIst());
    await P.getByRole('button', { name: 'Mark as shipped' }).click();
    await expect(P.getByText('Shipment recorded').first()).toBeVisible();
  });

  // ---------------------------------------------------------------- Stores receive
  await step(sto, 'sees the shipped PO in Receive and creates the GRN (no prices shown)', async () => {
    await go(sto, '/st/receive');
    const row = ST.getByRole('row').filter({ hasText: poNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(`AWB-${RUN}`);
    await row.getByRole('link', { name: 'Create GRN' }).click();
    await expect(ST).toHaveURL(/\/st\/receive\/[0-9a-f-]{36}$/);
    await expect(ST.getByText(item.item_code)).toBeVisible();
    // boundary: Stores never sees the supplier price
    await expect(ST.getByText(/₹/)).toHaveCount(0);
    await ST.getByRole('button', { name: 'Create GRN' }).click();
    await expect(ST).toHaveURL(/\/st\/grns\/[0-9a-f-]{36}$/);
  });

  await step(sto, `inspects with a photo and posts ${QTY} accepted into MAIN STORE`, async () => {
    await attachPng(ST, ST.locator('input[type=file][capture]'), 'grn-line.png', /\/api\/grn-lines\/[^/]+\/media$/);
    await expect(ST.getByText('1 photo attached')).toBeVisible();
    await expect(ST.getByLabel('Accept')).toHaveValue(String(QTY));
    await ST.getByRole('button', { name: 'Post line' }).click();
    await expect(ST.getByText('Line posted')).toBeVisible();
    await expect(ST.getByText(`${QTY} NOS accepted → MAIN STORE`)).toBeVisible();
  });

  // ---------------------------------------------------------------- reserve -> outward -> dispatch
  await step(pur, 'sees the supplier PO RECEIVED on the order (stock in MAIN STORE)', async () => {
    await go(pur, `/p/supply/orders/${orderId}`);
    await expect(P.getByText(poNo).locator('xpath=ancestor::*[contains(@class,"border-b")][1]')).toContainText(/RECEIVED/i);
    await expect(P.getByRole('button', { name: 'Reserve', exact: true })).toHaveCount(0); // same bug: still no Reserve action
  });
  await apiStep(team.purchase, `reserve ${QTY} from MAIN STORE (ledger reservation CONFIRMED)`, async () => {
    const r = await apiAs<{ state: string }>(team.purchase, 'POST', `/sales-order-lines/${sol}/reservations`, { qty: QTY }, { idem: true });
    expect(r.state).toBe('CONFIRMED');
  });
  await step(pur, `sees the reservation CONFIRMED on the order`, async () => {
    await P.reload();
    await expect(P.getByRole('heading', { name: 'Reservations' }).locator('xpath=../..')).toContainText(/CONFIRMED/);
  });

  await step(pur, 'creates the outward for the reservation (courier)', async () => {
    await P.getByRole('button', { name: 'Create outward' }).click();
    await expect(P).toHaveURL(new RegExp(`/p/supply/outwards\\?create=${orderId}`));
    const d = drawer(P, 'New outward');
    await expect(d.getByRole('checkbox').filter({ hasText: String(QTY) })).toHaveAttribute('aria-checked', 'true');
    await d.getByRole('radio', { name: 'COURIER' }).click();
    await d.getByLabel('Recipient', { exact: true }).fill('Stores, Flow Customer');
    await d.getByLabel('Carrier', { exact: true }).fill('Flow Courier');
    await d.getByLabel('Destination address', { exact: true }).fill('Flow customer site, Peenya, Bengaluru');
    await d.getByRole('button', { name: 'Create draft outward' }).click();
    await expect(P).toHaveURL(/\/p\/supply\/outwards\/[0-9a-f-]{36}$/);
    outwardId = P.url().split('/').pop()!;
  });

  await step(pur, 'picks, adds the packing photo and dispatches (stock ISSUE out of MAIN)', async () => {
    for (const c of await P.getByRole('checkbox').all()) await c.click();
    await P.getByRole('button', { name: 'Mark picked' }).click();
    await expect(P.getByText(/^Packing evidence · line 1$/)).toBeVisible();
    await attachPng(P, P.locator('input[type=file][capture]'), 'packing.png', /\/api\/sales-outward-lines\/[^/]+\/packing-evidence$/);
    await expect(P.getByText(/ready to dispatch/)).toBeVisible();
    await P.getByRole('button', { name: 'Dispatch outward' }).click();
    const d = drawer(P, 'Dispatch outward');
    await d.getByLabel('Tracking reference').fill(`SHIP-${RUN}`);
    await d.getByRole('button', { name: 'Dispatch outward' }).click();
    await expect(d).toHaveCount(0);
    const out = (await sql<{ outward_number: string; status: string }>(
      `SELECT outward_number, status FROM br11_outward_batches WHERE id=$1`, [outwardId]))[0];
    expect(out).toMatchObject({ status: 'DISPATCHED' });
    expect(out.outward_number).toMatch(/^SOUT-BLR-\d{6}$/);
    await expect(P.locator('h1').first()).toContainText(out.outward_number);
    // boundary: Purchase dispatches but never invoices
    await expect(P.getByRole('button', { name: /Issue invoice/ })).toHaveCount(0);
  });

  await step(pur, 'records proof of delivery straight after dispatch (same minute: bug C regression)', async () => {
    // Bug C (fixed): "Delivered at" is minute-precision and defaults to the current minute; the drawer used to send that
    // minute's FIRST second, so a POD in the same minute as the dispatch fell before dispatched_at and the DB refused it
    // (018 ~1378: dispatch <= delivered_at <= now). PodDrawer now sends min(end of the picked minute, now). No waiting here.
    await P.reload();
    await P.getByRole('button', { name: 'Record proof of delivery' }).click();
    const d = drawer(P, 'Proof of delivery');
    await expect(d.getByRole('radio', { name: 'DELIVERED' })).toHaveAttribute('aria-checked', 'true');
    await d.getByLabel('Received by').fill('Flow customer stores');
    await attachPng(P, d.locator('input[type=file]'), 'signed-dc.png');
    await expect(d.getByText('signed-dc.png · uploaded')).toBeVisible();
    await d.getByRole('button', { name: 'Save POD' }).click();
    await expect(d).toHaveCount(0);
    const pod = (await sql<{ ok: boolean }>(
      `SELECT bool_and(d.delivered_at >= b.dispatched_at AND d.delivered_at - b.dispatched_at < interval '2 minutes') AS ok
         FROM br11_delivery_evidence d JOIN br11_outward_lines l ON l.id = d.outward_line_id JOIN br11_outward_batches b ON b.id = l.outward_batch_id
        WHERE b.id = $1`, [outwardId]))[0];
    expect(pod.ok, 'POD recorded right after dispatch, not before it').toBe(true);
  });

  // ---------------------------------------------------------------- Finance product invoice
  await step(fin, `sees the order READY in the product-invoice queue (trigger ${invoiceTrigger()})`, async () => {
    await go(fin, '/f');
    await F.getByLabel('Search invoice queue').fill(soNo);
    const row = F.getByRole('row').filter({ hasText: soNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(cust.customer_name);
    await expect(row).toContainText(/READY/i);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(F).toHaveURL(new RegExp(`/f/invoices/preview/${orderId}$`));
  });

  await step(fin, `previews and issues the PRODUCT_SALES invoice (${rupees(TOTAL)})`, async () => {
    await expect(F.getByText('Preview · no number consumed')).toBeVisible();
    await expect(F.getByText(HSN, { exact: true })).toBeVisible();
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(TAXABLE));
    await expect(totalOf(F, /^CGST/)).toHaveText(rupees(CGST));
    await expect(totalOf(F, /^SGST/)).toHaveText(rupees(SGST));
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TOTAL));
    await F.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(F).toHaveURL(/\/f\/invoices\/[0-9a-f-]{36}$/);
  });

  await step(fin, 'invoice detail: ISSUED, no job number, exact ₹ totals', async () => {
    const invoiceId = F.url().split('/').pop()!;
    const inv = (await sql<{ invoice_number: string; invoice_type: string; total_paise: string }>(
      `SELECT invoice_number, invoice_type, total_paise::text FROM br08_invoices WHERE id=$1`, [invoiceId]))[0];
    expect(inv).toMatchObject({ invoice_type: 'PRODUCT_SALES', total_paise: String(TOTAL) });
    await expect(F.locator('h1').first()).toHaveText(inv.invoice_number);
    await expect(F.getByText(`Invoice issued · ${inv.invoice_number}`)).toBeVisible();
    await expect(F.getByText(soNo).first()).toBeVisible();
    await expect(F.getByText('INTRA STATE').first()).toBeVisible();
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(TAXABLE)); // ₹1,24,500.00
    await expect(totalOf(F, /^CGST 9 %$/)).toHaveText(rupees(CGST)); // ₹11,205.00
    await expect(totalOf(F, /^SGST 9 %$/)).toHaveText(rupees(SGST)); // ₹11,205.00
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TOTAL)); // ₹1,46,910.00
  });

  await closePanels(sales, pur, sto, fin);
});
