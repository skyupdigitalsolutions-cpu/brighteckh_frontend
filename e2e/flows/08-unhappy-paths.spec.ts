// 8 · Unhappy paths, one story each (three tests, own data per test):
//
// 8a · Stores quality REJECTION (BR-06 GRN). A SALES_ORDER supplier PO of 10 @ ₹2,450.00 arrives SHORT (8) and is part-rejected:
//   STORES counts 8 (photo gate), posts 5 accepted -> MAIN STORE, 2 rejected + 1 held -> QUARANTINE; sees both holds in Quarantine
//   and 5 / 3 on its inventory -> PURCHASE sees the PO still SHIPPED (8 of 10 posted: backend rule "RECEIVED once posted
//   accepted + rejected + held covers every line", Br06Service.advancePoIfFullyReceived) -> STORES receives the last 2 on a
//   second GRN -> PURCHASE sees RECEIVED (10 posted though only 7 accepted: rejected / held count toward receipt) with the
//   quarantine note -> STORES can no longer GRN the PO.
// 8b · PARTIAL delivery (BR-11, invoice trigger DISPATCH). Order of 5 @ ₹8,750.00, only 3 in stock:
//   PURCHASE ships 3 (outward of the 3-unit reservation), the customer signs for 2 (POD qty 2 < shipped 3; 4 refused in the
//   drawer) -> the order is PART DELIVERED (shipped 3 / delivered 2 / outstanding 3) for PURCHASE and SALES -> FINANCE sees
//   READY for the 3 SHIPPED units (DISPATCH: invoiceable = shipped) and issues ₹30,975.00 -> the queue shows the order
//   WAITING with ₹17,500.00 un-invoiced -> the last 2 ship and arrive DAMAGED (next step BLOCKED, G20) -> still PART DELIVERED,
//   and FINANCE sees READY for 2 more (₹17,500.00) because DISPATCH bills what shipped.
// 8c · PARTIAL customer return (BR-12). A sale of 3 @ ₹2,400.00 (invoice ₹8,496.00): SALES returns 1 -> PURCHASE authorises,
//   receives, verifies -> ENGINEER inspects -> PURCHASE disposes CREDIT 1 -> FINANCE issues a SALES_RETURN credit note for 1
//   unit only (₹2,832.00), invoice untouched -> SALES tries to return 3 more (only 2 left: refused by the server) and registers
//   the remaining 2 on a new request.
import { expect, test } from '@playwright/test';
import {
  RUN, apiAs, apiStep, closeDb, closePanels, createCustomer, createSupplier, createTeam, drawer, go, openPanel, rupees, sql, step,
} from './fx';
import { createItem, productSale, png } from './lib/returns';
import { attachPng, ensureProductInvoicingConfig, note, totalOf } from './lib/sales';
import { findOnPages } from './lib/supplier-returns';
import {
  authoriseReturn, dispose, inspectUnfit, receiveAndVerify, registerReturn, reserve, shippedSupplierPo, stockIn, verifiedOrder,
} from './lib/unhappy';

test.afterAll(closeDb);

/** "By location role" card of the Stores inventory view: the row of one role (flow 03 uses the same locator). */
const roleRow = (page: import('@playwright/test').Page, role: RegExp) =>
  page.locator('section').filter({ hasText: 'By location role' }).locator('> div').filter({ hasText: role });

// =====================================================================================================================
test('8a · Stores quality REJECTION: short + part-rejected GRN → quarantine → PO stays open until fully posted', {
  annotation: { type: 'roles', description: 'STORES_QUALITY,PURCHASE' },
}, async ({ browser }, info) => {
  const RATE = 2_450; // rupees per unit on the supplier PO (pre-tax)
  const ORDERED = 10;
  const t = await createTeam('U8A');
  const cust = await createCustomer('U8A');
  const supplier = await createSupplier('U8A');
  const item = await createItem(t, 'u8a-relay');
  const { po, soNumber } = await apiStep(t.purchase, `supplier PO ${ORDERED} @ ₹2,450.00 (SALES_ORDER) → released → acknowledged → shipped`,
    () => shippedSupplierPo(t, { customerId: cust.id, supplier, itemId: item.id, qty: ORDERED, rate: RATE }));

  const sto = await openPanel(browser, info, t.stores);
  const pur = await openPanel(browser, info, t.purchase);
  const S = sto.page; const P = pur.page;
  let grn1 = ''; let grn1Id = '';

  await step(sto, `sees ${po.po_number} SHIPPED in Receive and counts a SHORT delivery: 8 of ${ORDERED}`, async () => {
    await go(sto, '/st/receive');
    const row = S.getByRole('row').filter({ hasText: po.po_number });
    await findOnPages(S, row, `receivable PO ${po.po_number}`);
    await expect(row).toContainText('SHIPPED');
    await expect(row).toContainText(`AWB-U8-${RUN}`);
    await row.getByRole('link', { name: 'Create GRN' }).click();
    await expect(S).toHaveURL(new RegExp(`/st/receive/${po.id}$`));
    const receivedNow = S.locator('p[aria-live="polite"]');
    await expect(S.locator('span').filter({ hasText: new RegExp(`^${ORDERED} NOS$`) })).toBeVisible(); // ordered
    await expect(receivedNow).toHaveText(`${ORDERED} NOS`); // defaults to the outstanding qty
    await expect(S.getByText(/₹/)).toHaveCount(0); // boundary: Stores never sees the supplier price
    await S.getByRole('button', { name: `Fewer ${item.code}` }).click();
    await S.getByRole('button', { name: `Fewer ${item.code}` }).click();
    await expect(receivedNow).toHaveText('8 NOS');
    await S.getByRole('button', { name: 'Create GRN' }).click();
    await expect(S).toHaveURL(/\/st\/grns\/[0-9a-f-]{36}$/);
    grn1Id = S.url().split('/').pop()!;
    grn1 = (await S.locator('h1').first().textContent())!.trim();
    await expect(S.getByText(`${grn1} created`)).toBeVisible();
  });

  await step(sto, `photo gate, then posts 5 accepted → MAIN STORE, 2 rejected + 1 held → QUARANTINE`, async () => {
    await expect(S.getByText('Add a photo to continue')).toBeVisible();
    await expect(S.getByRole('button', { name: 'Post line' })).toBeDisabled();
    await S.getByLabel('Accept', { exact: true }).fill('5');
    await S.getByLabel('Reject', { exact: true }).fill('2');
    await S.getByLabel('Hold', { exact: true }).fill('1');
    await expect(S.getByText('8 of 8 received allocated', { exact: false })).toBeVisible();
    await expect(S.getByRole('button', { name: 'Post line' })).toBeDisabled(); // still no photo
    await S.locator('input[type=file]').first().setInputFiles(png('grn-reject.png'));
    await expect(S.getByText('1 photo attached')).toBeVisible();
    await S.getByRole('button', { name: 'Post line' }).click();
    await expect(S.getByText('Line posted')).toBeVisible();
    await expect(S.getByText('5 NOS accepted → MAIN STORE, 3 NOS → QUARANTINE.')).toBeVisible();
    // posted panel: the split per destination
    const kv = (label: string) => S.getByText(label, { exact: true }).locator('xpath=..');
    await expect(kv('Accepted → MAIN STORE')).toContainText('5 NOS');
    await expect(kv('Rejected → QUARANTINE')).toContainText('2 NOS');
    await expect(kv('Held → QUARANTINE')).toContainText('1 NOS');
    const led = await sql<{ role: string; qty: string }>(
      `SELECT l.role, sum(j.qty)::int::text AS qty FROM fdn_inventory_journal j JOIN fdn_inventory_locations l ON l.id=j.to_location_id
        WHERE j.item_id=$1 AND j.movement_type='RECEIPT' GROUP BY l.role ORDER BY l.role`, [item.id]);
    expect(led, 'ledger receipts: 5 MAIN, 3 QUARANTINE').toEqual([{ role: 'MAIN_STORE', qty: '5' }, { role: 'QUARANTINE', qty: '3' }]);
  });

  await step(sto, 'Quarantine lists the 2 REJECTED (supplier return by Purchase) and the 1 HELD (Purchase decides); no Stores action', async () => {
    await go(sto, '/st/quarantine');
    const rows = S.getByRole('row').filter({ has: S.getByRole('link', { name: `${grn1} · line 1`, exact: true }) });
    await findOnPages(S, rows, `quarantine rows of ${grn1}`);
    await expect(rows).toHaveCount(2);
    const rejected = rows.filter({ hasText: 'REJECTED' });
    await expect(rejected).toContainText('2 NOS');
    await expect(rejected).toContainText('Supplier return by Purchase');
    const held = rows.filter({ hasText: 'HELD' });
    await expect(held).toContainText('1 NOS');
    await expect(held).toContainText('Purchase decides');
    await expect(rows.getByRole('button')).toHaveCount(0);
    await expect(S.getByText("Stores can't release quarantine stock")).toBeVisible();
  });

  await step(sto, 'inventory: 5 NOS in MAIN STORE, 3 NOS in QUARANTINE', async () => {
    await go(sto, `/st/inventory?item=${item.id}`);
    await expect(roleRow(S, /^MAIN STORE/)).toContainText('5 NOS');
    await expect(roleRow(S, /^QUARANTINE/)).toContainText('3 NOS');
  });

  const lineRow = () => P.getByRole('row').filter({ hasText: item.code });
  await step(pur, `sees ${po.po_number} still SHIPPED (8 of ${ORDERED} posted), GRN "5 accepted · 2 rejected · 1 held", ${rupees(ORDERED * RATE * 100)}`, async () => {
    await go(pur, '/p/orders');
    await P.getByLabel('Search PO, supplier, job').fill(po.po_number);
    const row = P.getByRole('row').filter({ hasText: po.po_number });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(soNumber);
    await expect(row).toContainText('SHIPPED');
    await row.getByText(po.po_number).click();
    await expect(P.locator('h1').first()).toContainText(po.po_number);
    await expect(P.getByText('SHIPPED', { exact: true }).first()).toBeVisible();
    await expect(P.locator('[aria-current="step"]')).toContainText('Received'); // the next step, not reached
    await expect(lineRow()).toContainText(`${ORDERED} NOS`);
    await expect(lineRow().locator('span').filter({ hasText: /^8$/ })).toHaveCount(1); // received column
    await expect(lineRow()).toContainText(rupees(RATE * 100));
    await expect(lineRow()).toContainText(rupees(ORDERED * RATE * 100));
    await expect(P.getByText(`${grn1}`, { exact: true })).toBeVisible();
    await expect(P.getByText('5 accepted · 2 rejected · 1 held', { exact: false })).toBeVisible();
    await expect(P.getByText('The PO moves to RECEIVED once every line is posted.', { exact: false })).toBeVisible();
    const st = await sql<{ s: string }>(`SELECT po_status AS s FROM br06_supplier_purchase_orders WHERE id=$1`, [po.id]);
    expect(st[0].s, 'PO not RECEIVED: posted 8 < ordered 10').toBe('SHIPPED');
  });

  await step(sto, `the PO is still in Receive; a second GRN takes the outstanding 2 (8 already received)`, async () => {
    await go(sto, '/st/receive');
    const row = S.getByRole('row').filter({ hasText: po.po_number });
    await findOnPages(S, row, `receivable PO ${po.po_number} (still open)`);
    await row.getByRole('link', { name: 'Create GRN' }).click();
    await expect(S.getByText('8 already received')).toBeVisible();
    await expect(S.locator('p[aria-live="polite"]')).toHaveText('2 NOS'); // received-now defaults to the outstanding qty
    await expect(S.getByRole('button', { name: `More ${item.code}` })).toBeDisabled(); // cannot over-receive
    await S.getByRole('button', { name: 'Create GRN' }).click();
    await expect(S).toHaveURL(/\/st\/grns\/[0-9a-f-]{36}$/);
    expect(S.url()).not.toContain(grn1Id);
    await S.locator('input[type=file]').first().setInputFiles(png('grn-2.png'));
    await expect(S.getByText('1 photo attached')).toBeVisible();
    await expect(S.getByLabel('Accept', { exact: true })).toHaveValue('2');
    await S.getByRole('button', { name: 'Post line' }).click();
    await expect(S.getByText('2 NOS accepted → MAIN STORE.')).toBeVisible();
  });

  await step(pur, `sees ${po.po_number} RECEIVED (10 posted: 7 accepted + 2 rejected + 1 held) with the quarantine note`, async () => {
    await P.reload();
    await expect(P.getByText('RECEIVED', { exact: true }).first()).toBeVisible();
    await expect(P.locator('[aria-current="step"]')).toHaveCount(0); // every stage done
    await expect(lineRow().locator('span').filter({ hasText: /^10$/ })).toHaveCount(1);
    await expect(P.getByText('2 GRNs on this PO')).toBeVisible();
    await expect(P.getByText('Rejected stock sits in quarantine and can be returned to the supplier from the GRN line.')).toBeVisible();
    const st = await sql<{ s: string; acc: string }>(
      `SELECT p.po_status AS s, (SELECT sum(gl.accepted_quantity)::int::text FROM br06_grn_lines gl JOIN br06_grns g ON g.id=gl.grn_id WHERE g.po_id=p.id) AS acc
         FROM br06_supplier_purchase_orders p WHERE p.id=$1`, [po.id]);
    expect(st[0], 'RECEIVED although only 7 of 10 accepted (rejected / held count toward receipt)').toEqual({ s: 'RECEIVED', acc: '7' });
  });

  await step(sto, 'the RECEIVED PO no longer takes a GRN; inventory MAIN 7 / QUARANTINE 3', async () => {
    await go(sto, `/st/receive/${po.id}`);
    await expect(S.getByText(`${po.po_number} is RECEIVED`)).toBeVisible();
    await expect(S.getByText('This PO no longer takes GRNs.')).toBeVisible();
    await expect(S.getByRole('button', { name: 'Create GRN' })).toHaveCount(0);
    await go(sto, `/st/inventory?item=${item.id}`);
    await expect(roleRow(S, /^MAIN STORE/)).toContainText('7 NOS');
    await expect(roleRow(S, /^QUARANTINE/)).toContainText('3 NOS');
  });

  await closePanels(sto, pur);
});

// =====================================================================================================================
test('8b · PARTIAL delivery: ship 3 of 5, POD 2 of 3, last 2 DAMAGED → invoice only what shipped (DISPATCH)', {
  annotation: { type: 'roles', description: 'PURCHASE,SALES,FINANCE' },
}, async ({ browser }, info) => {
  const PRICE = 875_000; // ₹8,750.00
  const ORDERED = 5;
  const t = await createTeam('U8B');
  const cust = await createCustomer('U8B');
  const cfg = await test.step('setup: product-invoicing config (fill only what is missing)', () => ensureProductInvoicingConfig(t));
  for (const c of cfg) note('config', c);
  const trigger = (await sql<{ t: string }>(`SELECT invoice_trigger AS t FROM br11_company_policies
                                              WHERE company_id=(SELECT id FROM legal_entities WHERE entity_code='BLR')`))[0].t;
  expect(trigger, 'client invoice trigger').toBe('DISPATCH');
  const item = await createItem(t, 'u8b-capacitor');
  const order = await apiStep(t.purchase, `verified order of ${ORDERED} × ${rupees(PRICE)}; only 3 in MAIN STORE, reserved (bug B: no Reserve button)`, async () => {
    await stockIn(t, item.id, 3);
    const o = await verifiedOrder(t, { customerId: cust.id, itemId: item.id, qty: ORDERED, pricePaise: PRICE, ref: 'U8B' });
    await reserve(t, o.solId, 3);
    return o;
  });
  note('gap', 'Reserve (3, then 2) through the API: the order page offers no Reserve action on a verified line (README bug B, '
    + 'src/pages/supply/order/OrderDetailPage.tsx lineAction / reservation_pending_qty).');

  const pur = await openPanel(browser, info, t.purchase);
  const sal = await openPanel(browser, info, t.sales);
  const fin = await openPanel(browser, info, t.finance);
  const P = pur.page; const S = sal.page; const F = fin.page;
  const count = (page: typeof P, label: string) => page.getByText(label, { exact: true }).locator('xpath=following-sibling::span[1]');
  let sout1 = ''; let sout2 = '';

  // ---------------------------------------------------------------- partial outward (3 of 5)
  const shipReservation = async (qty: number, tracking: string) => {
    await go(pur, `/p/supply/orders/${order.soId}`);
    await P.getByRole('button', { name: 'Create outward' }).click();
    const d = drawer(P, 'New outward');
    const boxes = d.getByRole('checkbox');
    await expect(boxes).toHaveCount(1); // only the live reservation (the consumed one is gone)
    await expect(boxes.first()).toContainText(String(qty));
    await expect(boxes.first()).toHaveAttribute('aria-checked', 'true');
    await d.getByRole('radio', { name: 'COURIER' }).click();
    await d.getByLabel('Recipient', { exact: true }).fill('Stores, Flow Customer');
    await d.getByLabel('Carrier', { exact: true }).fill('Flow Courier');
    await d.getByLabel('Destination address', { exact: true }).fill('Flow customer site, Peenya, Bengaluru');
    await d.getByRole('button', { name: 'Create draft outward' }).click();
    await expect(P).toHaveURL(/\/p\/supply\/outwards\/[0-9a-f-]{36}$/);
    const outwardId = P.url().split('/').pop()!;
    for (const c of await P.getByRole('checkbox').all()) await c.click();
    await P.getByRole('button', { name: 'Mark picked' }).click();
    await attachPng(P, P.locator('input[type=file][capture]'), 'packing.png', /\/api\/sales-outward-lines\/[^/]+\/packing-evidence$/);
    await P.getByRole('button', { name: 'Dispatch outward' }).click();
    const dd = drawer(P, 'Dispatch outward');
    await dd.getByLabel('Tracking reference').fill(tracking);
    await dd.getByRole('button', { name: 'Dispatch outward' }).click();
    await expect(dd).toHaveCount(0);
    const out = (await sql<{ n: string; s: string }>(`SELECT outward_number AS n, status AS s FROM br11_outward_batches WHERE id=$1`, [outwardId]))[0];
    expect(out.s).toBe('DISPATCHED');
    await expect(P.locator('h1').first()).toContainText(out.n);
    return out.n;
  };

  await step(pur, `ships the 3 reserved of ${ORDERED} ordered: outward → pick → packing photo → dispatch (SOUT)`, async () => {
    await go(pur, `/p/supply/orders/${order.soId}`);
    await expect(count(P, 'Reserved')).toHaveText('3');
    await expect(count(P, 'Outstanding delivery')).toHaveText(String(ORDERED));
    sout1 = await shipReservation(3, `SHIP1-${RUN}`);
  });

  await step(pur, 'POD: the customer signs for 2 of the 3 shipped (4 is refused in the drawer)', async () => {
    await P.reload();
    await P.getByRole('button', { name: 'Record proof of delivery' }).click();
    const d = drawer(P, 'Proof of delivery');
    const qty = d.getByLabel(/^Delivered qty · /);
    await expect(qty).toHaveValue('3');
    await qty.fill('4');
    await expect(d.getByText('Must be more than 0 and at most the 3 NOS still undelivered')).toBeVisible();
    await expect(d.getByRole('button', { name: 'Save POD' })).toBeDisabled();
    await qty.fill('2');
    await d.getByLabel('Received by').fill('Flow customer stores');
    await attachPng(P, d.locator('input[type=file]'), 'signed-dc-short.png');
    await d.getByRole('button', { name: 'Save POD' }).click();
    await expect(d).toHaveCount(0);
    const pod = await sql<{ q: string }>(`SELECT d.delivered_qty::int::text AS q FROM br11_delivery_evidence d JOIN br11_outward_lines l ON l.id=d.outward_line_id
                                           JOIN br11_outward_batches b ON b.id=l.outward_batch_id WHERE b.outward_number=$1`, [sout1]);
    expect(pod.map((x) => x.q)).toEqual(['2']);
  });

  await step(pur, 'order: PART DELIVERED — shipped 3, delivered 2, outstanding delivery 3', async () => {
    await go(pur, `/p/supply/orders/${order.soId}`);
    await expect(P.getByText('PART DELIVERED', { exact: true }).first()).toBeVisible();
    await expect(count(P, 'Shipped')).toHaveText('3');
    await expect(count(P, 'Delivered')).toHaveText('2');
    await expect(count(P, 'Outstanding delivery')).toHaveText('3');
    await expect(count(P, 'Invoiced')).toHaveText('0');
  });

  await step(sal, 'sees its order PART DELIVERED (delivered 2 of 5); no outward / invoice action for Sales', async () => {
    await go(sal, '/s/orders');
    await S.getByLabel('Search sales orders').fill(order.soNumber);
    const row = S.getByRole('link').filter({ hasText: order.soNumber });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('PART DELIVERED');
    await expect(row).toContainText(rupees(ORDERED * PRICE));
    await row.click();
    await expect(count(S, 'Delivered')).toHaveText('2');
    await expect(count(S, 'Outstanding delivery')).toHaveText('3');
    await expect(S.getByRole('button', { name: /^(Create outward|Record proof of delivery|Issue invoice|Close order|Reserve)$/ })).toHaveCount(0);
  });

  // ---------------------------------------------------------------- Finance: invoice only the shipped 3
  const T3 = 3 * PRICE; const G3 = Math.round(T3 * 0.09); const TOT3 = T3 + 2 * G3; // ₹26,250.00 + 2 x ₹2,362.50 = ₹30,975.00
  await step(fin, `invoice queue: READY for the 3 shipped units only (${rupees(T3)}, not ${rupees(ORDERED * PRICE)})`, async () => {
    await go(fin, '/f');
    await F.getByLabel('Search invoice queue').fill(order.soNumber);
    const row = F.getByRole('row').filter({ hasText: order.soNumber });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('READY');
    await expect(row).toContainText(`${sout1} dispatched`);
    await expect(row).toContainText(rupees(T3));
    await row.click();
    await expect(F).toHaveURL(new RegExp(`/f/invoices/preview/${order.soId}$`));
  });

  await step(fin, `preview: qty 3, taxable ${rupees(T3)}, total ${rupees(TOT3)}; issues the invoice`, async () => {
    await expect(F.getByText('Preview · no number consumed')).toBeVisible();
    await expect(F.getByText('3 NOS', { exact: true })).toBeVisible();
    await expect(totalOf(F, 'Taxable value')).toHaveText(rupees(T3));
    await expect(totalOf(F, /^CGST/)).toHaveText(rupees(G3));
    await expect(totalOf(F, /^SGST/)).toHaveText(rupees(G3));
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TOT3));
    await expect(F.getByRole('button', { name: /Dispatch|Record proof of delivery/ })).toHaveCount(0); // boundary
    await F.getByRole('button', { name: 'Issue invoice' }).click();
    await expect(F).toHaveURL(/\/f\/invoices\/[0-9a-f-]{36}$/);
    await expect(totalOf(F, 'Invoice total')).toHaveText(rupees(TOT3));
    const inv = await sql<{ q: string; t: string }>(
      `SELECT sl.quantity::int::text AS q, i.total_paise::text AS t FROM br08_invoices i JOIN br08_invoice_sales_lines sl ON sl.invoice_id=i.id WHERE i.id=$1`,
      [F.url().split('/').pop()]);
    expect(inv).toEqual([{ q: '3', t: String(TOT3) }]);
  });

  await step(fin, `queue: the order is WAITING with ${rupees(2 * PRICE)} still un-invoiced (2 not shipped)`, async () => {
    await go(fin, '/f');
    await F.getByLabel('Search invoice queue').fill(order.soNumber);
    const row = F.getByRole('row').filter({ hasText: order.soNumber });
    await expect(row).toContainText('WAITING');
    await expect(row).toContainText(rupees(2 * PRICE));
  });

  // ---------------------------------------------------------------- the remaining 2 ship and arrive DAMAGED
  await apiStep(t.purchase, 'the last 2 arrive in MAIN STORE and are reserved (bug B)', async () => {
    await stockIn(t, item.id, 2);
    await reserve(t, order.solId, 2);
  });
  await step(pur, 'ships the remaining 2 (second SOUT)', async () => {
    sout2 = await shipReservation(2, `SHIP2-${RUN}`);
    expect(sout2).not.toBe(sout1);
  });
  await step(pur, 'POD DAMAGED for the 2 (remarks required): next step BLOCKED (open decision G20)', async () => {
    await P.reload();
    await P.getByRole('button', { name: 'Record proof of delivery' }).click();
    const d = drawer(P, 'Proof of delivery');
    await d.getByRole('radio', { name: 'DAMAGED' }).click();
    // mandatory fields: Save stays disabled until the DAMAGED line has remarks, and the form says what is missing
    await expect(d.getByRole('button', { name: 'Save POD' })).toBeDisabled();
    await expect(d.getByTestId('missing-fields')).toContainText('Remarks');
    await d.getByLabel(/^Remarks · /).fill('Both cans crushed in transit; customer refused them');
    await expect(d.getByText("What happens next isn't defined")).toBeVisible();
    await d.getByRole('button', { name: 'Save POD' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText('Next step BLOCKED · 1 line DAMAGED')).toBeVisible();
  });

  await step(pur, 'order: still PART DELIVERED — shipped 5, delivered 2, outstanding 3, invoiced 3', async () => {
    await go(pur, `/p/supply/orders/${order.soId}`);
    await expect(P.getByText('PART DELIVERED', { exact: true }).first()).toBeVisible();
    await expect(count(P, 'Shipped')).toHaveText('5');
    await expect(count(P, 'Delivered')).toHaveText('2');
    await expect(count(P, 'Outstanding delivery')).toHaveText('3');
    await expect(count(P, 'Invoiced')).toHaveText('3');
  });

  await step(fin, `queue: READY again for the 2 shipped-but-damaged (${rupees(2 * PRICE)}): DISPATCH bills what shipped`, async () => {
    await go(fin, '/f');
    await F.getByLabel('Search invoice queue').fill(order.soNumber);
    const row = F.getByRole('row').filter({ hasText: order.soNumber });
    await expect(row).toContainText('READY');
    await expect(row).toContainText(`${sout2} dispatched`);
    await expect(row).toContainText(rupees(2 * PRICE));
  });
  info.annotations.push({ type: 'finding', description: 'Under the client trigger DISPATCH a line shipped but POD DAMAGED (or short-delivered) is still invoiceable '
    + '(br11_line_invoiceable_qty = shipped, 018:684); BR-11 open decision 6 / G20 — no follow-up path.' });

  await closePanels(pur, sal, fin);
});

// =====================================================================================================================
test('8c · PARTIAL customer return: 1 of 3 returned → credit note for 1 → 2 still returnable, over-return refused', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,ENGINEER,FINANCE' },
}, async ({ browser }, info) => {
  const PRICE = 240_000; // ₹2,400.00
  const INV_TOTAL = Math.round(3 * PRICE * 1.18); // ₹8,496.00
  const CN_TOTAL = Math.round(1 * PRICE * 1.18); // ₹2,832.00
  const t = await createTeam('U8C');
  const cust = await createCustomer('U8C');
  const cfg = await test.step('setup: product-invoicing config (fill only what is missing)', () => ensureProductInvoicingConfig(t));
  for (const c of cfg) note('config', c);
  const sale = await apiStep(t.purchase, `BR-11 sale 3 × ${rupees(PRICE)} → dispatch → POD → PRODUCT_SALES invoice`, () => productSale(t, cust.id, 3, PRICE));
  expect(sale.invoiceTotalPaise).toBe(INV_TOTAL);

  const sal = await openPanel(browser, info, t.sales);
  const pur = await openPanel(browser, info, t.purchase);
  const eng = await openPanel(browser, info, t.engineer);
  const fin = await openPanel(browser, info, t.finance);
  let caseId = ''; let rma = '';

  await step(sal, 'registers a return of 1 of the 3 delivered', async () => {
    const d = await registerReturn(sal, { soNumber: sale.soNumber, delivered: '3 NOS delivered', qty: 1, reason: 'One can bulged', summary: `Flow ${RUN}: 1 of 3 bulged` });
    await expect(d.getByText(`${rupees(PRICE)}/NOS`)).toBeVisible();
    await d.getByRole('button', { name: 'Register return' }).click();
    await expect(sal.page).toHaveURL(/\/s\/returns\/[0-9a-f-]{36}$/);
    caseId = sal.page.url().split('/').pop()!;
  });

  await step(pur, 'authorises the request (RMA): delivered 3, requested 1, authorised 1', async () => {
    rma = await authoriseReturn(pur, caseId, 'One unit reported bulged on arrival');
    const line = pur.page.getByRole('row').filter({ hasText: sale.item.code }).first();
    const cells = line.locator('span.font-mono');
    await expect(line).toContainText(rupees(PRICE));
    await expect(cells.filter({ hasText: /^3$/ })).toHaveCount(1); // delivered
    await expect(cells.filter({ hasText: /^1$/ })).toHaveCount(4); // line no., requested, authorised, open
  });

  await step(pur, 'records the receipt of the 1 unit, adds the photo and verifies → QUARANTINE', () => receiveAndVerify(pur, 1));

  await step(eng, 'inspects the quarantined unit (Unfit)', () =>
    inspectUnfit(eng, { rma, caseId, line: `Inspect · 1 NOS · ${cust.customer_name}`, fault: 'Can bulged, electrolyte dried' }));

  await step(pur, 'disposes CREDIT for 1: a credit-note request for 1 on the invoice, awaiting Finance', async () => {
    await dispose(pur, { kind: 'Credit', qty: 1, left: 1, reason: 'Unfit unit — credit the customer' });
    const page = pur.page;
    await expect(page.getByText('HANDOFF PENDING')).toBeVisible();
    await expect(page.getByText(sale.invoiceNumber, { exact: true })).toBeVisible();
    await expect(page.getByText('· 1 · awaiting Finance')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Issue credit note' })).toHaveCount(0); // Finance's
  });

  await step(fin, `issues the SALES_RETURN credit note for 1 unit only: ${rupees(CN_TOTAL)} (not the ${rupees(INV_TOTAL)} invoice)`, async () => {
    const page = fin.page;
    await go(fin, '/f/returns');
    await page.getByPlaceholder('RMA, sales order, customer').fill(rma);
    const row = page.getByRole('row').filter({ hasText: cust.customer_name });
    await expect(row).toHaveCount(1);
    await row.click();
    await page.getByRole('button', { name: 'Issue credit note' }).click();
    const d = drawer(page, 'Issue sales-return credit note');
    await d.getByRole('button', { name: 'Issue credit note' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(/^CN\/[A-Z]+\/\d+\/\d{2}-\d{2}$/)).toBeVisible();
    await expect(page.getByText(rupees(CN_TOTAL), { exact: true })).toBeVisible();
    await expect(page.getByText('HANDOFF VERIFIED')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post refund' })).toHaveCount(0); // CREDIT, not REFUND
    const cn = await sql<{ q: string; t: string; inv: string }>(
      `SELECT l.quantity::int::text AS q, cn.total_paise::text AS t, i.total_paise::text AS inv
         FROM br08_credit_notes cn JOIN br08_credit_note_lines l ON l.credit_note_id=cn.id JOIN br08_invoices i ON i.id=cn.invoice_id
        WHERE cn.invoice_id=$1 AND cn.reason_code='SALES_RETURN'`, [sale.invoiceId]);
    expect(cn).toHaveLength(1);
    expect(cn[0]).toMatchObject({ q: '1', t: String(CN_TOTAL), inv: String(INV_TOTAL) });
  });

  await step(fin, `the invoice itself is untouched: still ${rupees(INV_TOTAL)} for 3`, async () => {
    const page = fin.page;
    await go(fin, `/f/invoices/${sale.invoiceId}`);
    await expect(page.locator('h1').first()).toHaveText(sale.invoiceNumber);
    await expect(totalOf(page, 'Invoice total')).toHaveText(rupees(INV_TOTAL));
    await expect(page.getByText('3 NOS', { exact: true })).toBeVisible();
  });

  await step(sal, 'over-return: 4 is refused in the drawer (3 delivered); 3 is refused by the server (only 2 left after the RMA)', async () => {
    const d = await registerReturn(sal, { soNumber: sale.soNumber, delivered: '3 NOS delivered', qty: 4, reason: 'Rest of the lot', summary: `Flow ${RUN}: rest` });
    await expect(d.getByRole('button', { name: 'Register return' })).toBeDisabled(); // over the delivered qty: blocked in the drawer
    await expect(d.getByText('Max 3 delivered')).toBeVisible();
    await d.getByLabel('Return qty').fill('3');
    await d.getByRole('button', { name: 'Register return' }).click();
    await expect(d.getByText(/exceeds what can still be returned on line 1 \(delivered 3(\.0+)? minus already authorised returns = 2/)).toBeVisible();
    await expect(sal.page).toHaveURL(/\/s\/returns$/);
  }, { expectError: /\/return-cases -> 400/ });

  let case2 = '';
  await step(sal, 'registers the remaining 2 on a new request (the first return left them untouched)', async () => {
    const d = drawer(sal.page, 'Register customer return');
    await d.getByLabel('Return qty').fill('2');
    await d.getByRole('button', { name: 'Register return' }).click();
    await expect(sal.page).toHaveURL(/\/s\/returns\/[0-9a-f-]{36}$/);
    case2 = sal.page.url().split('/').pop()!;
    expect(case2).not.toBe(caseId);
    await expect(sal.page.locator('h1').first()).toHaveText('Return request');
    const line = sal.page.getByRole('row').filter({ hasText: sale.item.code }).first();
    await expect(line.locator('span.font-mono').filter({ hasText: /^3$/ })).toHaveCount(1); // delivered 3 (unchanged by the first RMA)
    await expect(line.locator('span.font-mono').filter({ hasText: /^2$/ }).first()).toBeVisible(); // requested 2
  });

  await step(pur, `Customer returns: ${rma} (authorised 1) and the new request for 2 (not yet authorised) on ${sale.soNumber}`, async () => {
    const page = pur.page;
    await go(pur, '/p/returns');
    await page.getByPlaceholder('RMA, sales order, customer').fill(cust.customer_name);
    const rows = page.getByRole('row').filter({ hasText: cust.customer_name });
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: rma })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Not yet authorised' })).toHaveCount(1);
    const q = await sql<{ n: string; a: string }>(
      `SELECT count(*)::text AS n, coalesce(sum(cn.total_paise),0)::text AS a FROM br08_credit_notes cn WHERE cn.invoice_id=$1`, [sale.invoiceId]);
    expect(q[0], 'one credit note, for the 1 returned unit').toEqual({ n: '1', a: String(CN_TOTAL) });
  });

  await apiStep(t.sales, 'the second request is still bounded: authorising it would leave 0 returnable (server view)', async () => {
    const c = await apiAs(t.sales, 'GET', `/return-cases/${case2}`);
    expect(c.status).toBe('REGISTERED');
    expect(Number(c.lines[0].requested_qty)).toBe(2);
    expect(Number(c.lines[0].delivered_qty)).toBe(3);
  });

  await closePanels(sal, pur, eng, fin);
});
