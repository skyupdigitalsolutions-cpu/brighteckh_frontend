// 13 · BR-09 warranty case through the screens (9 Dec 2026, kit build).
//
// UI handoffs: SALES registers a case in Warranty (customer, complaint, channel, contact, fault, original job from the
// customer's dispatched jobs) → the case shows the original job, challan and IN WARRANTY → SALES records the acknowledgement
// message → PURCHASE opens the same case, starts the review, puts it on hold and resumes it → FINANCE sees the case in its
// Warranty pill (read-only) → the claim-decision card follows the configured approver (lock strip when unset).
// Boundaries: Engineer and Stores cannot reach the case screens; Sales has no Purchase actions (start review / hold / close).
// API (connective): the repair job from intake to invoice (lib/warranty-md.ts) and the proof of delivery (flow 01 drives the
// dispatch / POD / invoice screens).
import { expect, test } from '@playwright/test';
import { closeDb, closePanels, createCustomer, createSupplier, createTeam, drawer, go, openPanel, apiAs, sql, step } from './fx';
import { createApprovedItem, createAssembly, createCustodyLocation, fillMissingInvoicingProfile, pickLookup } from './lib/repair';
import { apiIntake, apiRepairJob, podTimeFor, type RepairState } from './lib/warranty-md';

test.afterAll(closeDb);

const MONEY = { supplierUnit: 150, matQty: 2, matUnit: 400, svcUnit: 3000 };

test('13 · Warranty case: register → acknowledge → review → hold / resume', {
  annotation: { type: 'roles', description: 'SALES,PURCHASE,FINANCE,ENGINEER,STORES_QUALITY' },
}, async ({ browser }, info) => {
  const t = await createTeam('WC');
  const cust = await createCustomer('WC');
  const sup = await createSupplier('WC');
  const asm = await createAssembly('WC');
  const rack = await createCustodyLocation('WC');
  const item = await createApprovedItem(t.purchase, 'WC capacitor');
  const filled = await fillMissingInvoicingProfile(t.admin);
  if (filled.length) test.info().annotations.push({ type: 'config', description: `BR-08 invoicing profile was empty; filled: ${filled.join(', ')}` });

  const s: RepairState = {};
  const seed = { t, cust, sup, asm, rack, item };
  await apiIntake(seed, 'WC', s);
  await apiRepairJob(seed, MONEY, s, 'invoice');
  await test.step('(api) proof of delivery (starts the warranty)', async () => {
    await apiAs(t.purchase, 'POST', `/dispatch-batches/${s.batch}/proof-of-delivery`, { received_by_name: 'Customer stores', received_at: await podTimeFor(s.batch!) });
  });
  const challan = (await sql<{ n: string }>(`SELECT challan_number AS n FROM br08_delivery_challans WHERE batch_id=$1`, [s.batch]))[0].n;
  const cfg = await apiAs(t.sales, 'GET', '/support-config');
  const claimRole: string | null = cfg.authorities.find((a: { decision_kind: string }) => a.decision_kind === 'CLAIM_DECISION')?.approver_role_code ?? null;

  const sal = await openPanel(browser, info, t.sales);
  const pur = await openPanel(browser, info, t.purchase);
  const fin = await openPanel(browser, info, t.finance);
  const eng = await openPanel(browser, info, t.engineer);
  const S = sal.page; const P = pur.page; const F = fin.page; const E = eng.page;
  let caseId = '';
  let caseNo = '';

  await step(sal, 'registers the case from Warranty, picking the original job from the customer\'s dispatched jobs', async () => {
    await go(sal, '/s/warranty');
    await S.getByRole('button', { name: 'Register case' }).first().click();
    const d = drawer(S, 'Register warranty case');
    await expect(d.getByText('Still needed:')).toBeVisible();
    await expect(d.getByRole('button', { name: 'Register case' })).toBeDisabled();
    await pickLookup(S, d, /^Customer/, cust.customer_name, cust.customer_name);
    await d.getByRole('radio', { name: 'Repeat failure' }).click();
    await d.getByRole('combobox', { name: /^Channel/ }).click();
    await S.getByRole('listbox').getByRole('option', { name: 'Phone', exact: true }).click();
    await d.getByLabel(/^Contact name/).fill('Plant maintenance');
    await d.getByLabel(/^Contact phone/).fill('+91 90000 00000');
    await d.getByLabel(/^Fault description/).fill('Drive trips on overvoltage again after the repair');
    await d.getByRole('combobox', { name: /^Original repair job/ }).click();
    await S.getByRole('listbox').getByRole('option').filter({ hasText: s.jobNumber! }).click();
    await d.getByRole('button', { name: 'Register case' }).click();
    await expect(S).toHaveURL(/\/s\/warranty\/[0-9a-f-]{36}$/);
    caseId = S.url().split('/').pop()!;
    // the heading reads "Warranty case" while the case loads, then the case number: wait for it, don't read it once
    await expect(S.getByRole('heading', { level: 1 })).toHaveText(/^ASC-[A-Z]+-\d{6}$/);
    caseNo = (await S.getByRole('heading', { level: 1 }).textContent())!.trim();
    await expect(S.getByText(challan)).toBeVisible();
    await expect(S.getByText('In warranty').first()).toBeVisible();
    await expect(S.getByRole('button', { name: 'Start review' })).toHaveCount(0); // boundary: Purchase's action
  });

  await step(sal, 'records the acknowledgement message', async () => {
    await S.getByRole('button', { name: 'Record message' }).click();
    const d = drawer(S, 'Record customer message');
    await d.getByRole('radio', { name: 'Acknowledgement' }).click();
    await d.getByRole('combobox', { name: /^Channel/ }).click();
    await S.getByRole('listbox').getByRole('option', { name: 'Email', exact: true }).click();
    await d.getByLabel(/^Summary/).fill('Complaint received, case opened');
    await d.getByRole('button', { name: 'Record' }).click();
    await expect(S.getByText(/Acknowledgement · Email · Complaint received/)).toBeVisible();
  });

  await step(pur, 'finds the case in Warranty and starts the review', async () => {
    await go(pur, '/p/warranty');
    await P.getByPlaceholder(/^Case, customer/).fill(caseNo);
    await P.getByRole('row').filter({ hasText: caseNo }).click();
    await expect(P).toHaveURL(new RegExp(`/p/warranty/${caseId}$`));
    await P.getByRole('button', { name: 'Start review' }).click();
    await expect(P.getByText('Under review').first()).toBeVisible();
  });

  await step(pur, 'puts the case on hold and resumes it', async () => {
    await P.getByRole('button', { name: 'Put on hold' }).click();
    const d = drawer(P, 'Put case on hold');
    await d.getByLabel(/^Reason/).fill('Waiting for customer photos');
    await d.getByRole('button', { name: 'Put on hold' }).click();
    await expect(P.getByText('Waiting for customer photos').first()).toBeVisible();
    await P.getByRole('button', { name: 'Resume' }).click();
    await expect(P.getByText('Under review').first()).toBeVisible();
    await expect.poll(async () => (await sql<{ st: string }>(`SELECT case_status AS st FROM br09_support_cases WHERE id=$1`, [caseId]))[0].st).toBe('UNDER_REVIEW');
  });

  await step(pur, 'claim decision follows the configured approver', async () => {
    if (!claimRole) await expect(P.getByText('Claim decision is not set up yet')).toBeVisible();
    else if (claimRole === 'PURCHASE') await expect(P.getByRole('button', { name: 'Record decision' })).toBeVisible();
    else await expect(P.getByRole('button', { name: 'Record decision' })).toHaveCount(0);
  });

  await step(fin, 'sees the case read-only under Warranty', async () => {
    await go(fin, `/f/warranty/${caseId}`);
    await expect(F.getByRole('heading', { level: 1 })).toHaveText(caseNo);
    await expect(F.getByRole('button', { name: 'Start review' })).toHaveCount(0);
    await expect(F.getByRole('button', { name: 'Close case' })).toHaveCount(0);
    await go(fin, '/f/warranty/credit-requests');
    await expect(F.getByRole('heading', { level: 1 })).toHaveText('Warranty');
  });

  await step(eng, 'boundary: the engineer cannot open the desktop case screens', async () => {
    await go(eng, `/p/warranty/${caseId}`);
    await expect(E).not.toHaveURL(/\/p\/warranty/);
    await go(eng, '/jobs/warranty');
    await expect(E.getByText('Warranty').first()).toBeVisible();
  });

  await closePanels(sal, pur, fin, eng);
});
