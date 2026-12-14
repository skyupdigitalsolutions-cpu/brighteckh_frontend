// 12 · Master-data onboarding (brightech-jms migration 036). A brand-new client and part can now be onboarded in the UI:
//   - Sales, inside "New enquiry", adds a customer with "+ New customer" without losing the enquiry; the new customer is
//     PENDING APPROVAL, so the (approved-only) picker does not offer it yet;
//   - adding the same name again shows the duplicate review and needs "This is a different customer" ticked;
//   - the configured approver (Management here) approves it on Masters › Customers; then Sales can pick it;
//   - Purchase adds a supplier: it is ACTIVE at once (no approval step, migration 037) and the approver sees no decision box;
//   - Purchase adds an item (code issued from the class) and approves it; Finance enters its HSN code on Masters › HSN codes.
// The customer approver role is CLIENT-UNCONFIRMED (unset on staging). This flow sets it to MANAGEMENT for the run and
// restores the previous value afterwards (same pattern as the jest suites).
import { expect, test } from '@playwright/test';
import { apiAs, closeDb, closePanels, companyId, createUser, drawer, go, openPanel, RUN, sql, step } from './fx';
import { chooseOption, pickOption } from './lib/sales';

test.afterAll(closeDb);

test('12 · Master data: inline new customer, duplicate review, approval, supplier (no approval), item + HSN',
  { annotation: { type: 'roles', description: 'SALES,MANAGEMENT,PURCHASE,FINANCE' } },
  async ({ browser }, info) => {
    const company = await companyId();
    const [saved] = await sql<{ c: string | null }>(
      `SELECT customer_approval_authority_role AS c FROM company_policy_config WHERE company_id=$1`, [company]);
    expect(saved, 'company_policy_config row').toBeTruthy();
    await sql(`UPDATE company_policy_config SET customer_approval_authority_role='MANAGEMENT' WHERE company_id=$1`, [company]);

    const sales = await openPanel(browser, info, await createUser('SALES', 'MD-SAL'));
    const mgmt = await openPanel(browser, info, await createUser('MANAGEMENT', 'MD-MGT'));
    const pur = await openPanel(browser, info, await createUser('PURCHASE', 'MD-PUR'));
    const fin = await openPanel(browser, info, await createUser('FINANCE', 'MD-FIN'));
    const S = sales.page; const M = mgmt.page; const P = pur.page; const F = fin.page;
    const custName = `Flow Onboard Industries ${RUN}`;
    const supName = `Flow Spares Traders ${RUN}`;
    const itemName = `Flow onboarding relay ${RUN}`;
    let custCode = '';
    // 040: a phone number belongs to one customer per company, so the run uses its own number
    const custMobile = `9${String(Date.now()).slice(-9)}`;

    try {
      await step(sales, 'New enquiry › + New customer: saved as pending, enquiry kept, picker does not offer it yet', async () => {
        await go(sales, '/s/enquiries');
        await S.getByRole('button', { name: 'New enquiry' }).click();
        const enq = drawer(S, 'New enquiry');
        await enq.getByLabel('Enquiry details', { exact: true }).fill(`Panel spares for a new client · ${RUN}`);
        await enq.getByRole('button', { name: 'New customer' }).click();
        const d = drawer(S, 'New customer');
        await expect(d.getByRole('button', { name: 'Save customer' })).toBeDisabled();
        await d.getByLabel('Customer name', { exact: true }).fill(custName);
        await d.getByLabel('Mobile', { exact: true }).fill(custMobile);
        await d.getByLabel('Email', { exact: true }).fill(`onboard-${RUN.toLowerCase()}@example.com`);
        await d.getByLabel('Billing address', { exact: true }).fill('12 Industrial Layout, Peenya, Bengaluru');
        await chooseOption(d, S, 'State', /^29 · /);
        await expect(d.getByTestId('duplicate-status')).toHaveText(/No existing customer matches/);
        await d.getByLabel('Duplicate review note', { exact: true }).fill('Searched name, phone and email: no existing customer');
        const res = S.waitForResponse((r) => r.url().endsWith('/api/customers') && r.request().method() === 'POST');
        await d.getByRole('button', { name: 'Save customer' }).click();
        const body = await (await res).json();
        expect(body.status).toBe('PENDING_APPROVAL');
        custCode = body.customer_code;
        expect(custCode).toMatch(/^CUST-[A-Z0-9]+-\d{6}$/);
        await expect(d).toHaveCount(0);
        await expect(enq.getByText(`${custCode} ${custName} was added`)).toBeVisible();
        await expect(enq.getByText(/waiting for approval by Management/)).toBeVisible();
        await expect(enq.getByLabel('Enquiry details', { exact: true })).toHaveValue(`Panel spares for a new client · ${RUN}`);
        const box = enq.getByRole('combobox', { name: 'Customer', exact: true });
        await box.click();
        await box.fill(custName);
        await expect(S.getByRole('option').filter({ hasText: custName })).toHaveCount(0);
        await enq.getByRole('button', { name: 'Cancel' }).click();
      });

      await step(sales, 'Customers › New customer with the same name: duplicate review asks for confirmation', async () => {
        await go(sales, '/s/customers');
        await S.getByRole('button', { name: 'New customer' }).click();
        const d = drawer(S, 'New customer');
        await d.getByLabel('Customer name', { exact: true }).fill(custName);
        const review = d.getByTestId('duplicate-review');
        await expect(review).toContainText(custCode);
        await expect(review).toContainText('Same name');
        await d.getByLabel('Duplicate review note', { exact: true }).fill('checked');
        await expect(d.getByRole('button', { name: 'Save customer' })).toBeDisabled();
        await expect(d.getByTestId('missing-fields')).toContainText('Confirm it is a different customer');
        await expect(d.getByTestId('missing-fields')).toContainText('Mobile');
        await d.getByRole('button', { name: 'Cancel' }).click();
      });

      await step(mgmt, 'Masters › Customers: approves the pending customer', async () => {
        await go(mgmt, '/mg/masters/customers');
        await expect(M.getByText(/approved by Management — that is you/)).toBeVisible();
        await M.getByRole('searchbox').fill(custCode);
        await M.getByText(custName).first().click();
        const d = drawer(M, custName);
        await d.getByRole('button', { name: 'Approve', exact: true }).click();
        await d.getByRole('button', { name: 'Approve customer' }).click();
        await expect(d.getByText('Approved', { exact: true }).first()).toBeVisible();
      });

      await step(sales, '040 · New customer with the same phone: blocked; "Use this customer" opens the existing record', async () => {
        await go(sales, '/s/customers');
        await S.getByRole('button', { name: 'New customer' }).click();
        const d = drawer(S, 'New customer');
        await d.getByLabel('Customer name', { exact: true }).fill(`Different Name Works ${RUN}`);
        await d.getByLabel('WhatsApp', { exact: true }).fill(`+91 ${custMobile}`);
        const review = d.getByTestId('duplicate-review');
        await expect(review).toContainText(/This phone number already belongs to CUST-/);
        await expect(d.getByRole('button', { name: 'Save customer' })).toBeDisabled();
        await review.getByTestId('use-existing').first().click();
        await expect(drawer(S, 'New customer')).toHaveCount(0);
        await expect(drawer(S, custName)).toBeVisible();
      });

      await step(sales, 'New enquiry: the approved customer can now be picked', async () => {
        await go(sales, '/s/enquiries');
        await S.getByRole('button', { name: 'New enquiry' }).click();
        const enq = drawer(S, 'New enquiry');
        await pickOption(enq, S, 'Customer', custName, custName);
        await enq.getByRole('button', { name: 'Cancel' }).click();
      });

      await step(pur, 'Stock › Suppliers: adds a supplier, active at once', async () => {
        await go(pur, '/p/stock/suppliers');
        await P.getByRole('button', { name: 'New supplier' }).click();
        const d = drawer(P, 'New supplier');
        await d.getByLabel('Legal name', { exact: true }).fill(supName);
        // S1 / P3 (14 Dec 2026): mobile is mandatory and must be a valid 10-digit Indian mobile
        await d.getByLabel('Mobile', { exact: true }).fill('12345');
        await expect(d.getByText('Enter a valid 10-digit mobile number')).toBeVisible();
        await d.getByLabel('Mobile', { exact: true }).fill(`8${String(Date.now()).slice(-9)}`);
        await d.getByLabel('Duplicate review note', { exact: true }).fill('Searched name: no existing supplier');
        const res = P.waitForResponse((r) => r.url().endsWith('/api/suppliers') && r.request().method() === 'POST');
        await d.getByRole('button', { name: 'Save supplier' }).click();
        const body = await (await res).json();
        expect(body).toMatchObject({ status: 'ACTIVE', approved_by_id: pur.user.id });
        expect(body.supplier_code).toMatch(/^SUP-\d{5}$/);
        const det = drawer(P, supName);
        await expect(det.getByText('Active', { exact: true }).first()).toBeVisible();
        await expect(det.getByRole('button', { name: /^Edit|Approve/ })).toHaveCount(0);
      });

      await step(mgmt, 'Masters › Suppliers: sees the supplier as Active, no approval box', async () => {
        await go(mgmt, '/mg/masters/suppliers');
        await M.getByRole('searchbox').fill(supName);
        await M.getByText(supName).first().click();
        const d = drawer(M, supName);
        await expect(d.getByText('Active', { exact: true }).first()).toBeVisible();
        await expect(d.getByTestId('decision-box')).toHaveCount(0);
      });

      let itemCode = '';
      await step(pur, 'Stock › Items: adds an item (code issued from the class) and approves it', async () => {
        await go(pur, '/p/stock/items');
        await P.getByRole('button', { name: 'New item' }).click();
        const d = drawer(P, 'New item');
        await d.getByLabel('Standard name', { exact: true }).fill(itemName);
        await chooseOption(d, P, 'Class (CC / SS / TT)', { index: 0 });
        await d.getByRole('radio', { name: 'Component' }).click();
        await d.getByRole('radio', { name: 'Stock', exact: true }).click();
        await d.getByLabel('Use case', { exact: true }).fill('Control panel interlock');
        await d.getByLabel('Duplicate review note', { exact: true }).fill('Searched name and part number: no existing item');
        const res = P.waitForResponse((r) => r.url().endsWith('/api/masters/items') && r.request().method() === 'POST');
        await d.getByRole('button', { name: 'Save draft' }).click();
        const body = await (await res).json();
        itemCode = body.item_code;
        expect(itemCode).toMatch(/^\d{12}$/);
        const it = drawer(P, itemCode);
        await it.getByRole('button', { name: 'Approve item' }).click();
        await expect(it.getByText('APPROVED').first()).toBeVisible();
      });

      await step(fin, 'Masters › HSN codes: enters the HSN code for the new item', async () => {
        await go(fin, '/f/masters');
        await F.getByRole('searchbox').fill(itemCode);
        await F.getByRole('button', { name: `Edit HSN for ${itemCode}` }).click();
        await F.getByLabel(`HSN code for ${itemCode}`).fill('8536');
        await F.getByRole('button', { name: 'Save HSN code' }).click();
        await expect(F.getByText(`${itemCode} HSN set to 8536`)).toBeVisible();
        const rows = await apiAs<{ rows: { item_code: string; hsn_tax: string; hsn_valid: boolean }[] }>(fin.user, 'GET', `/masters/items-hsn?search=${itemCode}`);
        expect(rows.rows.find((r) => r.item_code === itemCode)).toMatchObject({ hsn_tax: '8536', hsn_valid: true });
      });
    } finally {
      await sql(`UPDATE company_policy_config SET customer_approval_authority_role=$2 WHERE company_id=$1`, [company, saved.c]);
      await closePanels(sales, mgmt, pur, fin);
    }
  });
