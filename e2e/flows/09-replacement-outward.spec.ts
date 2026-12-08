// 9 · BR-12 return remedied by REPLACEMENT (not a refund): disposition REPLACE -> BR-11 replacement outward (backend CLAUDE.md
// §4l "BR-11 adapter"; brightech-jms test/br12.e2e-spec.ts "BR-11 replacement outward" + "REPLACE settles").
//
// Precondition (api): a BR-11 sale of 2 × ₹3,150.00 to this run's customer (7 received into MAIN STORE, 2 shipped, POD,
// PRODUCT_SALES invoice ₹7,434.00).
// UI: SALES registers a return of 1 -> PURCHASE authorises (RMA), receives, photo, verifies (QUARANTINE) -> ENGINEER inspects
//   -> PURCHASE disposes REPLACE (handoff pending: no outward yet; Sales sees "not created yet") -> PURCHASE creates the
//   replacement outward (DRAFT), dispatches it with the packing photo + custody evidence -> ROUT-<CODE>-000001, ledger reserve
//   + ISSUE out of MAIN STORE (the returned unit stays in QUARANTINE), the disposition HANDOFF VERIFIED, the original order line
//   and invoice untouched (no charge, no credit note) -> STORES sees MAIN 4 / QUARANTINE 1 -> SALES sees the ROUT on the
//   return, no ship action -> FINANCE has nothing to do (no credit note / refund action) -> PURCHASE records the delivery ->
//   SALES records the outcome -> PURCHASE closes the RMA.
// Role boundaries: Sales / Finance cannot create or dispatch the replacement (UI hides it; the API answers 403).
import { expect, test } from '@playwright/test';
import {
  RUN, apiAs, apiStep, closeDb, closePanels, createCustomer, createTeam, drawer, go, openPanel, rupees, sql, step,
} from './fx';
import { productSale } from './lib/returns';
import { ensureProductInvoicingConfig, note } from './lib/sales';
import { evidence } from './lib/supplier-returns';
import { authoriseReturn, dispose, inspectUnfit, receiveAndVerify, registerReturn, softStep } from './lib/unhappy';

test.afterAll(closeDb);

const PRICE = 315_000; // ₹3,150.00
const INV_TOTAL = Math.round(2 * PRICE * 1.18); // ₹7,434.00

test('9 · Replacement outward: return remedy REPLACE → replacement ships → linked to the RMA', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,ENGINEER,STORES_QUALITY,FINANCE' },
}, async ({ browser }, info) => {
  const t = await createTeam('RPL');
  const cust = await createCustomer('RPL');
  const cfg = await test.step('setup: product-invoicing config (fill only what is missing)', () => ensureProductInvoicingConfig(t));
  for (const c of cfg) note('config', c);
  const approver = (await sql<{ r: string }>(`SELECT approver_role_code AS r FROM br09_authority_config
     WHERE decision_kind='REPLACEMENT_APPROVAL' AND company_id=(SELECT id FROM legal_entities WHERE entity_code='BLR')`))[0]?.r;
  expect(approver, 'REPLACEMENT_APPROVAL authority (client config, used as configured; only advance replacements need it)').toBe('SALES');
  const sale = await apiStep(t.purchase, `BR-11 sale 2 × ${rupees(PRICE)} → dispatch → POD → PRODUCT_SALES invoice (${rupees(INV_TOTAL)})`,
    () => productSale(t, cust.id, 2, PRICE));
  expect(sale.invoiceTotalPaise).toBe(INV_TOTAL);
  const shippedBefore = (await sql<{ q: string; i: string }>(
    `SELECT br11_line_shipped_qty($1)::int::text AS q, br11_line_invoiceable_qty($1)::int::text AS i`, [sale.solId]))[0];

  const sal = await openPanel(browser, info, t.sales);
  const pur = await openPanel(browser, info, t.purchase);
  const eng = await openPanel(browser, info, t.engineer);
  const sto = await openPanel(browser, info, t.stores);
  const fin = await openPanel(browser, info, t.finance);
  const P = pur.page;
  let caseId = ''; let rma = ''; let outwardId = ''; let rout = '';

  // ---------------------------------------------------------------- register -> RMA -> quarantine -> inspection
  await step(sal, 'registers a return of 1 of the 2 delivered', async () => {
    const d = await registerReturn(sal, { soNumber: sale.soNumber, delivered: '2 NOS delivered', qty: 1, reason: 'Dead on arrival', summary: `Flow ${RUN}: wants a replacement` });
    await d.getByRole('button', { name: 'Register return' }).click();
    await expect(sal.page).toHaveURL(/\/s\/returns\/[0-9a-f-]{36}$/);
    caseId = sal.page.url().split('/').pop()!;
  });
  await step(pur, 'authorises the request (RMA)', async () => { rma = await authoriseReturn(pur, caseId, 'DOA within the window; customer wants a replacement'); });
  await step(pur, 'records the receipt of the 1 unit, adds the photo and verifies → QUARANTINE', () => receiveAndVerify(pur, 1));
  await step(eng, 'inspects the returned unit (Unfit)', () =>
    inspectUnfit(eng, { rma, caseId, line: `Inspect · 1 NOS · ${cust.customer_name}`, fault: 'No output; internal short' }));

  // ---------------------------------------------------------------- disposition REPLACE
  await step(pur, 'disposes REPLACE for 1: handoff pending until a replacement ships; no credit-note request', async () => {
    await dispose(pur, { kind: 'Replace', qty: 1, left: 1, reason: 'Customer wants a like-for-like replacement' });
    await expect(P.getByText('REPLACE', { exact: true })).toBeVisible();
    await expect(P.getByText('HANDOFF PENDING')).toBeVisible();
    await expect(P.getByRole('button', { name: 'Create replacement outward' })).toBeVisible();
    await expect(P.getByText(/Credit-note request/)).toHaveCount(0);
  });
  await step(sal, 'sees the REPLACE disposition: "Replacement outward not created yet (Purchase)"; no ship action for Sales', async () => {
    const page = sal.page;
    await go(sal, `/s/returns/${caseId}`);
    await expect(page.locator('h1').first()).toHaveText(rma);
    await expect(page.getByText('Replacement outward not created yet (Purchase)')).toBeVisible();
    await expect(page.getByRole('button', { name: /Create replacement outward|^Dispatch$|Record delivery/ })).toHaveCount(0);
  });

  // ---------------------------------------------------------------- replacement outward (BR-11 adapter, PURCHASE)
  await step(pur, 'creates the replacement outward (courier): DRAFT, no number yet', async () => {
    await P.getByRole('button', { name: 'Create replacement outward' }).click();
    const d = drawer(P, 'Create replacement outward');
    await expect(d.getByText('A replacement ships at no charge on its own ROUT number', { exact: false })).toBeVisible();
    await d.getByRole('radio', { name: 'Courier' }).click();
    await d.getByLabel('Recipient').fill('Flow customer stores');
    await d.getByLabel('Destination address').fill('Flow customer site, Peenya, Bengaluru');
    await d.getByLabel('Carrier', { exact: true }).fill('Flow Courier'); // required for COURIER (DB rule, now marked in the form)
    await d.getByRole('button', { name: 'Create draft outward' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText('Replacement', { exact: true })).toBeVisible();
    await expect(P.getByText('Draft', { exact: true })).toBeVisible();
    await expect(P.getByText('DRAFT', { exact: true })).toBeVisible();
    await expect(P.getByText('HANDOFF PENDING')).toBeVisible();
    const o = (await sql<{ id: string; n: string | null; q: string }>(
      `SELECT o.id, o.outward_number AS n, o.qty::int::text AS q FROM br11_replacement_outwards o JOIN br12_replacement_requests r ON r.id=o.br12_replacement_request_id
         JOIN br12_return_lines l ON l.id=r.return_line_id WHERE l.return_case_id=$1`, [caseId]));
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ n: null, q: '1' });
    outwardId = o[0].id;
  });

  await apiStep(t.sales, 'boundary: Sales and Finance cannot create or dispatch a replacement outward (403)', async () => {
    const body = { packing_photo_uri: 's3://flow/p.png', custody_handover_evidence_uri: 's3://flow/c.png' };
    await apiAs(t.sales, 'POST', `/replacement-outwards/${outwardId}/dispatch`, body, { expectStatus: 403 });
    await apiAs(t.finance, 'POST', `/replacement-outwards/${outwardId}/dispatch`, body, { expectStatus: 403 });
    const reqId = (await sql<{ id: string }>(`SELECT br12_replacement_request_id AS id FROM br11_replacement_outwards WHERE id=$1`, [outwardId]))[0].id;
    await apiAs(t.sales, 'POST', '/replacement-outwards', {
      replacement_request_id: reqId, dispatch_mode: 'COURIER', recipient_name: 'x', destination_address: 'y' }, { expectStatus: 403 });
  });

  await step(pur, 'dispatches the replacement with the packing photo + custody evidence → ROUT number, ledger ISSUE, handoff VERIFIED', async () => {
    await P.getByRole('button', { name: 'Dispatch', exact: true }).click();
    const d = drawer(P, 'Dispatch replacement');
    await expect(d.getByText('Dispatch reserves confirmed stock and issues it out of MAIN_STORE')).toBeVisible();
    // both evidence files are mandatory: Dispatch stays disabled and the form lists them
    await expect(d.getByRole('button', { name: 'Dispatch', exact: true })).toBeDisabled();
    await expect(d.getByTestId('missing-fields')).toContainText('Packing photo');
    await expect(d.getByTestId('missing-fields')).toContainText('Custody handover evidence');
    await evidence(d, 'replacement-packing.png', 0);
    await evidence(d, 'courier-handover.png', 1);
    await d.getByLabel('Tracking reference (optional)').fill(`AWB-RPL-${RUN}`);
    await d.getByRole('button', { name: 'Dispatch', exact: true }).click();
    await expect(d).toHaveCount(0);
    const o = (await sql<{ n: string; s: string; j: string }>(
      `SELECT outward_number AS n, status AS s, ledger_issue_journal_id::text AS j FROM br11_replacement_outwards WHERE id=$1`, [outwardId]))[0];
    expect(o.s).toBe('DISPATCHED');
    expect(o.n).toMatch(/^ROUT-BLR-\d{6}$/);
    rout = o.n;
    await expect(P.getByText(rout, { exact: true })).toBeVisible();
    await expect(P.getByText('DISPATCHED', { exact: true })).toBeVisible();
    await expect(P.getByText(`AWB-RPL-${RUN}`, { exact: false })).toBeVisible();
    await expect(P.getByText('HANDOFF VERIFIED')).toBeVisible();
    await expect(P.getByRole('button', { name: 'Record delivery' })).toBeVisible();
    const j = (await sql<{ m: string; k: string; q: string; to: string | null }>(
      `SELECT movement_type AS m, reference_kind AS k, qty::int::text AS q, to_location_id::text AS to FROM fdn_inventory_journal WHERE id=$1`, [o.j]))[0];
    expect(j, 'ledger: ISSUE of 1 out of MAIN (no destination)').toEqual({ m: 'ISSUE', k: 'BR11_REPLACEMENT_ISSUE', q: '1', to: null });
    const after = (await sql<{ q: string; i: string }>(
      `SELECT br11_line_shipped_qty($1)::int::text AS q, br11_line_invoiceable_qty($1)::int::text AS i`, [sale.solId]))[0];
    expect(after, 'no double billing: the original order line is untouched').toEqual(shippedBefore);
  });

  await step(sto, 'inventory: MAIN STORE 4 (7 in − 2 sold − 1 replacement), QUARANTINE 1 (the returned unit)', async () => {
    const page = sto.page;
    await go(sto, `/st/inventory?item=${sale.item.id}`);
    const byRole = page.locator('section').filter({ hasText: 'By location role' });
    await expect(byRole.locator('> div').filter({ hasText: /^MAIN STORE/ })).toContainText('4 NOS');
    await expect(byRole.locator('> div').filter({ hasText: /^QUARANTINE/ })).toContainText('1 NOS');
  });

  await step(sal, `sees the replacement ${rout || 'ROUT'} DISPATCHED on its return; still no ship / delivery action`, async () => {
    const page = sal.page;
    await page.reload();
    await expect(page.getByText(rout, { exact: true })).toBeVisible();
    await expect(page.getByText('DISPATCHED', { exact: true })).toBeVisible();
    await expect(page.getByText('HANDOFF VERIFIED')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Dispatch$|Record delivery|Create replacement outward/ })).toHaveCount(0);
  });

  await step(fin, 'Finance: nothing to settle for a replacement — no credit note / refund action; the invoice stands', async () => {
    const page = fin.page;
    await go(fin, `/f/returns/${caseId}`);
    await expect(page.locator('h1').first()).toHaveText(rma);
    await expect(page.getByText(rout, { exact: true })).toBeVisible();
    await expect(page.getByText('Nothing for Finance yet', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: /Issue credit note|Post refund|^Dispatch$|Record delivery/ })).toHaveCount(0);
    const cn = await sql<{ n: string }>(`SELECT count(*)::text AS n FROM br08_credit_notes WHERE invoice_id=$1`, [sale.invoiceId]);
    expect(cn[0].n, 'a replacement raises no credit note').toBe('0');
    await go(fin, `/f/invoices/${sale.invoiceId}`);
    await expect(page.locator('h1').first()).toHaveText(sale.invoiceNumber);
    await expect(page.getByText(rupees(INV_TOTAL)).first()).toBeVisible();
  });

  // ---------------------------------------------------------------- the outward -> RMA link (no outward screen)
  await apiStep(t.sales, `the replacement outward reads back its RMA (${rma || 'RMA'}), customer and item`, async () => {
    const o = await apiAs(t.sales, 'GET', `/replacement-outwards/${outwardId}`);
    expect(o).toMatchObject({ id: outwardId, outward_number: rout, status: 'DISPATCHED', rma_number: rma, customer_name: cust.customer_name, item_id: sale.item.id });
  });
  await step(pur, `the BR-11 Outwards list does not carry the replacement (${rout || 'ROUT'}): it lives on the RMA only`, async () => {
    await go(pur, '/p/supply/outwards');
    await P.getByLabel('Search outwards').fill(rout);
    await expect(P.getByText('No outwards match')).toBeVisible();
    await expect(P.getByRole('link').filter({ hasText: rout })).toHaveCount(0);
  });
  info.annotations.push({ type: 'gap', description: 'Replacement outward has no screen of its own: GET /replacement-outwards/:id (with rma_number) is unused by the UI '
    + '(src/pages/returns/api.ts:65 returnsApi.outward has no caller) and /p/supply/outwards lists SOUT batches only, so the ROUT → RMA '
    + 'link is visible only on the return case (OutwardBlock, src/pages/returns/ReturnDetailPage.tsx:417). Asserted through the API.' });

  // ---------------------------------------------------------------- delivery (straight after dispatch) -> outcome -> close
  let delivered = false;
  await softStep(pur, 'records the replacement delivery straight after dispatch (current minute)',
    'Replacement delivery drawer sends the picked minute\'s FIRST second (src/pages/returns/ReturnDrawers.tsx:234 '
    + '`new Date(at).toISOString()`), so a POD in the same minute as the dispatch lands before dispatched_at and the server refuses it '
    + '("delivery time must be between dispatch and now", br11_record_replacement_delivery 029:1431) — same defect as bug C, fixed only in '
    + 'the sales-outward PodDrawer (deliveredAtIso)', async () => {
      await go(pur, `/p/returns/${caseId}`);
      await P.getByRole('button', { name: 'Record delivery' }).click();
      const d = drawer(P, 'Record replacement delivery');
      const nowMinute = await P.evaluate(() => {
        const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
        return x.toISOString().slice(0, 16);
      });
      await d.getByLabel('Delivered at').fill(nowMinute);
      await d.getByLabel('Received by').fill('Flow customer stores');
      await evidence(d, 'replacement-pod.png');
      await d.getByRole('button', { name: 'Record delivery' }).click();
      await expect.poll(async () => (await d.count()) === 0 || (await d.getByText(/delivery time must be between dispatch and now/).count()) > 0,
        { message: 'delivery saved or refused' }).toBe(true);
      delivered = (await d.count()) === 0;
      if (!delivered) await d.getByRole('button', { name: 'Cancel' }).click();
    });
  if (!delivered) {
    await apiStep(t.purchase, 'records the replacement delivery (UI refused it, see bug)', async () => {
      const at = (await sql<{ t: Date }>(`SELECT dispatched_at + interval '1 millisecond' AS t FROM br11_replacement_outwards WHERE id=$1`, [outwardId]))[0].t;
      await apiAs(t.purchase, 'POST', `/replacement-outwards/${outwardId}/delivery`, {
        delivered_at: new Date(at).toISOString(), received_by_name: 'Flow customer stores', pod_uri: `s3://flow/rpod-${RUN}.png` });
    });
  }
  await step(pur, `sees ${rout || 'the replacement'} DELIVERED on the RMA`, async () => {
    await P.reload();
    await expect(P.getByText(rout, { exact: true })).toBeVisible();
    await expect(P.getByText('DELIVERED', { exact: true })).toBeVisible();
    await expect(P.getByRole('button', { name: 'Record delivery' })).toHaveCount(0);
  });

  await step(sal, 'records the outcome to the customer (replacement delivered)', async () => {
    const page = sal.page;
    await page.reload();
    await page.getByRole('button', { name: 'Record', exact: true }).click();
    const d = drawer(page, 'Record customer communication');
    await d.getByRole('radio', { name: 'Outcome' }).click();
    await d.getByRole('radio', { name: 'Phone' }).click();
    await d.getByLabel('Recipient').fill('Flow customer buyer');
    await d.getByLabel('Summary').fill(`Replacement ${rout} delivered against ${rma}`);
    await d.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(`Replacement ${rout} delivered against ${rma}`, { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close return case' })).toHaveCount(0); // closing is Purchase's
  });

  await step(pur, `closes ${rma || 'the RMA'}: every unit disposed, replacement handoff verified, outcome communicated`, async () => {
    await P.reload();
    await P.getByRole('button', { name: 'Close return case' }).click();
    const d = drawer(P, 'Close return case');
    await d.getByLabel('Reason').fill(`Replaced via ${rout}`);
    await d.getByRole('button', { name: 'Close case' }).click();
    await expect(d).toHaveCount(0);
    await expect(P.getByText('CLOSED', { exact: true }).first()).toBeVisible();
    const c = (await sql<{ s: string }>(`SELECT status AS s FROM br12_return_cases WHERE id=$1`, [caseId]))[0];
    expect(c.s).toBe('CLOSED');
  });

  await closePanels(sal, pur, eng, sto, fin);
});
