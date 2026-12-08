// 6 · Advance payment (BR-11 11B-02): an order whose recorded terms REQUIRE an advance is blocked until Finance confirms it.
//   SALES enquiry -> PURCHASE quote -> SALES sends / ACCEPTED / drafts SO + customer PO -> PURCHASE verifies and records terms
//   PERCENTAGE 20 % = ₹6,000.00 -> the order shows Advance PENDING and the gate "Waiting for Finance to confirm the advance"
//   (no Reserve / Create outward; the server refuses the reservation; the invoice queue says WAITING, not READY) ->
//   FINANCE sees it in Advances, the drawer is BLOCKED (no receipt) -> (api, no UI) Finance records the customer's ₹6,000.00
//   receipt -> FINANCE confirms the advance against it in the drawer ("Amount matches") -> the order leaves Advances ->
//   PURCHASE sees Advance CONFIRMED, the gate clears -> reserve (api, bug B) -> outward / pick / pack / dispatch ->
//   FINANCE previews and issues the tax invoice.
// Company advance policy stays NONE (client config): the advance comes from THIS order's terms only.
// Money: 4 × ₹7,500.00 = ₹30,000.00 taxable, intra-state CGST 9 % ₹2,700.00 + SGST 9 % ₹2,700.00 = ₹35,400.00.
import { expect, test } from '@playwright/test';
import {
  apiAs, apiStep, closeDb, closePanels, createCustomer, createTeam, drawer, go, openPanel, rupees, RUN, sql, step, todayIst,
} from './fx';
import { attachPng, ensureProductInvoicingConfig, note, seedSaleItem, totalOf } from './lib/sales';
import {
  gap, metaOf, outwardAndDispatch, queueRow, reserveViaApi, saleToVerifiedOrder, stockItem,
} from './lib/cash-advance';

test.afterAll(closeDb);

const QTY = 4;
const UNIT_PAISE = 750_000; // ₹7,500.00
const TAXABLE = QTY * UNIT_PAISE; // ₹30,000.00
const CGST = Math.round(TAXABLE * 0.09); // ₹2,700.00
const SGST = CGST;
const TOTAL = TAXABLE + CGST + SGST; // ₹35,400.00
const ADV_PCT = 20;
const ADVANCE = (TAXABLE * ADV_PCT) / 100; // ₹6,000.00 (Purchase types the amount; the % is recorded, not computed)
const HSN = '8504';
const GATE = 'Waiting for Finance to confirm the advance';

test('6 · Advance payment: order needs an advance → blocked → advance confirmed → dispatch + invoice', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,FINANCE' },
}, async ({ browser }, info) => {
  // ---------------------------------------------------------------- seed (this run only)
  const team = await createTeam('ADV');
  const cust = await createCustomer('ADV');
  const item = await seedSaleItem(team, 'transformer (advance)', HSN);
  note('gap', 'Item HSN: no API field / screen sets fdn_item_master.hsn_tax — set on this run\'s item by SQL (see flow 2).');
  const cfg = await test.step('setup: product-invoicing config (fill only what is missing; advance policy must stay NONE)',
    () => ensureProductInvoicingConfig(team));
  for (const c of cfg) note('config', c);
  await apiStep(team.purchase, `stock ${QTY} units into MAIN STORE (ledger receipt; supplier PO / GRN is flow 2's story)`,
    () => stockItem(team.purchase, item.id, QTY));

  const sales = await openPanel(browser, info, team.sales);
  const pur = await openPanel(browser, info, team.purchase);
  const fin = await openPanel(browser, info, team.finance);
  const P = pur.page; const F = fin.page;

  const order = await saleToVerifiedOrder({ team, sales, pur, cust, item, qty: QTY, unitText: '7,500', unitPaise: UNIT_PAISE, tag: 'ADV' });

  // ---------------------------------------------------------------- terms with an advance
  await step(pur, `records payment terms: PERCENTAGE ${ADV_PCT} % = ${rupees(ADVANCE)} advance`, async () => {
    await P.getByRole('button', { name: 'Record terms' }).click();
    const d = drawer(P, 'Payment terms');
    await expect(d.getByText('Company advance policy: NONE')).toBeVisible();
    await d.getByRole('radio', { name: 'PERCENTAGE' }).click();
    await d.getByLabel('Advance amount (₹)', { exact: true }).fill('6,000');
    await d.getByLabel('Percent of order', { exact: true }).fill(String(ADV_PCT));
    await attachPng(P, d.locator('input[type=file]'), 'accepted-terms.png');
    await d.getByRole('button', { name: 'Save terms' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText('Payment terms recorded')).toBeVisible();
    await expect(P.getByText(`Advance ${rupees(ADVANCE)} sent to Finance for confirmation against a receipt.`)).toBeVisible();
  });

  await step(pur, `order is BLOCKED: Advance PENDING, "${GATE}", no Reserve / Create outward`, async () => {
    await P.reload();
    await expect(metaOf(pur, 'Payment terms')).toHaveText(`Advance ${ADV_PCT}% · ₹6,000`);
    await expect(metaOf(pur, 'Advance')).toHaveText('PENDING');
    await expect(P.getByText(`PERCENTAGE · ${rupees(ADVANCE)} · ${ADV_PCT}%`)).toBeVisible();
    await expect(P.getByText('ADVANCE PENDING · FINANCE')).toBeVisible();
    await expect(P.locator('div').filter({ has: P.getByRole('heading', { name: 'Reservations' }) }).filter({ hasText: GATE }).last()).toBeVisible();
    await expect(P.getByRole('button', { name: 'Reserve', exact: true })).toHaveCount(0);
    await expect(P.getByRole('button', { name: 'Create outward' })).toHaveCount(0);
    // boundary: confirming the advance is Finance's
    await expect(P.getByRole('button', { name: /Confirm advance/ })).toHaveCount(0);
  });

  await apiStep(team.purchase, 'server gate: reservation refused while the advance is unconfirmed (400 "require an advance")', async () => {
    const r = await apiAs(team.purchase, 'POST', `/sales-order-lines/${order.solId}/reservations`, { qty: QTY }, { idem: true, expectStatus: 400 });
    expect(JSON.stringify(r)).toMatch(/require an advance/);
    await apiAs(team.purchase, 'POST', `/sales-orders/${order.orderId}/payment-terms/confirm-advance`,
      { br08_receipt_id: '00000000-0000-0000-0000-000000000000', finance_confirmation_reference: 'x' }, { expectStatus: 403 });
  });

  await step(sales, 'sees the order with Advance PENDING; no confirm / stock / invoice action', async () => {
    await go(sales, '/s/orders');
    await sales.page.getByLabel('Search sales orders').fill(order.soNo);
    const row = sales.page.getByRole('link').filter({ hasText: order.soNo });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(metaOf(sales, 'Advance')).toHaveText('PENDING');
    await expect(metaOf(sales, 'Payment terms')).toHaveText(`Advance ${ADV_PCT}% · ₹6,000`);
    await expect(sales.page.getByRole('button', { name: /^(Confirm advance|Reserve|Record terms|Create outward|Issue invoice)$/ })).toHaveCount(0);
  });

  await step(fin, 'product-invoice queue: the order is WAITING (not READY) while blocked', async () => {
    const row = await queueRow(fin, order.soNo);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(/WAITING/i);
    await expect(row).toContainText('Not dispatched yet');
    await expect(row).toContainText(rupees(TAXABLE));
    await expect(row.filter({ hasText: /READY/i })).toHaveCount(0);
  });

  // ---------------------------------------------------------------- Finance: advance
  const advRow = () => F.getByRole('row', { name: `Confirm advance for ${order.soNo}` });
  await step(fin, `sees the order in Advances (PERCENTAGE · ${ADV_PCT} %, ${rupees(ADVANCE)}, recorded by Purchase, PENDING)`, async () => {
    await go(fin, '/f/advances');
    await F.getByLabel('Search advances').fill(order.soNo);
    await expect(advRow()).toHaveCount(1);
    await expect(advRow()).toContainText(cust.customer_name);
    await expect(advRow()).toContainText(`PERCENTAGE · ${ADV_PCT} %`);
    await expect(advRow()).toContainText(rupees(ADVANCE));
    await expect(advRow()).toContainText(team.purchase.name);
    await expect(advRow()).toContainText('PENDING');
  });

  await step(fin, 'opens Confirm advance: BLOCKED, no customer payment receipt to match', async () => {
    await advRow().click();
    const d = drawer(F, 'Confirm advance');
    await expect(d.getByText(`${order.soNo} · PERCENTAGE · ${ADV_PCT} % · ${rupees(ADVANCE)}`)).toBeVisible();
    await expect(d.getByText('No customer payment receipt to match')).toBeVisible();
    await expect(d.getByText(`No payment receipts are recorded for ${cust.customer_name}.`, { exact: false })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Confirm advance' })).toBeDisabled();
    await d.getByRole('button', { name: 'Close' }).click();
    await expect(d).toHaveCount(0);
  });

  const utr = `UTR-ADV-${RUN}`;
  gap('Finance: no screen records a customer payment receipt (POST /payments has no UI; the Confirm advance drawer only '
    + 'lists receipts) — the advance receipt is an (api) step.');
  await apiStep(team.finance, `records the customer's ${rupees(ADVANCE)} advance receipt (NEFT ${utr}) [gap: no receipt screen]`, async () => {
    await apiAs(team.finance, 'POST', '/payments', {
      customer_id: cust.id, amount_paise: ADVANCE, received_on: todayIst(), payment_mode: 'NEFT', payment_reference: utr,
    });
  });

  await step(fin, `confirms the advance against the ${rupees(ADVANCE)} receipt ("Amount matches")`, async () => {
    await F.reload();
    await F.getByLabel('Search advances').fill(order.soNo);
    await advRow().click();
    const d = drawer(F, 'Confirm advance');
    const rcpt = d.getByRole('radio').filter({ hasText: utr });
    await expect(rcpt).toHaveCount(1);
    await expect(rcpt).toContainText(rupees(ADVANCE));
    await expect(rcpt).toBeEnabled();
    await rcpt.click();
    await expect(d.getByText('Amount matches')).toBeVisible();
    await expect(d.getByText(`${rupees(ADVANCE)} received = advance ${rupees(ADVANCE)}`)).toBeVisible();
    await d.getByLabel('Finance confirmation reference', { exact: true }).fill(`Bank stmt ${utr}`);
    await d.getByRole('button', { name: 'Confirm advance' }).click();
    await expect(d).toHaveCount(0);
    await expect(F.getByText(`${order.soNo} · ${rupees(ADVANCE)} against ${utr}`)).toBeVisible(); // toast
    await expect(advRow()).toHaveCount(0); // left the queue
    const t = (await sql<{ ok: boolean }>(
      `SELECT finance_confirmed_at IS NOT NULL AS ok FROM br11_order_payment_conditions WHERE sales_order_id=$1`, [order.orderId]))[0];
    expect(t.ok).toBe(true);
  });

  // ---------------------------------------------------------------- gate clears -> dispatch
  await step(pur, 'sees Advance CONFIRMED; the "waiting for Finance" gate is gone', async () => {
    await go(pur, `/p/supply/orders/${order.orderId}`);
    await expect(metaOf(pur, 'Advance')).toHaveText('CONFIRMED');
    await expect(metaOf(pur, 'Payment terms')).toHaveText(`Advance ${ADV_PCT}% · ₹6,000`);
    await expect(P.getByText('ADVANCE PENDING · FINANCE')).toHaveCount(0);
    await expect(P.getByText(GATE)).toHaveCount(0);
  });
  await reserveViaApi(team, pur, order, QTY);
  const outwardNo = await outwardAndDispatch(pur, order, QTY);

  // ---------------------------------------------------------------- Finance invoice
  await step(fin, 'sees the order READY in the product-invoice queue', async () => {
    const row = await queueRow(fin, order.soNo);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(/READY/i);
    await expect(row).toContainText(outwardNo);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(F).toHaveURL(new RegExp(`/f/invoices/preview/${order.orderId}$`));
  });

  await step(fin, `previews and issues the PRODUCT_SALES tax invoice (${rupees(TOTAL)})`, async () => {
    await expect(F.getByText('Preview · no number consumed')).toBeVisible();
    await expect(F.getByText(HSN, { exact: true })).toBeVisible();
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(TAXABLE));
    await expect(totalOf(F, /^CGST/)).toHaveText(rupees(CGST));
    await expect(totalOf(F, /^SGST/)).toHaveText(rupees(SGST));
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TOTAL));
    await F.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(F).toHaveURL(/\/f\/invoices\/[0-9a-f-]{36}$/);
  });

  await step(fin, 'invoice detail: ISSUED, exact ₹ totals', async () => {
    const id = F.url().split('/').pop()!;
    const inv = (await sql<{ invoice_number: string; bill_kind: string; total_paise: string }>(
      `SELECT invoice_number, bill_kind, total_paise::text FROM br08_invoices WHERE id=$1`, [id]))[0];
    expect(inv).toMatchObject({ bill_kind: 'TAX_INVOICE', total_paise: String(TOTAL) });
    await expect(F.locator('h1').first()).toHaveText(inv.invoice_number);
    await expect(F.getByText(`Invoice issued · ${inv.invoice_number}`)).toBeVisible();
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(TAXABLE)); // ₹30,000.00
    await expect(totalOf(F, /^CGST 9 %$/)).toHaveText(rupees(CGST)); // ₹2,700.00
    await expect(totalOf(F, /^SGST 9 %$/)).toHaveText(rupees(SGST)); // ₹2,700.00
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TOTAL)); // ₹35,400.00
  });

  await apiStep(team.finance, `the advance receipt still backs the order (${rupees(ADVANCE)} advance-backed, 0 available)`, async () => {
    const r = await apiAs<{ rows: { advance_backed_paise: string; available_for_advance_paise: string }[] }>(team.finance, 'GET',
      `/payments?customer_id=${cust.id}&search=${encodeURIComponent(utr)}`);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ advance_backed_paise: String(ADVANCE), available_for_advance_paise: '0' });
  });

  await closePanels(sales, pur, fin);
});
