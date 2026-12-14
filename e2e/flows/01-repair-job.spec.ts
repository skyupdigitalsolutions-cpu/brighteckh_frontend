// 1 · Service / repair job, end to end across five role panels (Purchase · Engineer · Sales · Stores · Finance).
//
// UI handoffs: JIN → group → expand → unit photo + verify (Job ID) → assign engineer · engineer custody → inspection session
// → report (+photo) · Purchase accepts · Sales sends the released quote · Purchase allocates / verifies / authorises /
// rechecks / releases · PO create → release → acknowledge · Stores GRN → line photo → post · engineer acknowledges issued
// parts → repair session → repair report → test cycle PASS → handoff · Purchase releases for dispatch → Dispatch screen:
// batch → dispatch (challan) → print challan → proof of delivery · Finance: Repair invoices queue → preview → issue tax invoice
// (₹ figures) → print 3 copies → record payment → invoice PAID, job CLOSED.
// API fast-forwards (no UI in the listed flow, or [connective] steps): material request, stock check / RFQ / offer / quote /
// release to Sales, customer response + authority, post-GRN re-authorise / recheck / release / reserve / issue.
import { expect, test } from '@playwright/test';
import {
  RUN, apiAs, apiStep, closeDb, closePanels, createCustomer, createSupplier, createTeam, drawer, go, openPanel, rupees,
  sql, step, todayIst,
} from './fx';
import {
  createApprovedItem, createAssembly, createCustodyLocation, dropBenign, fillMissingInvoicingProfile, photo, pickLookup, rowPaged,
  totalValue,
} from './lib/repair';

test.afterAll(closeDb);

// Money of the story. Quote / PO prices are rupee decimals; the invoice is paise.
const SUPPLIER_UNIT = 123.45; // offer: 10 x 123.45 -> PO value 1,234.50
const MAT_QTY = 8;
const MAT_UNIT = 152.5; // quote MATERIAL 8 x 152.50 = 1,220.00
const SVC_UNIT = 11230; // quote REPAIR_SERVICE 1 x 11,230.00
const PRE_TAX = MAT_QTY * MAT_UNIT + SVC_UNIT; // 12,450.00
// Invoice (KA customer, KA company -> CGST 9 % + SGST 9 % per line, rounded half-up to the paisa).
const LINE_PAISE = [Math.round(MAT_QTY * MAT_UNIT * 100), Math.round(SVC_UNIT * 100)];
const SUB_PAISE = LINE_PAISE.reduce((a, b) => a + b, 0);
const CGST_PAISE = LINE_PAISE.reduce((a, l) => a + Math.round((l * 9) / 100), 0);
const TOTAL_PAISE = SUB_PAISE + 2 * CGST_PAISE;

// Engineer job screens read GET /jobs/:id/inspection-report through orNull(): 404 = "no report yet" (no toast).
const NO_REPORT_YET = /^GET \/api\/jobs\/[0-9a-f-]{36}\/inspection-report -> 404$/;
// RepairReportPage.tsx:34 reads GET /jobs/:id/repair-report the same way (404 -> null = not submitted yet).
const NO_REPAIR_REPORT_YET = /^GET \/api\/jobs\/[0-9a-f-]{36}\/repair-report -> 404$/;

test('1 · Repair job: intake → inspect → authorise → PO → receive → repair/test → dispatch → invoice',
  { annotation: { type: 'roles', description: 'PURCHASE,ENGINEER,SALES,STORES_QUALITY,FINANCE' } },
  async ({ browser }, info) => {
    // ------------------------------------------------------------------ seed (this run only)
    const t = await createTeam('RJ');
    const cust = await createCustomer('RJ');
    const sup = await createSupplier('RJ');
    const asm = await createAssembly('RJ');
    const rack = await createCustodyLocation('RJ');
    const item = await createApprovedItem(t.purchase, 'RJ capacitor');
    const profileFilled = await fillMissingInvoicingProfile(t.admin);
    if (profileFilled.length) {
      test.info().annotations.push({ type: 'config', description: `BR-08 invoicing profile was empty; filled: ${profileFilled.join(', ')}` });
    }

    const pur = await openPanel(browser, info, t.purchase);
    const eng = await openPanel(browser, info, t.engineer);
    await eng.page.setViewportSize({ width: 390, height: 844 });
    const sal = await openPanel(browser, info, t.sales);
    const sto = await openPanel(browser, info, t.stores);
    const fin = await openPanel(browser, info, t.finance);
    const P = pur.page; const E = eng.page; const S = sal.page; const ST = sto.page; const F = fin.page;

    const s: Record<string, string> = {};

    // ================================================================== BR-02 intake
    await step(pur, 'creates the inward receipt (JIN) for the customer', async () => {
      await go(pur, '/p/inward');
      await P.getByRole('button', { name: 'Create JIN' }).first().click();
      const d = drawer(P, 'Create inward receipt');
      await pickLookup(P, d, /^Customer/, cust.customer_name, cust.customer_name);
      await d.getByRole('radio', { name: 'WALK IN' }).click();
      await d.getByLabel('Customer DC no.').fill(`DC-RJ-${RUN}`);
      await d.getByRole('button', { name: 'Save & add equipment' }).click();
      await expect(P).toHaveURL(/\/p\/inward\/[0-9a-f-]{36}$/);
      s.jin = /\/p\/inward\/([0-9a-f-]{36})/.exec(P.url())![1];
      s.jinNumber = (await apiAs(t.purchase, 'GET', `/inward-receipts/${s.jin}`)).jin_number;
      await expect(P.getByText(s.jinNumber).first()).toBeVisible();
    });

    await step(pur, 'adds a 1-unit equipment group and expands it into the rack', async () => {
      await P.getByRole('button', { name: 'Add equipment group' }).first().click();
      const d = drawer(P, 'Add equipment group');
      await pickLookup(P, d, /^Equipment \(assembly\)/, asm.assembly_name, asm.assembly_name);
      await expect(d.getByLabel('Quantity received')).toHaveValue('1');
      await d.getByRole('button', { name: 'Add group' }).click();
      await expect(d).toHaveCount(0);
      await pickLookup(P, P, /^Store location/, rack.location_name, rack.location_name);
      await P.getByRole('button', { name: 'Expand into 1 unit' }).click();
      await expect(P.getByRole('button', { name: 'Verify unit' })).toBeVisible();
    });

    await step(pur, 'photographs the unit and verifies it → Job ID', async () => {
      await P.getByRole('button', { name: 'Verify unit' }).click();
      const d = drawer(P, 'Verify unit 1 of 1');
      await d.getByLabel('Serial number').fill(`SN-RJ-${RUN}`);
      await d.getByLabel('Reported fault').fill('Trips on DC bus overvoltage');
      await d.locator('input[type=file]').first().setInputFiles(photo('unit.png'));
      await expect(d.getByText('1 photo attached')).toBeVisible();
      await d.getByRole('button', { name: 'Verify & create Job ID' }).click();
      await expect(drawer(P, 'Assign engineer')).toBeVisible();
      const unit = (await apiAs(t.purchase, 'GET', `/inward-receipts/${s.jin}`)).equipment_units[0];
      expect(unit.verification_status).toBe('VERIFIED');
      s.job = unit.job_id; s.jobNumber = unit.job_number;
      await expect(drawer(P, 'Assign engineer').getByText(`Unit verified · Job ${s.jobNumber} created`)).toBeVisible();
    });

    await step(pur, 'assigns the engineer', async () => {
      const d = drawer(P, 'Assign engineer');
      await expect(d.getByRole('radiogroup', { name: 'Choose an engineer' }).getByRole('radio').first()).toBeAttached();
      // The search box only shows when the company has more engineers than fit on one page.
      const search = d.getByPlaceholder('Search engineers');
      if (await search.count()) await search.fill(t.engineer.name);
      await d.getByText(t.engineer.name, { exact: true }).click();
      await d.getByRole('button', { name: `Assign to ${t.engineer.name}` }).click();
      await expect(d).toHaveCount(0);
      await expect(P.getByText(`${t.engineer.name} · PENDING · awaiting custody`)).toBeVisible();
    });

    await step(sal, 'boundary: Sales cannot verify or assign on the JIN', async () => {
      await go(sal, `/p/inward/${s.jin}`);
      await expect(S).not.toHaveURL(/\/p\//);
      await expect(S.getByRole('button', { name: /^Assign/ })).toHaveCount(0);
      await expect(S.getByRole('button', { name: 'Verify unit' })).toHaveCount(0);
    });

    // ================================================================== BR-03 custody → inspection → report
    await step(eng, 'sees the newly assigned job in My jobs (GET /my-jobs) before opening it', async () => {
      await go(eng, '/jobs');
      await expect(E.getByText(s.jobNumber)).toBeVisible();
      dropBenign(eng, NO_REPORT_YET);
    });

    await step(eng, 'acknowledges custody of the unit', async () => {
      await E.getByText(s.jobNumber).click();
      await E.getByRole('button', { name: 'Acknowledge custody' }).click();
      await E.getByRole('button', { name: 'I have the unit' }).click();
      await expect(E).toHaveURL(new RegExp(`/jobs/${s.job}/inspect$`));
      dropBenign(eng, NO_REPORT_YET);
    });

    await step(eng, 'runs an inspection session (start → stop); the report stays locked until the timer starts', async () => {
      // E1 (14 Dec 2026): report disabled before the timer, and a direct link shows the lock
      await expect(E.getByTestId('open-report-locked')).toBeDisabled();
      await E.goto(E.url().replace(/\/inspect$/, '/report'));
      await expect(E.getByTestId('report-locked')).toBeVisible();
      await E.getByRole('link', { name: 'Go to the inspection timer' }).click();
      await expect(E).toHaveURL(new RegExp(`/jobs/${s.job}/inspect$`));
      await E.getByRole('button', { name: 'Start', exact: true }).click();
      await E.getByRole('button', { name: 'Stop', exact: true }).click();
      await expect(E.getByText('Session recorded · read-only')).toBeVisible();
      dropBenign(eng, NO_REPORT_YET);
    });

    await step(eng, 'writes the inspection report with a photo and submits it', async () => {
      await E.getByRole('button', { name: 'Open inspection report' }).click();
      await expect(E).toHaveURL(new RegExp(`/jobs/${s.job}/report$`));
      await expect(E.getByText('Add at least one photo to submit')).toBeVisible();
      await E.locator('input[type=file]').first().setInputFiles(photo('inspection.png'));
      await expect(E.getByText('Choose an outcome')).toBeVisible(); // photo gate met
      await E.getByRole('radio', { name: /^Repair required/ }).click();
      await E.getByLabel('What did you find?').fill('DC bus capacitors bulged; replace 8 caps');
      await expect(E.getByText('1 photo attached')).toBeVisible();
      await E.getByRole('button', { name: 'Submit report' }).click();
      await expect(E.getByText('Waiting for Purchase review')).toBeVisible();
      await expect(E.getByRole('button', { name: 'Accept report' })).toHaveCount(0); // boundary: engineer can't review
      dropBenign(eng, NO_REPORT_YET);
    });

    await step(pur, 'finds the job in Jobs and accepts the inspection report', async () => {
      await go(pur, '/p/jobs');
      await P.getByPlaceholder('Search job ID, equipment, customer').fill(s.jobNumber);
      await expect(P.getByText(s.jobNumber, { exact: true })).toBeVisible();
      await go(pur, `/p/jobs/${s.job}/inspection`);
      await expect(P.getByText('DC bus capacitors bulged; replace 8 caps')).toBeVisible();
      await P.getByRole('button', { name: 'Accept report' }).click();
      await expect(P.getByText(/^Accepted by /)).toBeVisible();
      await expect(P.getByRole('button', { name: 'Accept report' })).toHaveCount(0);
    });

    await step(eng, 'sees the accepted report open the repair flow', async () => {
      await go(eng, `/jobs/${s.job}`);
      await expect(E.getByText('Repair & test')).toBeVisible();
    });

    // ================================================================== [BR-03/04 connective: MR → stock check → RFQ → offer → quote]
    await apiStep(t.engineer, 'raises + submits the material request (8 caps)', async () => {
      s.mr = (await apiAs(t.engineer, 'POST', `/jobs/${s.job}/material-requests`, { priority: 'NORMAL' })).id;
      await apiAs(t.engineer, 'POST', `/material-requests/${s.mr}/lines`, { item_bridge_id: item.bridgeId, quantity: MAT_QTY });
      await apiAs(t.engineer, 'POST', `/material-requests/${s.mr}/submit`);
    });

    await apiStep(t.purchase, 'stock check → RFQ → supplier offer (valid) → quote → release to Sales', async () => {
      await apiAs(t.purchase, 'POST', `/material-requests/${s.mr}/start-processing`);
      const chk = await apiAs(t.purchase, 'POST', `/jobs/${s.job}/stock-checks`, { material_request_id: s.mr });
      expect(Number(chk.lines[0].shortage_quantity)).toBe(MAT_QTY);
      const sh = await apiAs(t.purchase, 'GET', `/jobs/${s.job}/shortages`);
      const rfq = await apiAs(t.purchase, 'POST', `/jobs/${s.job}/rfqs`, {
        lines: [{ shortage_source_id: sh[0].id, technical_specification: '470uF 450V 105C' }],
      });
      const inv = await apiAs(t.purchase, 'POST', `/rfqs/${rfq.id}/supplier-invites`, { supplier_name_snapshot: sup.legal_name });
      await apiAs(t.purchase, 'POST', `/rfqs/${rfq.id}/offers`, {
        supplier_invite_id: inv.id, lines: [{ rfq_line_id: rfq.lines[0].id, offered_quantity: 10, quoted_unit_price: SUPPLIER_UNIT }],
      });
      s.offerLine = (await apiAs(t.purchase, 'GET', `/rfqs/${rfq.id}`)).offers[0].lines[0].id;
      await apiAs(t.purchase, 'POST', `/offer-lines/${s.offerLine}/mark-validity`, { valid: true });
      const q = await apiAs(t.purchase, 'POST', `/jobs/${s.job}/quotes`, {
        quote_type: 'ITEM', reference_offer_line_id: s.offerLine, procurement_offer_line_id: s.offerLine,
        lines: [
          { line_type: 'MATERIAL', line_description: 'DC bus capacitor 470uF', quantity: MAT_QTY, uom: 'NOS', net_unit_price_pre_tax: MAT_UNIT },
          { line_type: 'REPAIR_SERVICE', line_description: 'Drive repair and load test', quantity: 1, uom: 'NOS', net_unit_price_pre_tax: SVC_UNIT },
        ],
      });
      expect(Number(q.revision.revised_pre_tax)).toBe(PRE_TAX);
      s.quote = q.id; s.revision = q.revision.id;
      s.quoteNumber = (await apiAs(t.purchase, 'GET', `/quotes/${s.quote}`)).quote_number;
      await apiAs(t.purchase, 'POST', `/quotes/${s.quote}/release-to-sales`, { assigned_sales_id: t.sales.id });
    });

    // ================================================================== Release reaches the assigned Sales person everywhere
    await step(sal, 'the released quote is on the dashboard, in the bell and on the To send badge', async () => {
      await go(sal, '/s');
      await expect(S.getByRole('link', { name: new RegExp(s.quoteNumber) }).first()).toBeVisible();
      const nav = S.getByRole('navigation', { name: 'Main' });
      await expect(nav.getByTestId('nav-badge-To send')).toBeVisible();
      await S.locator('[data-notification-bell]').first().click();
      const panel = S.getByTestId('notification-panel');
      await expect(panel.getByText('Quote ready to send').first()).toBeVisible();
      await expect(panel.getByText(s.quoteNumber).first()).toBeVisible();
      await S.keyboard.press('Escape');
    });

    // ================================================================== Sales sends the quote
    await step(sal, 'sees the released quote in To send and sends it to the customer', async () => {
      await go(sal, `/s/to-send?q=${s.quote}`);
      await expect(S.getByText(new RegExp(`^${s.quoteNumber}`)).first()).toBeVisible();
      await expect(S.getByText(rupees(Math.round(PRE_TAX * 100))).first()).toBeVisible();
      await S.getByRole('button', { name: 'Send to customer' }).click();
      await expect(S.getByText(`${s.quoteNumber} marked as sent to ${cust.customer_name}`)).toBeVisible();
    });

    await apiStep(t.sales, 'records the customer ACCEPTED response', async () => {
      await apiAs(t.sales, 'POST', `/jobs/${s.job}/quote-responses`, {
        br04_quote_revision_id: s.revision, response_type: 'ACCEPTED', response_channel: 'EMAIL',
      });
    });

    await apiStep(t.purchase, 'records + verifies the customer authority (email)', async () => {
      const o = await apiAs(t.purchase, 'POST', `/jobs/${s.job}/customer-authority`, {
        authority_type: 'EMAIL_AUTHORISATION', customer_email_sender: 'buyer@example.com', customer_email_received_at: new Date().toISOString(),
      });
      await apiAs(t.purchase, 'POST', `/customer-authority/${o.id}/verify`, {});
    });

    // ================================================================== BR-05 authorise → release
    await step(pur, 'allocates the order, verifies it and authorises the job', async () => {
      await go(pur, `/p/jobs/${s.job}/authorisation`);
      await expect(P.getByText('Customer response · Accepted')).toBeVisible();
      await P.getByLabel('Allocated pre-tax (₹)').fill(String(PRE_TAX));
      await P.getByRole('button', { name: 'Allocate to job' }).click();
      await P.getByRole('button', { name: 'Verify allocation' }).click();
      await P.getByRole('button', { name: 'Authorise job' }).click();
      await expect(P.getByText('AUTHORISED', { exact: true })).toBeVisible();
    });

    await step(sal, 'boundary: Sales cannot authorise the job', async () => {
      await go(sal, `/p/jobs/${s.job}/authorisation`);
      await expect(S).not.toHaveURL(/\/p\//);
      await expect(S.getByRole('button', { name: 'Authorise job' })).toHaveCount(0);
    });

    await step(pur, 'rechecks stock (all short) and releases the job', async () => {
      await P.getByRole('button', { name: 'Recheck stock' }).click();
      await expect(P.getByText(/^Insufficient stock for /)).toBeVisible();
      await P.getByRole('button', { name: 'Release job' }).click();
      await expect(P.getByText('RELEASED', { exact: true })).toBeVisible();
    });

    // ================================================================== BR-06 PO → GRN
    await step(pur, 'raises the supplier PO from the valid offer, releases it and records the acknowledgement', async () => {
      await go(pur, `/p/jobs/${s.job}/purchase-order`);
      const offer = P.getByRole('button', { name: new RegExp(`${sup.legal_name} · COMPLIANT`) });
      await offer.click();
      await expect(offer).toHaveAttribute('aria-pressed', 'true');
      await P.getByRole('button', { name: /^Create draft PO · 1 line/ }).click();
      await P.getByRole('button', { name: 'Release PO' }).click();
      await P.getByLabel('Supplier reference').fill(`SO-RJ-${RUN}`);
      await P.getByLabel('Expected delivery').fill(todayIst());
      await P.getByRole('button', { name: 'Mark as acknowledged' }).click();
      const pos = await apiAs(t.purchase, 'GET', `/jobs/${s.job}/purchase-orders`);
      expect(pos).toHaveLength(1);
      s.po = pos[0].id; s.poNumber = pos[0].po_number;
      await expect(P.getByText('ACKNOWLEDGED', { exact: true }).first()).toBeVisible();
      await expect(P.getByText(rupees(Math.round(10 * SUPPLIER_UNIT * 100))).first()).toBeVisible(); // PO value 10 x 123.45
    });

    await step(sto, 'sees the acknowledged PO on Receive (no supplier price) and creates the GRN for 10', async () => {
      await go(sto, '/st/receive');
      const cell = await rowPaged(ST, s.poNumber);
      await expect(ST.getByText(rupees(Math.round(10 * SUPPLIER_UNIT * 100)))).toHaveCount(0);
      await expect(ST.getByRole('button', { name: 'Release PO' })).toHaveCount(0);
      await cell.locator('xpath=ancestor::*[.//a[normalize-space()="Create GRN"]][1]').getByRole('link', { name: 'Create GRN' }).click();
      await expect(ST).toHaveURL(new RegExp(`/st/receive/${s.po}$`));
      await expect(ST.getByRole('button', { name: 'Mark as acknowledged' })).toHaveCount(0);
      await expect(ST.getByText('10 NOS').first()).toBeVisible();
      await ST.getByRole('button', { name: 'Create GRN' }).click();
      await expect(ST).toHaveURL(/\/st\/grns\/[0-9a-f-]{36}$/);
      s.grn = /\/st\/grns\/([0-9a-f-]{36})/.exec(ST.url())![1];
    });

    await step(sto, 'photographs the GRN line and posts it (10 accepted → main store)', async () => {
      await ST.locator('input[type=file]').first().setInputFiles(photo('grn-line.png'));
      await expect(ST.getByText('1 photo attached')).toBeVisible();
      await expect(ST.getByLabel('Accept', { exact: true })).toHaveValue('10');
      await ST.getByRole('button', { name: 'Post line' }).click();
      await expect(ST.getByText('10 NOS accepted → MAIN STORE', { exact: false })).toBeVisible();
    });

    await step(pur, 'sees the PO RECEIVED in the Orders register; the GRN is read-only for Purchase', async () => {
      await go(pur, '/p/orders');
      await P.getByPlaceholder('Search PO, supplier, job').fill(s.poNumber);
      await expect(P.getByText(s.poNumber, { exact: true })).toBeVisible();
      await expect(P.getByText('RECEIVED', { exact: true }).first()).toBeVisible();
      await go(pur, `/p/jobs/${s.job}/purchase-order`);
      await expect(P.getByRole('button', { name: 'Post line' })).toHaveCount(0);
      await expect(P.getByRole('button', { name: 'Create GRN' })).toHaveCount(0);
    });

    // ================================================================== [BR-05 post-GRN: re-authorise → recheck → release → reserve → issue]
    await apiStep(t.purchase, 're-authorise → recheck → release → reserve 8 → issue to the engineer', async () => {
      const alloc = (await apiAs(t.purchase, 'GET', `/jobs/${s.job}/order-allocations`))[0];
      await apiAs(t.purchase, 'POST', `/jobs/${s.job}/authorisations`, { order_job_allocation_id: alloc.id });
      const rc = (await apiAs(t.purchase, 'POST', `/jobs/${s.job}/stock-rechecks`, { material_request_id: s.mr })).lines[0];
      expect(Number(rc.available_store_quantity)).toBeGreaterThanOrEqual(MAT_QTY);
      await apiAs(t.purchase, 'POST', `/jobs/${s.job}/release`, { release_notes: 'post-GRN' });
      const r = await apiAs(t.purchase, 'POST', `/jobs/${s.job}/reservations`, { stock_recheck_line_id: rc.id, reserved_quantity: MAT_QTY });
      const iss = await apiAs(t.purchase, 'POST', `/jobs/${s.job}/material-issues`, { br05_material_reservation_id: r.id });
      expect(iss.issue_status).toBe('ISSUED');
    });

    // ================================================================== BR-07 repair → test → handoff
    await step(eng, 'sees the issued parts and acknowledges them', async () => {
      await go(eng, `/jobs/${s.job}/repair/material`);
      await expect(E.getByText('8 NOS').first()).toBeVisible();
      await E.getByRole('button', { name: 'I have these parts' }).click();
      await expect(E.getByRole('button', { name: 'Go to repair timer' })).toBeVisible();
    });

    await step(eng, 'runs a repair session and submits the repair report', async () => {
      await E.getByRole('button', { name: 'Go to repair timer' }).click();
      await E.getByRole('button', { name: 'Start', exact: true }).click();
      await E.getByRole('button', { name: 'Stop', exact: true }).click();
      await expect(E.getByText('Session recorded · read-only')).toBeVisible();
      await E.getByRole('button', { name: 'Open repair report' }).click();
      await E.getByLabel('Work performed').fill('Replaced 8 DC bus capacitors, cleaned heatsink');
      await E.getByRole('button', { name: 'Submit repair report' }).click();
      await expect(E.getByRole('button', { name: 'Go to testing' })).toBeVisible();
      dropBenign(eng, NO_REPAIR_REPORT_YET);
    });

    await step(eng, 'runs test cycle 1 and records PASS', async () => {
      await E.getByRole('button', { name: 'Go to testing' }).click();
      await E.getByLabel('Cycle 1 procedure').fill('Full-load run 30 min @ 100 %');
      await E.getByRole('button', { name: 'Start cycle 1' }).click();
      await E.getByLabel('Observations').fill('No trips, ripple within limits');
      await E.getByRole('button', { name: 'PASS', exact: true }).click();
      await expect(E.getByRole('button', { name: 'Go to handoff' })).toBeVisible();
      await expect(E.getByRole('button', { name: 'Release for dispatch' })).toHaveCount(0); // boundary: Purchase's action
    });

    await step(eng, 'hands the unit off to Purchase', async () => {
      await E.getByRole('button', { name: 'Go to handoff' }).click();
      await E.getByLabel('Handoff note (optional)').fill('Tested OK, ready for dispatch');
      await E.getByRole('button', { name: 'Hand off to Purchase' }).click();
      await expect(E.getByText('Handed off to Purchase')).toBeVisible();
    });

    await step(pur, 'sees the handoff on Repair & test and releases the job for dispatch', async () => {
      await go(pur, `/p/jobs/${s.job}/repair-test`);
      await expect(P.getByRole('button', { name: 'PASS', exact: true })).toHaveCount(0); // boundary: only the engineer tests
      await P.getByLabel('Release note').fill('Release to customer');
      await P.getByRole('button', { name: 'Release for dispatch' }).click();
      await expect(P.getByText(/^Released \d/)).toBeVisible();
    });

    // ================================================================== BR-08 dispatch → POD → invoice → payment → CLOSED (UI, 9 Dec 2026)
    await step(pur, 'goes from Repair & test to Dispatch and creates a batch for the released job', async () => {
      await P.getByRole('link', { name: 'Go to dispatch' }).click();
      await expect(P).toHaveURL(/\/p\/dispatch$/);
      const row = P.getByRole('row').filter({ hasText: s.jobNumber });
      await expect(row).toHaveCount(1);
      await row.getByRole('checkbox', { name: `Select ${s.jobNumber}` }).check();
      await P.getByRole('button', { name: /^Create batch · 1 job$/ }).click();
      const d = drawer(P, 'Create dispatch batch');
      await d.getByLabel(/^Carrier/).first().fill('Flow Carrier');
      const dest = d.getByLabel(/^Destination address/);
      if (!(await dest.inputValue())) await dest.fill('Flow customer site');
      await d.getByRole('button', { name: 'Create batch' }).click();
      await expect(P).toHaveURL(/\/p\/dispatch\/[0-9a-f-]{36}$/);
      s.batch = P.url().split('/').pop()!;
    });

    await step(pur, 'dispatches the batch: the Job Work delivery challan is issued', async () => {
      await P.getByRole('button', { name: 'Dispatch', exact: true }).click();
      const d = drawer(P, 'Dispatch batch');
      await d.getByLabel(/^Carrier reference/).fill(`AWB-RJ-${RUN}`);
      await d.getByRole('button', { name: 'Dispatch and issue challan' }).click();
      await expect(P.getByRole('heading', { level: 1 })).toHaveText(/\/NA\/\d{4}-\d{2}$/);
      s.challan = (await P.getByRole('heading', { level: 1 }).textContent())!.trim();
      await P.getByRole('link', { name: 'Print challan' }).click();
      await expect(P.getByRole('heading', { name: 'DELIVERY CHALLAN' })).toBeVisible();
      await expect(P.getByText(s.jobNumber).first()).toBeVisible();
      await P.goBack();
    });

    await step(pur, 'records proof of delivery', async () => {
      await P.getByRole('button', { name: 'Record delivery' }).click();
      const d = drawer(P, 'Record proof of delivery');
      await d.getByLabel(/^Received by/).fill('Customer stores');
      await d.getByRole('button', { name: 'Record delivery' }).click();
      await expect(P.getByText('Customer stores')).toBeVisible();
    });

    await step(fin, 'sees the batch in Repair invoices, previews and issues the tax invoice', async () => {
      await go(fin, '/f/repair-invoices');
      const row = F.getByRole('row').filter({ hasText: s.challan });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('Tax invoice');
      await row.click();
      await expect(totalValue(F, 'Taxable value')).toHaveText(rupees(SUB_PAISE));
      await expect(totalValue(F, /^CGST/)).toHaveText(rupees(CGST_PAISE));
      await expect(totalValue(F, 'Invoice total')).toHaveText(rupees(TOTAL_PAISE));
      await F.getByRole('button', { name: 'Issue invoice' }).click();
      await expect(F).toHaveURL(/\/f\/repair-invoices\/[0-9a-f-]{36}$/);
      s.invoice = F.url().split('/').pop()!;
      await expect(F.getByRole('heading', { level: 1 })).toHaveText(/^[A-Z]+\/\d+\/\d{2}-\d{2}$/); // INV number, not the loading title
      s.invoiceNumber = (await F.getByRole('heading', { level: 1 }).textContent())!.trim();
      await expect(F.getByText('Drive repair and load test').first()).toBeVisible();
      await expect(totalValue(F, 'Invoice total')).toHaveText(rupees(TOTAL_PAISE));
    });

    await step(fin, 'prints the invoice (3 copies)', async () => {
      await F.getByRole('link', { name: 'Print' }).click();
      await expect(F.getByRole('heading', { name: 'TAX INVOICE', exact: true })).toHaveCount(3);
      await F.goBack();
    });

    await step(fin, 'records the full payment against the invoice: invoice PAID, job CLOSED', async () => {
      await F.getByRole('button', { name: 'Record payment' }).click();
      const d = drawer(F, 'Record receipt');
      await expect(d.getByLabel(/^Amount received/)).toHaveValue(/^\d+\.\d{2}$/);
      await d.getByRole('combobox', { name: /^Payment mode/ }).click();
      await F.getByRole('listbox').getByRole('option', { name: 'NEFT', exact: true }).click();
      await d.getByLabel(/^Bank \/ UTR/).fill(`UTR-RJ-${RUN}`);
      await d.getByRole('button', { name: 'Record receipt' }).click();
      await expect.poll(async () => (await sql<{ st: string }>(`SELECT invoice_status AS st FROM br08_invoices WHERE id=$1`, [s.invoice]))[0].st).toBe('PAID');
      await expect(F.getByRole('button', { name: 'Record payment' })).toHaveCount(0); // no balance left
      await expect.poll(async () => (await sql<{ status: string }>(`SELECT status FROM service_jobs WHERE id=$1`, [s.job]))[0].status).toBe('CLOSED');
    });

    await step(eng, 'boundary: the engineer cannot open the invoice', async () => {
      await go(eng, `/f/repair-invoices/${s.invoice}`);
      await expect(E).not.toHaveURL(/\/f\//);
      await expect(E.getByText('Invoice total')).toHaveCount(0);
      await expect(E.getByText(rupees(TOTAL_PAISE))).toHaveCount(0);
    });

    await step(sal, 'boundary: Sales cannot open the Finance invoice screen', async () => {
      await go(sal, `/f/repair-invoices/${s.invoice}`);
      await expect(S).not.toHaveURL(/\/f\//);
      await expect(S.getByText('Invoice total')).toHaveCount(0);
    });

    // Sanity: the ledger / job state the story ends in (read-back only).
    const final = (await sql<{ status: string }>(`SELECT status FROM service_jobs WHERE id=$1`, [s.job]))[0];
    test.info().annotations.push({ type: 'result', description: `job ${s.jobNumber} (${final.status}) · PO ${s.poNumber} · invoice ${s.invoiceNumber} ${rupees(TOTAL_PAISE)}` });

    await closePanels(pur, eng, sal, sto, fin);
  });
