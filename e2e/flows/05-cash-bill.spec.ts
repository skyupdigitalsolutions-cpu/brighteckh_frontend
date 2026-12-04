// 5 · Cash bill (migration 028): a BR-11 product sale to a customer WITHOUT a GSTIN, billed as a non-GST CASH BILL.
//   SALES enquiry -> PURCHASE quote -> SALES sends / ACCEPTED / drafts SO + customer PO -> PURCHASE verifies, records "no
//   advance" terms -> (api) stock + reservation (bug B) -> PURCHASE outward / pick / pack / dispatch -> FINANCE sees the order
//   READY as "Cash bill (non-GST)", previews it (GST "Not applicable", GSTIN "Not registered", no "Issue invoice" action) and
//   issues the CASH BILL on the CB/<PREFIX>/<seq>/<YY-YY> series.
// Boundaries: the server refuses a TAX_INVOICE for this customer ("issue a cash bill instead"); Sales / Purchase have no issue
//   action and the server refuses them (403).
// Money: 3 × ₹4,250.50 = ₹12,751.50 taxable; every tax 0, so the cash bill total = ₹12,751.50.
import { expect, test } from '@playwright/test';
import {
  apiAs, apiStep, closeDb, closePanels, createTeam, go, idemKey, openPanel, rupees, sql, step,
} from './fx';
import { ensureProductInvoicingConfig, note, seedSaleItem, totalOf } from './lib/sales';
import {
  createCashCustomer, outwardAndDispatch, queueRow, recordNoAdvance, reserveViaApi, saleToVerifiedOrder, stockItem,
} from './lib/cash-advance';

test.afterAll(closeDb);

const QTY = 3;
const UNIT_PAISE = 425_050; // ₹4,250.50
const TAXABLE = QTY * UNIT_PAISE; // ₹12,751.50
const HSN = '8536';

test('5 · Cash bill: no-GSTIN sale → CB/… cash bill, zero tax', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,FINANCE' },
}, async ({ browser }, info) => {
  // ---------------------------------------------------------------- seed (this run only)
  const team = await createTeam('CB');
  const cust = await createCashCustomer('CB');
  const item = await seedSaleItem(team, 'relay (cash sale)', HSN);
  note('gap', 'Item HSN: no API field / screen sets fdn_item_master.hsn_tax — set on this run\'s item by SQL (see flow 2).');
  const cfg = await test.step('setup: product-invoicing config (fill only what is missing)', () => ensureProductInvoicingConfig(team));
  for (const c of cfg) note('config', c);
  const prefix = (await sql<{ p: string; fy: string }>(
    `SELECT doc_prefix AS p, br08_fiscal_year(br08_local_today(id)) AS fy FROM legal_entities WHERE entity_code='BLR'`))[0];
  const fyShort = `${prefix.fy.slice(2, 4)}-${prefix.fy.slice(5, 7)}`;
  await apiStep(team.purchase, `stock ${QTY} units into MAIN STORE (ledger receipt; supplier PO / GRN is flow 2's story)`,
    () => stockItem(team.purchase, item.id, QTY));

  const sales = await openPanel(browser, info, team.sales);
  const pur = await openPanel(browser, info, team.purchase);
  const fin = await openPanel(browser, info, team.finance);
  const F = fin.page;

  // ---------------------------------------------------------------- sale (UI, as flow 2)
  const order = await saleToVerifiedOrder({ team, sales, pur, cust, item, qty: QTY, unitText: '4,250.50', unitPaise: UNIT_PAISE, tag: 'CB' });
  await recordNoAdvance(pur);
  await reserveViaApi(team, pur, order, QTY);
  const outwardNo = await outwardAndDispatch(pur, order, QTY);

  // ---------------------------------------------------------------- Finance: cash bill
  await step(fin, 'sees the order READY in the product-invoice queue as "Cash bill (non-GST)"', async () => {
    const row = await queueRow(fin, order.soNo);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(cust.customer_name);
    await expect(row).toContainText('Cash bill (non-GST)');
    await expect(row).toContainText(/READY/i);
    await expect(row).toContainText(rupees(TAXABLE));
    await row.click();
    await expect(F).toHaveURL(new RegExp(`/f/invoices/preview/${order.orderId}$`));
  });

  await step(fin, `cash bill preview: GST "Not applicable", GSTIN "Not registered", total = taxable ${rupees(TAXABLE)}`, async () => {
    await expect(F.getByText('Cash bill preview · no number consumed')).toBeVisible();
    await expect(F.getByText('CASH BILL · NON-GST')).toBeVisible();
    await expect(F.getByText(HSN, { exact: true })).toBeVisible();
    await expect(F.getByText(rupees(UNIT_PAISE), { exact: true })).toBeVisible(); // rate
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(TAXABLE));
    await expect(totalOf(F, 'GST')).toHaveText('Not applicable');
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TAXABLE));
    await expect(F.getByText(/^(CGST|SGST|IGST)\b/)).toHaveCount(0);
    await expect(totalOf(F, 'GSTIN')).toHaveText('Not registered');
    await expect(totalOf(F, 'Place of supply')).toHaveText('—');
    await expect(totalOf(F, 'Outward')).toHaveText(outwardNo);
    await expect(F.getByText('No GSTIN — cash bill (non-GST) per policy')).toBeVisible();
    await expect(F.getByText("Preview doesn't consume a cash bill number.")).toBeVisible();
    // boundary: the UI never offers a tax invoice for a customer without a GSTIN
    await expect(F.getByRole('button', { name: 'Issue invoice' })).toHaveCount(0);
    await expect(F.getByRole('button', { name: 'Issue cash bill' })).toBeEnabled();
  });

  await apiStep(team.finance, 'boundary: a TAX_INVOICE for the no-GSTIN customer is refused (preview + issue, 400 "no GSTIN … cash bill")', async () => {
    const pv = await apiAs(team.finance, 'POST', '/sales-invoices/preview', { sales_order_id: order.orderId, bill_kind: 'TAX_INVOICE' }, { expectStatus: 400 });
    expect(JSON.stringify(pv)).toMatch(/no GSTIN.*cash bill/);
    const iss = await apiAs(team.finance, 'POST', '/sales-invoices', { sales_order_id: order.orderId }, { idem: idemKey(), expectStatus: 400 });
    expect(JSON.stringify(iss)).toMatch(/no GSTIN/);
  });
  await apiStep(team.sales, 'boundary: Sales / Purchase cannot issue the cash bill (403)', async () => {
    for (const u of [team.sales, team.purchase]) {
      await apiAs(u, 'POST', '/sales-invoices', { sales_order_id: order.orderId, bill_kind: 'CASH_BILL' }, { idem: idemKey(), expectStatus: 403 });
    }
  });

  let cbNo = '';
  await step(fin, `issues the CASH BILL (${rupees(TAXABLE)}, CB/${prefix.p}/<seq>/${fyShort})`, async () => {
    await F.getByRole('button', { name: 'Issue cash bill' }).click();
    await expect(F).toHaveURL(/\/f\/invoices\/[0-9a-f-]{36}$/);
    const id = F.url().split('/').pop()!;
    const inv = (await sql<{ invoice_number: string; bill_kind: string; invoice_type: string; customer_gstin: string | null;
      tax_regime: string | null; sub: string; tax: string; total: string; seq: string; ctr: string }>(
      `SELECT i.invoice_number, i.bill_kind, i.invoice_type, i.customer_gstin, i.tax_regime, i.sub_total_paise::text AS sub,
              (i.cgst_paise + i.sgst_paise + i.igst_paise)::text AS tax, i.total_paise::text AS total,
              split_part(i.invoice_number,'/',3) AS seq,
              (SELECT last_value::text FROM br08_fy_counters c WHERE c.company_id=i.company_id AND c.doc_kind='CB' AND c.fiscal_year=$2) AS ctr
         FROM br08_invoices i WHERE i.id=$1`, [id, prefix.fy]))[0];
    expect(inv).toMatchObject({
      bill_kind: 'CASH_BILL', invoice_type: 'PRODUCT_SALES', customer_gstin: null, tax_regime: null,
      sub: String(TAXABLE), tax: '0', total: String(TAXABLE),
    });
    expect(inv.invoice_number).toMatch(new RegExp(`^CB/${prefix.p}/\\d+/${fyShort}$`));
    expect(Number(inv.seq)).toBeLessThanOrEqual(Number(inv.ctr)); // drawn from the CB counter
    cbNo = inv.invoice_number;
  });

  await step(fin, 'cash bill detail: ISSUED, CB number, no GST rows, total = taxable', async () => {
    await expect(F.locator('h1').first()).toHaveText(cbNo);
    await expect(F.getByText(`Cash bill issued · ${cbNo}`)).toBeVisible();
    await expect(F.getByText(/Next number taken from the CB \(cash bill, non-GST\) series/)).toBeVisible();
    await expect(F.getByText('CASH BILL · NON-GST')).toBeVisible();
    await expect(F.getByText(order.soNo).first()).toBeVisible();
    await expect(totalOf(F, 'GSTIN')).toHaveText('Not registered');
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(TAXABLE)); // ₹12,751.50
    await expect(totalOf(F, 'GST')).toHaveText('Not applicable');
    await expect(F.getByText(/^(CGST|SGST|IGST)\b/)).toHaveCount(0);
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TAXABLE)); // ₹12,751.50
  });

  // ---------------------------------------------------------------- handoff back + boundaries
  await step(pur, 'sees the cash bill number on the order; no issue action', async () => {
    await go(pur, `/p/supply/orders/${order.orderId}`);
    await expect(pur.page.getByText(cbNo)).toBeVisible();
    await expect(pur.page.getByRole('button', { name: /Issue (invoice|cash bill)/ })).toHaveCount(0);
  });
  await step(sales, 'sees the order (no GSTIN customer) with no invoice / cash bill action', async () => {
    await go(sales, `/s/orders/${order.orderId}`);
    await expect(sales.page.getByText(order.soNo).first()).toBeVisible();
    await expect(sales.page.getByRole('button', { name: /Issue (invoice|cash bill)/ })).toHaveCount(0);
  });
  await step(fin, 'the order has left the READY queue (fully billed)', async () => {
    const row = await queueRow(fin, order.soNo);
    await expect(row.filter({ hasText: /READY/i })).toHaveCount(0);
  });

  await closePanels(sales, pur, fin);
});
