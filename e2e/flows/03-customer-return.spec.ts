// 3 · BR-12 customer return (RMA), one test across five role panels.
//
// Precondition (api fast-forward, labelled): a BR-11 sale of 2 units x ₹1,250.00 (+ 9 % CGST + 9 % SGST) to this run's customer,
// dispatched, POD-delivered and invoiced (PRODUCT_SALES, ₹2,950.00), of which the customer has paid ₹1,000.00.
// Then through the UI:
//   SALES registers the return (1 unit) -> PURCHASE authorises (RMA number) -> PURCHASE records the receipt, adds the condition
//   photo, verifies (ledger -> QUARANTINE) -> STORES sees the unit in Quarantine on its inventory view -> ENGINEER (mobile)
//   inspects -> PURCHASE disposes REFUND -> FINANCE issues the SALES_RETURN credit note (₹1,475.00) -> FINANCE posts the refund,
//   capped at min(credit note remaining ₹1,475.00, paid ₹1,000.00 − refunded ₹0.00) = ₹1,000.00; afterwards ₹0.00 refundable
//   and "Post refund" is disabled.
//
// Maker-checker (migration 031, br12_decide_case): "the employee who registered the return cannot decide it". Registration is
// SALES-only (@Roles(Role.SALES) on POST /return-cases) and the client's RMA authority is PURCHASE, so the registrant is never in
// the deciding role: the registering Sales user has NO decide action (hidden, "Awaiting the Purchase authoriser") and the server
// refuses its decision with 403 "configured role PURCHASE". The 031 registrant clause itself only bites when the configured
// role equals the registrant's role (not the client config; not changed here).
import { expect, test } from '@playwright/test';
import {
  RUN, apiAs, apiStep, closeDb, closePanels, createCustomer, createTeam, drawer, go, idemKey, openPanel, rupees, sql, step, todayIst,
} from './fx';
import { ensureSaleConfig, payInvoice, png, productSale, softInsideDrawer, type Sale } from './lib/returns';

test.afterAll(closeDb);

const PRICE = 125_000; // ₹1,250.00 per unit
const CN_TOTAL = 147_500; // 1 x 1,250.00 + 9 % + 9 % = ₹1,475.00
const PAID = 100_000; // ₹1,000.00 received on the invoice

test('3 · Customer return (BR-12): register → approve → quarantine → inspect → credit note → refund', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,STORES_QUALITY,ENGINEER,FINANCE' },
}, async ({ browser }, info) => {
  const t = await createTeam('RMA');
  const cust = await createCustomer('RMA');

  // ------------------------------------------------------------------ precondition (api)
  const inserted = await apiStep(t.admin, 'config the sale needs: insert only if unset (BR-11 invoice trigger / advance policy, entity profile)',
    () => ensureSaleConfig(t));
  for (const d of inserted) info.annotations.push({ type: 'config-inserted', description: d });
  const sale: Sale = await apiStep(t.purchase, 'BR-11 sale 2 x ₹1,250.00 → dispatch → POD → PRODUCT_SALES invoice', () => productSale(t, cust.id, 2, PRICE));
  expect(sale.invoiceTotalPaise).toBe(295_000);
  await apiStep(t.finance, `customer pays ${rupees(PAID)} of ${rupees(sale.invoiceTotalPaise)} on the invoice (partly paid)`, async () => {
    await payInvoice(t, cust.id, sale.invoiceId, PAID, 'A');
    const inv = (await sql<{ p: string }>(`SELECT amount_paid_paise::text AS p FROM br08_invoices WHERE id=$1`, [sale.invoiceId]))[0];
    expect(inv.p).toBe(String(PAID));
  });

  const sales = await openPanel(browser, info, t.sales);
  const purchase = await openPanel(browser, info, t.purchase);
  const stores = await openPanel(browser, info, t.stores);
  const engineer = await openPanel(browser, info, t.engineer);
  const finance = await openPanel(browser, info, t.finance);
  let caseId = '';
  let rma = '';
  const caseRow = (p: typeof sales) => p.page.getByRole('row').filter({ hasText: cust.customer_name });

  // ------------------------------------------------------------------ 1. SALES registers
  await step(sales, 'registers the customer return (1 unit) against the delivered sales order', async () => {
    const { page } = sales;
    await go(sales, '/s/returns');
    await page.getByRole('button', { name: 'Register return' }).first().click();
    const d = drawer(page, 'Register customer return');
    await d.getByPlaceholder('Search SO number, customer').fill(sale.soNumber);
    await d.getByText(sale.soNumber, { exact: true }).click();
    await expect(d.getByText('2 NOS delivered')).toBeVisible();
    await d.getByLabel('Return qty').fill('1');
    // CompactInput's own `w-full` beats the caller's `w-[110px]` (cx() does no class merging), so the qty box takes the whole row
    // and squeezes Reason / Serial to nothing. Recorded as a soft failure; a keyboard user can still Tab into Reason.
    const reason = d.getByLabel('Reason', { exact: true });
    const where = 'src/pages/returns/RegisterReturnDrawer.tsx:140 (className w-[110px]) vs src/pages/supply/order/ui.tsx:184 (CompactInput root w-full)';
    if (await softInsideDrawer(d, reason, 'Register return: line "Reason" (required) input', where)) {
      await reason.fill('Bulged can on arrival');
    } else {
      await d.getByLabel('Return qty').press('Tab');
      await expect(reason).toBeFocused();
      await page.keyboard.type('Bulged can on arrival');
    }
    await expect(reason).toHaveValue('Bulged can on arrival');
    await d.getByRole('radio', { name: 'Defective' }).click();
    await d.getByRole('radio', { name: 'Email' }).click();
    await d.getByLabel('Complaint summary').fill(`Flow ${RUN}: one capacitor bulged`);
    await d.getByRole('button', { name: 'Register return' }).click();
    await expect(page).toHaveURL(/\/s\/returns\/[0-9a-f-]{36}$/);
    caseId = page.url().split('/').pop()!;
    await expect(page.locator('h1').first()).toHaveText('Return request');
    await expect(page.getByText(`${cust.customer_name}  |  ${sale.soNumber}`, { exact: false })).toBeVisible();
  });

  await step(sales, 'maker-checker: the registrant has no Authorise action ("Awaiting the Purchase authoriser")', async () => {
    const { page } = sales;
    await expect(page.getByText('Awaiting the Purchase authoriser.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Authorise / reject / hold' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Record receipt|Post refund|Issue credit note/ })).toHaveCount(0);
  });
  await apiStep(t.sales, 'maker-checker: the registering Sales user\'s decision is refused by the server (403, configured role PURCHASE)', async () => {
    const r = await apiAs(t.sales, 'POST', `/return-cases/${caseId}/decision`, { decision: 'APPROVED', reason: 'self-approve' }, { expectStatus: 403 });
    expect(JSON.stringify(r)).toMatch(/configured role PURCHASE/);
    const c = (await sql<{ s: string; reg: string }>(`SELECT status AS s, registered_by_id AS reg FROM br12_return_cases WHERE id=$1`, [caseId]))[0];
    expect(c).toEqual({ s: 'REGISTERED', reg: t.sales.id });
  });

  // ------------------------------------------------------------------ 2. PURCHASE authorises
  await step(purchase, 'sees the new request in Customer returns (RMA) and authorises it', async () => {
    const { page } = purchase;
    await go(purchase, '/p/returns');
    await page.getByPlaceholder('RMA, sales order, customer').fill(cust.customer_name);
    const row = caseRow(purchase);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Not yet authorised');
    await expect(row).toContainText('Awaiting the RMA authoriser');
    await expect(row).toContainText(t.sales.name);
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/p/returns/${caseId}$`));
    await expect(page.getByText(`${t.sales.name}`, { exact: true })).toBeVisible(); // "Registered by" = the Sales user, not me
    await page.getByRole('button', { name: 'Authorise / reject / hold' }).click();
    const d = drawer(page, 'Decide return request');
    await d.getByRole('radio', { name: 'Authorise' }).click();
    await d.getByLabel('Reason').fill('Within the return window; defect reported on arrival');
    await d.getByRole('button', { name: 'Authorise · assign RMA' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.locator('h1').first()).toHaveText(/^RMA-BLR-\d{6}$/);
    rma = (await page.locator('h1').first().textContent())!.trim();
    await expect(page.getByText(`Approved by ${t.purchase.name} (you) (Purchase)`)).toBeVisible();
    await expect(page.getByText('15 days · ELIGIBLE')).toBeVisible();
  });

  await step(sales, 'sees the RMA number on its return (handoff back)', async () => {
    const { page } = sales;
    await go(sales, '/s/returns');
    await page.getByPlaceholder('RMA, sales order, customer').fill(rma);
    await expect(caseRow(sales)).toHaveCount(1);
    await expect(caseRow(sales)).toContainText(rma);
    await expect(caseRow(sales)).toContainText('AUTHORISED'); // status badge (uppercase label)
  });

  // ------------------------------------------------------------------ 3. PURCHASE receipt + photo + verify -> QUARANTINE
  await step(purchase, 'records the return receipt (1 unit, damaged)', async () => {
    const { page } = purchase;
    await page.getByRole('button', { name: 'Record receipt' }).click();
    const d = drawer(page, 'Record return receipt');
    await d.getByLabel('Received', { exact: true }).fill('1');
    await d.getByRole('radio', { name: 'Damaged' }).click();
    await softInsideDrawer(d, d.getByLabel('Discrepancy'), 'Record return receipt: line "Discrepancy" input',
      'src/pages/returns/ReturnDrawers.tsx:97 (className w-[110px]) vs src/pages/supply/order/ui.tsx:184 (CompactInput root w-full)');
    await d.getByRole('button', { name: 'Record receipt' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(/^RREC-BLR-\d{6}$/)).toBeVisible();
    // photo gate: no verify without a condition photo
    await expect(page.getByText('Add a condition photo to 1 line before verifying')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Verify · post to quarantine' })).toHaveCount(0);
  });

  await step(purchase, 'adds the receipt condition photo and verifies → goods posted to QUARANTINE', async () => {
    const { page } = purchase;
    await page.locator('input[type=file]').setInputFiles(png());
    await expect(page.getByText('1 photo', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Verify · post to quarantine' }).click();
    await expect(page.getByText('In quarantine · awaiting engineer inspection (Engineer role).')).toBeVisible();
    await expect(page.getByText(`verified by ${t.purchase.name}`, { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: /Decide disposition/ })).toHaveCount(0); // not before inspection
  });

  // ------------------------------------------------------------------ 4. STORES sees it in quarantine
  await step(stores, 'sees the returned unit in the Quarantine location of its inventory view', async () => {
    const { page } = stores;
    await go(stores, `/st/inventory?item=${sale.item.id}`);
    const byRole = page.locator('section').filter({ hasText: 'By location role' });
    await expect(byRole.locator('> div').filter({ hasText: /^QUARANTINE/ })).toContainText('1 NOS');
    await expect(byRole.locator('> div').filter({ hasText: /^MAIN STORE/ })).toContainText('5 NOS'); // 7 received − 2 sold; return never re-adds
  });
  await step(stores, 'Quarantine page: Stores has no release action; the ledger-only quarantine is flagged (GAP-SQ-3)', async () => {
    const { page } = stores;
    await go(stores, '/st/quarantine');
    await expect(page.getByText("Stores can't release quarantine stock")).toBeVisible();
    await expect(page.getByRole('button', { name: /release|dispose|return/i })).toHaveCount(0);
    const gap = page.getByText(/The quarantine ledger and the GRN lines disagree/);
    await expect(gap).toBeVisible();
    info.annotations.push({ type: 'gap', description: 'Stores /st/quarantine lists GRN holds only: a BR-12 customer-return unit in QUARANTINE has no row of its own (only the GAP-SQ-3 ledger-mismatch note, src/pages/stores/quarantine/QuarantinePage.tsx:84). Asserted on /st/inventory instead.' });
  });

  // ------------------------------------------------------------------ 5. ENGINEER inspects (mobile)
  await step(engineer, 'sees the quarantined line in Returns (mobile) and records the inspection', async () => {
    const { page } = engineer;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/jobs/returns');
    const card = page.getByRole('link').filter({ hasText: rma });
    await expect(card).toHaveCount(1);
    await expect(card).toContainText(`Inspect · 1 NOS · ${cust.customer_name}`);
    await expect(card).toContainText('1 photo');
    await card.click();
    await expect(page).toHaveURL(new RegExp(`/jobs/returns/inspect/${caseId}/`));
    await page.getByRole('radio', { name: /^Unfit/ }).click();
    await page.getByLabel('Observed fault').fill('Electrolyte leaking; not fit for resale');
    await page.getByRole('button', { name: 'Record inspection' }).click();
    await expect(page).toHaveURL(/\/jobs\/returns$/);
    await expect(page.getByRole('link').filter({ hasText: rma })).toHaveCount(0);
  });
  await step(engineer, 'boundary: Engineer cannot open the Finance refund screen', async () => {
    const { page } = engineer;
    await page.goto(`/f/returns/${caseId}`);
    await expect(page).not.toHaveURL(/\/f\/returns/);
    await expect(page.getByRole('button', { name: 'Post refund' })).toHaveCount(0);
  });

  // ------------------------------------------------------------------ 6. PURCHASE disposition REFUND
  await step(purchase, 'sees the inspection result and disposes the unit as REFUND', async () => {
    const { page } = purchase;
    await page.reload();
    await expect(page.getByText(`Inspection: Unfit · Electrolyte leaking; not fit for resale · ${t.engineer.name}`, { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Decide disposition · 1 left' }).click();
    const d = drawer(page, 'Decide disposition');
    await d.getByRole('radio', { name: 'Refund' }).click();
    await d.getByLabel('Quantity').fill('1');
    await d.getByLabel('Reason').fill('Unfit unit — refund the customer');
    await d.getByRole('button', { name: 'Record disposition' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText('HANDOFF PENDING')).toBeVisible();
    await expect(page.getByText('· 1 · awaiting Finance')).toBeVisible();
    await expect(page.getByText(sale.invoiceNumber, { exact: true })).toBeVisible();
    // boundary: the credit note and the refund are Finance's
    await expect(page.getByRole('button', { name: 'Issue credit note' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Post refund' })).toHaveCount(0);
  });

  // ------------------------------------------------------------------ 7. FINANCE credit note
  await step(finance, 'sees the return in Returns & credits and issues the SALES_RETURN credit note', async () => {
    const { page } = finance;
    await go(finance, '/f/returns');
    await page.getByPlaceholder('RMA, sales order, customer').fill(rma);
    await expect(caseRow(finance)).toHaveCount(1);
    await caseRow(finance).click();
    await expect(page).toHaveURL(new RegExp(`/f/returns/${caseId}$`));
    await expect(page.getByRole('button', { name: 'Authorise / reject / hold' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Record receipt|Decide disposition|Close return case/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Issue credit note' }).click();
    const d = drawer(page, 'Issue sales-return credit note');
    await d.getByLabel('Note (optional)').fill(`Refund ${rma}`);
    await d.getByRole('button', { name: 'Issue credit note' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(/^CN\/[A-Z]+\/\d+\/\d{2}-\d{2}$/)).toBeVisible();
    await expect(page.getByText(rupees(CN_TOTAL), { exact: true })).toBeVisible(); // ₹1,475.00
    await expect(page.getByText(`· refunded ${rupees(0)}`)).toBeVisible();
  });

  // ------------------------------------------------------------------ 8. FINANCE refund: the cap
  await step(finance, `refund drawer: refundable = min(${rupees(CN_TOTAL)} credit note, ${rupees(PAID)} paid − ${rupees(0)} refunded) = ${rupees(PAID)}; input clamps`, async () => {
    const { page } = finance;
    await page.getByRole('button', { name: 'Post refund' }).click();
    const d = drawer(page, 'Post customer refund');
    await expect(d.getByText(`${rupees(PAID)} refundable now`)).toBeVisible();
    const fact = (label: string) => d.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last();
    await expect(fact('Credit note remaining')).toContainText(rupees(CN_TOTAL));
    await expect(fact('Received on the invoice, less refunds already posted')).toContainText(`${rupees(PAID)} − ${rupees(0)} = ${rupees(PAID)}`);
    await expect(fact('Refundable now (the lower of the two)')).toContainText(rupees(PAID));
    const amount = d.getByLabel('Amount (₹)');
    await expect(amount).toHaveValue('1000.00'); // prefilled with the maximum
    // above what was paid (but within the credit note): the input clamps to the cap
    await amount.fill('1475.00');
    await expect(amount).toHaveValue('1000.00');
    await amount.fill('1000.01');
    await expect(amount).toHaveValue('1000.00');
    await expect(d.getByText(`Up to ${rupees(PAID)}`)).toBeVisible();
  });
  await apiStep(t.finance, `server cap: a refund of ${rupees(PAID + 1)} (> paid) is refused`, async () => {
    const cn = (await sql<{ id: string }>(
      `SELECT cn.id FROM br08_credit_notes cn WHERE cn.invoice_id=$1 AND cn.reason_code='SALES_RETURN'`, [sale.invoiceId]))[0];
    const r = await apiAs(t.finance, 'POST', `/credit-notes/${cn.id}/refunds`, {
      customer_id: cust.id, amount_paise: PAID + 1, payment_mode: 'NEFT', payment_reference: `UTR-X-${RUN}`, refunded_on: todayIst(),
    }, { idem: idemKey(), expectStatus: 400 });
    expect(JSON.stringify(r)).toMatch(/refund exceeds the amount received from the customer \(paid ₹1,000\.00 on invoice/);
  });
  await step(finance, `posts the refund of ${rupees(PAID)}`, async () => {
    const { page } = finance;
    const d = drawer(page, 'Post customer refund');
    await d.getByLabel('Payment mode').fill('NEFT');
    await d.getByLabel('Bank / UTR reference').fill(`UTR-RMA-${RUN}`);
    await d.getByRole('button', { name: 'Post refund' }).click();
    await expect(d).toHaveCount(0);
    await expect(page.getByText(`· refunded ${rupees(PAID)}`)).toBeVisible();
    const rows = await sql<{ a: string }>(
      `SELECT r.amount_paise::text AS a FROM br08_customer_refunds r JOIN br08_credit_notes cn ON cn.id=r.credit_note_id WHERE cn.invoice_id=$1`,
      [sale.invoiceId]);
    expect(rows.map((x) => x.a), 'exactly one refund row, for the paid amount').toEqual([String(PAID)]);
  });
  await step(finance, `everything paid is refunded: refundable ${rupees(0)} though ${rupees(CN_TOTAL - PAID)} credit is left — "Post refund" disabled`, async () => {
    const { page } = finance;
    await page.getByRole('button', { name: 'Post refund' }).click();
    const d = drawer(page, 'Post customer refund');
    await expect(d.getByText(`${rupees(0)} refundable now`)).toBeVisible();
    const fact = (label: string) => d.locator('div').filter({ has: page.getByText(label, { exact: true }) }).last();
    await expect(fact('Credit note remaining')).toContainText(rupees(CN_TOTAL - PAID)); // ₹475.00
    await expect(fact('Received on the invoice, less refunds already posted')).toContainText(`${rupees(PAID)} − ${rupees(PAID)} = ${rupees(0)}`);
    await expect(fact('Refundable now (the lower of the two)')).toContainText(rupees(0));
    await expect(d.getByText('Nothing can be refunded now')).toBeVisible();
    await expect(d.getByLabel('Amount (₹)')).toBeDisabled();
    await expect(d.getByRole('button', { name: 'Post refund' })).toBeDisabled();
    await d.getByRole('button', { name: 'Cancel' }).click();
    await expect(d).toHaveCount(0);
  });

  // ------------------------------------------------------------------ 9. the other roles see the outcome, never the money action
  await step(purchase, 'sees the credit note and the refund; still no Finance action', async () => {
    const { page } = purchase;
    await page.reload();
    await expect(page.getByText(`· refunded ${rupees(PAID)}`)).toBeVisible();
    await expect(page.getByText('HANDOFF PENDING')).toBeVisible(); // ₹475.00 of the credit note still unrefunded
    await expect(page.getByRole('button', { name: 'Post refund' })).toHaveCount(0);
  });
  await step(sales, 'sees the refund on the case; no money action for Sales', async () => {
    const { page } = sales;
    await go(sales, `/s/returns/${caseId}`);
    await expect(page.getByText(`· refunded ${rupees(PAID)}`)).toBeVisible();
    await expect(page.getByRole('button', { name: /Post refund|Issue credit note|Decide disposition/ })).toHaveCount(0);
  });

  await closePanels(sales, purchase, stores, engineer, finance);
});
