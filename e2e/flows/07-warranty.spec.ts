// 7 · Warranty (migration 028): a per-assembly warranty term set in Admin › Settings › Warranty carries through the repair
// job to every place the app uses it after the invoice.
//
// UI handoffs: SYSTEM_ADMIN sets 18 months on THIS run's assembly (save → row → reload → "With own term") · Purchase cannot
// reach the settings · Purchase intake picks that assembly (JIN → group → verify → assign) · Finance opens the repair invoice ·
// Purchase / Finance screens are checked for the term · SYSTEM_ADMIN re-reads the term after the case.
// API (connective / no screen): the repair job from inspection to invoice (flow 01's sequence, lib/warranty-md.ts), BR-08
// proof of delivery, the BR-09 after-sales case and the BR-08 WARRANTY_FAILURE credit note — the two places the backend
// reads the term (br08_job_warranty_months). Both must end the warranty at POD + 18 months, not the 3-month default.
import { expect, test } from '@playwright/test';
import {
  RUN, apiAs, apiStep, closeDb, closePanels, createCustomer, createSupplier, createTeam, drawer, go, openPanel, rupees, sql, step,
} from './fx';
import { createApprovedItem, createAssembly, createCustodyLocation, fillMissingInvoicingProfile, photo, pickLookup } from './lib/repair';
import { addMonths, apiRepairJob, podTimeFor, type RepairState } from './lib/warranty-md';

test.afterAll(closeDb);

const TERM = 18; // months set on this run's assembly (default is 3)
const MONEY = { supplierUnit: 210.4, matQty: 4, matUnit: 380, svcUnit: 5200 }; // quote 4 x 380 + 5,200 = 6,720.00 pre-tax
const LINE_PAISE = [MONEY.matQty * MONEY.matUnit * 100, MONEY.svcUnit * 100];
const SUB_PAISE = LINE_PAISE.reduce((a, b) => a + b, 0);
const TOTAL_PAISE = SUB_PAISE + 2 * LINE_PAISE.reduce((a, l) => a + Math.round((l * 9) / 100), 0);
const gap = (description: string) => test.info().annotations.push({ type: 'gap', description });

test('7 · Warranty: assembly warranty months carry through job → invoice',
  { annotation: { type: 'roles', description: 'SYSTEM_ADMIN,PURCHASE,ENGINEER,SALES,STORES_QUALITY,FINANCE' } },
  async ({ browser }, info) => {
    // ------------------------------------------------------------------ seed (this run only)
    const t = await createTeam('WA');
    const cust = await createCustomer('WA');
    const sup = await createSupplier('WA');
    const asm = await createAssembly('WA');
    const asmCode = (await sql<{ c: string }>(`SELECT assembly_code AS c FROM assemblies WHERE id=$1`, [asm.id]))[0].c;
    const rack = await createCustodyLocation('WA');
    const item = await createApprovedItem(t.purchase, 'WA capacitor');
    const profileFilled = await fillMissingInvoicingProfile(t.admin);
    if (profileFilled.length) {
      test.info().annotations.push({ type: 'config', description: `BR-08 invoicing profile was empty; filled: ${profileFilled.join(', ')}` });
    }

    const adm = await openPanel(browser, info, t.admin);
    const pur = await openPanel(browser, info, t.purchase);
    const fin = await openPanel(browser, info, t.finance);
    const A = adm.page; const P = pur.page; const F = fin.page;
    const s: RepairState = {};
    const termRow = () => A.getByRole('row').filter({ hasText: asmCode });

    // ================================================================== Admin sets the assembly's warranty term
    await step(adm, `sets ${TERM} months on the run's assembly in Settings › Warranty`, async () => {
      await go(adm, '/a/settings/warranty');
      await expect(A.getByText('DEFAULT 3 MONTHS')).toBeVisible();
      await A.getByPlaceholder('Search assembly code or name').fill(asmCode);
      await expect(termRow()).toHaveCount(1);
      await expect(termRow().getByText('Default · 3 months')).toBeVisible();
      const box = termRow().getByLabel(`Warranty months for ${asmCode}`);
      await box.fill(String(TERM));
      await termRow().getByRole('button', { name: 'Save' }).click();
      await expect(termRow().getByText(`${TERM} months`, { exact: true })).toBeVisible();
      await expect(termRow().getByRole('button', { name: 'Use default' })).toBeVisible();
      await expect(termRow().getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    await step(adm, 'reloads: the term persisted and the assembly is listed under "With own term"', async () => {
      await A.reload();
      await expect(A.locator('h1').first()).toBeVisible();
      await A.getByRole('radio', { name: 'WITH OWN TERM' }).click();
      await A.getByPlaceholder('Search assembly code or name').fill(asmCode);
      await expect(termRow().getByText(`${TERM} months`, { exact: true })).toBeVisible();
      await expect(termRow().getByLabel(`Warranty months for ${asmCode}`)).toHaveValue(String(TERM));
      const db = (await sql<{ m: number | null }>(`SELECT warranty_months AS m FROM assemblies WHERE id=$1`, [asm.id]))[0];
      expect(db.m).toBe(TERM);
      const audit = await sql(`SELECT 1 FROM activity_audit_log WHERE entity_id=$1 AND action='ASSEMBLY_WARRANTY_TERM_SET'`, [asm.id]);
      expect(audit.length, 'ASSEMBLY_WARRANTY_TERM_SET audit row').toBeGreaterThanOrEqual(1);
    });

    await step(pur, 'boundary: Purchase cannot open Settings › Warranty', async () => {
      await go(pur, '/a/settings/warranty');
      await expect(P).not.toHaveURL(/\/a\//);
      await expect(P.getByText('DEFAULT 3 MONTHS')).toHaveCount(0);
      await expect(P.getByLabel(`Warranty months for ${asmCode}`)).toHaveCount(0);
    });

    // ================================================================== Purchase intake on that assembly (UI, as flow 01)
    await step(pur, 'creates the inward receipt (JIN) for the customer', async () => {
      await go(pur, '/p/inward');
      await P.getByRole('button', { name: 'Create JIN' }).first().click();
      const d = drawer(P, 'Create inward receipt');
      await pickLookup(P, d, /^Customer/, cust.customer_name, cust.customer_name);
      await d.getByRole('radio', { name: 'WALK IN' }).click();
      await d.getByLabel('Customer DC no.').fill(`DC-WA-${RUN}`);
      await d.getByRole('button', { name: 'Save & add equipment' }).click();
      await expect(P).toHaveURL(/\/p\/inward\/[0-9a-f-]{36}$/);
      s.jin = /\/p\/inward\/([0-9a-f-]{36})/.exec(P.url())![1];
    });

    await step(pur, 'adds a 1-unit group of the 18-month assembly and expands it', async () => {
      await P.getByRole('button', { name: 'Add equipment group' }).first().click();
      const d = drawer(P, 'Add equipment group');
      await pickLookup(P, d, /^Equipment \(assembly\)/, asm.assembly_name, asm.assembly_name);
      await d.getByRole('button', { name: 'Add group' }).click();
      await expect(d).toHaveCount(0);
      await pickLookup(P, P, /^Store location/, rack.location_name, rack.location_name);
      await P.getByRole('button', { name: 'Expand into 1 unit' }).click();
      await expect(P.getByRole('button', { name: 'Verify unit' })).toBeVisible();
    });

    await step(pur, 'photographs + verifies the unit (Job ID) and assigns the engineer', async () => {
      await P.getByRole('button', { name: 'Verify unit' }).click();
      const v = drawer(P, 'Verify unit 1 of 1');
      await v.getByLabel('Serial number').fill(`SN-WA-${RUN}`);
      await v.getByLabel('Reported fault').fill('Trips on DC bus overvoltage');
      await v.locator('input[type=file]').first().setInputFiles(photo('unit.png'));
      await expect(v.getByText('1 photo attached')).toBeVisible();
      await v.getByRole('button', { name: 'Verify & create Job ID' }).click();
      const d = drawer(P, 'Assign engineer');
      await expect(d).toBeVisible();
      const unit = (await apiAs(t.purchase, 'GET', `/inward-receipts/${s.jin}`)).equipment_units[0];
      s.job = unit.job_id; s.jobNumber = unit.job_number;
      await expect(d.getByRole('radiogroup', { name: 'Choose an engineer' }).getByRole('radio').first()).toBeAttached();
      const search = d.getByPlaceholder('Search engineers');
      if (await search.count()) await search.fill(t.engineer.name);
      await d.getByText(t.engineer.name, { exact: true }).click();
      await d.getByRole('button', { name: `Assign to ${t.engineer.name}` }).click();
      await expect(d).toHaveCount(0);
      const link = (await sql<{ a: string; m: number }>(
        `SELECT g.assembly_id AS a, br08_job_warranty_months(j.id) AS m FROM service_jobs j JOIN inward_equipment_units u ON u.id=j.unit_id
           JOIN inward_equipment_groups g ON g.id=u.group_id WHERE j.id=$1`, [s.job]))[0];
      expect(link, 'the job resolves to the run assembly and its 18-month term').toEqual({ a: asm.id, m: TERM });
    });

    // ================================================================== [connective] the repair job to the tax invoice
    await apiRepairJob({ t, cust, sup, asm, rack, item }, MONEY, s, 'invoice');

    // ================================================================== Screens after the invoice
    await step(fin, 'opens the repair invoice (₹ total) and looks for the warranty term', async () => {
      await go(fin, `/f/invoices/${s.invoice}`);
      await expect(F.getByRole('heading', { level: 1 })).toHaveText(s.invoiceNumber!);
      await expect(F.getByText(rupees(TOTAL_PAISE)).first()).toBeVisible();
      const shown = await F.getByText(/warranty/i).count();
      if (shown) await expect(F.getByText(new RegExp(`${TERM}\\s*months?`, 'i')).first()).toBeVisible();
      else {
        const print = await apiAs(t.finance, 'GET', `/invoices/${s.invoice}/print`);
        const printHas = /warrant/i.test(JSON.stringify(print));
        gap(`Warranty term not shown on the invoice: /f/invoices/${s.invoice} has no "warranty" text `
          + '(src/pages/supply/outward/invoice/InvoiceDetailPage.tsx renders no warranty field) and the BR-08 print payload '
          + `GET /invoices/:id/print ${printHas ? 'mentions warranty' : 'carries no warranty field'} — a ${TERM}-month term is invisible on the customer document.`);
      }
    });

    await step(pur, 'job overview (equipment = the 18-month assembly): looks for the warranty term', async () => {
      await go(pur, `/p/jobs/${s.job}/overview`);
      await expect(P.getByRole('heading', { level: 1 })).toContainText(s.jobNumber!);
      await expect(P.getByText(asm.assembly_name).first()).toBeVisible();
      if (await P.getByText(/warranty/i).count()) await expect(P.getByText(new RegExp(`${TERM}\\s*months?`, 'i')).first()).toBeVisible();
      else {
        gap(`Warranty term not shown on the job: job ${s.jobNumber} overview (src/pages/purchase/jobs/JobOverviewTab.tsx) names the `
          + 'equipment but not its term. The term lives on `assemblies` (the BR-02 equipment master), which has no master screen: '
          + 'Masters › Assemblies reads fdn_assembly_master (GET /stock/assemblies/:id answers "assembly not found" for this '
          + 'assembly), so the only screen showing assemblies.warranty_months is Admin › Settings › Warranty (src/pages/admin-settings/WarrantyTab.tsx).');
      }
    });

    // ================================================================== Where the backend uses the term (no screens)
    let pod = '';
    await apiStep(t.purchase, 'records proof of delivery (starts the warranty) — no repair POD screen', async () => {
      gap('No UI for repair proof of delivery: POST /api/dispatch-batches/:id/proof-of-delivery is never called by the frontend '
        + '(no dispatch-batch screen at all, see flow 01), so the warranty start date can only be recorded through the API.');
      const r = await apiAs(t.purchase, 'POST', `/dispatch-batches/${s.batch}/proof-of-delivery`, {
        received_by_name: 'Customer stores', received_at: await podTimeFor(s.batch!),
      });
      expect(r.delivered_on).toBeTruthy();
      pod = String(r.delivered_on).slice(0, 10);
    });

    await apiStep(t.sales, `registers a BR-09 after-sales case: warranty ends POD + ${TERM} months (IN_WARRANTY)`, async () => {
      gap('No UI for BR-09 after-sales cases (warranty end / IN_WARRANTY status): the frontend never calls /api/support-cases '
        + '(no route in src/auth/access.ts or src/App.tsx), so a case and its warranty status are API-only.');
      const cs = await apiAs(t.sales, 'POST', '/support-cases', {
        customer_id: cust.id, complaint_type: 'REPEAT_FAILURE', channel: 'PHONE', contact_name: 'Plant maintenance',
        contact_detail: '+91 90000 00000', fault_description: 'Drive trips on overvoltage again after the repair', original_job_id: s.job,
      });
      const want = await addMonths(pod, TERM);
      expect(cs).toMatchObject({ original_job_id: s.job, original_invoice_id: s.invoice, warranty_status: 'IN_WARRANTY' });
      expect(String(cs.original_pod_date).slice(0, 10)).toBe(pod);
      expect(String(cs.warranty_end_date).slice(0, 10), `case warranty end = POD ${pod} + ${TERM} months`).toBe(want);
      expect(want).not.toBe(await addMonths(pod, 3));
    });

    await apiStep(t.finance, `WARRANTY_FAILURE credit note: window = POD + ${TERM} months — no repair credit-note screen`, async () => {
      gap('No UI for a BR-08 repair credit note (WARRANTY_FAILURE window from the assembly term): Finance "Returns & credits" '
        + 'covers BR-12 sales-return credit notes only; nothing calls POST /api/invoices/:id/credit-note.');
      const cn = await apiAs(t.finance, 'POST', `/invoices/${s.invoice}/credit-note`, {
        reason_code: 'WARRANTY_FAILURE', reason: 'Failed within the assembly warranty', failed_job_id: s.job,
      });
      expect(cn.reason_code).toBe('WARRANTY_FAILURE');
      expect(String(cn.warranty_start_date).slice(0, 10)).toBe(pod);
      expect(String(cn.warranty_end_date).slice(0, 10), `credit note warranty end = POD ${pod} + ${TERM} months`).toBe(await addMonths(pod, TERM));
      expect(cn.total_paise).toBe(String(TOTAL_PAISE));
    });

    await step(adm, 'Settings › Warranty still shows the 18-month term for the assembly now in use', async () => {
      await go(adm, '/a/settings/warranty');
      await A.getByPlaceholder('Search assembly code or name').fill(asmCode);
      await expect(termRow().getByText(`${TERM} months`, { exact: true })).toBeVisible();
      await expect(termRow().getByText(asm.assembly_name)).toBeVisible();
    });

    test.info().annotations.push({ type: 'result', description: `assembly ${asmCode} ${TERM} months · job ${s.jobNumber} · invoice ${s.invoiceNumber} ${rupees(TOTAL_PAISE)} · POD ${pod} → warranty end ${await addMonths(pod, TERM)}` });
    await closePanels(adm, pur, fin);
  });
