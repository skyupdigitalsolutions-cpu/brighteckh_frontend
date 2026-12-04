// 10 · Management depth (read-only, no supplier cost) + an Admin setting that saves, persists and is restored.
//
// Dataset of this run (API, connective — flows 01 / lib/warranty-md.ts): a repair job with an ACCEPTED customer quote and a
// supplier PO at ₹987.65 x 10 (PO value ₹9,876.50), received in full (GRN 10 posted to the main store).
// UI: Purchase sees the supplier price on its own PO (proves the probe strings are the UI's real format) · MANAGEMENT walks
// every /mg pill that shows this data — Overview, Jobs (+ job), Quotes (+ quote), Purchase orders (+ PO), Inventory
// (+ journal), Masters (+ assemblies + assembly) — asserting the run's records are there, the screen has no action
// buttons (allowlist: navigation / tabs / search / filters / refresh / pager only) and NO supplier cost reaches the screen
// or the browser (every API response body the MD panel received is scanned too); customer quote prices are allowed.
// SYSTEM_ADMIN changes Settings › Policies › Supplier return window max days (stored only: no workflow or other flow reads
// it — brightech-jms CLAUDE.md §4l/BR-13 "stays STORED ONLY"), saves (banner), reloads (persisted); MANAGEMENT cannot
// reach /a/settings; SYSTEM_ADMIN restores the original value through the UI (and a finally-guard restores it by API).
import { expect, test, type Page } from '@playwright/test';
import {
  API, apiAs, apiStep, closeDb, closePanels, createCustomer, createSupplier, createTeam, go, openPanel, rupees, sql, step,
  type Panel,
} from './fx';
import { createApprovedItem, createAssembly, createCustodyLocation, rowPaged } from './lib/repair';
import { ACTION_WORDS, apiIntake, apiRepairJob, controlNames, watchResponses, type RepairState } from './lib/warranty-md';

test.afterAll(closeDb);

const MONEY = { supplierUnit: 987.65, matQty: 6, matUnit: 1450, svcUnit: 6200 }; // quote 6 x 1,450 + 6,200 = 14,900.00
const PRE_TAX_PAISE = (MONEY.matQty * MONEY.matUnit + MONEY.svcUnit) * 100;
const PO_VALUE_PAISE = Math.round(10 * MONEY.supplierUnit * 100); // 9,876.50
// Supplier cost as the UI formats it (rupees()) and as the API serialises it (numeric strings).
const COST_TEXT = [rupees(Math.round(MONEY.supplierUnit * 100)), rupees(PO_VALUE_PAISE), '987.65', '9,876.50', '9876.50'];
const COST_RAW = /987\.65|9876\.5\b|9876\.50|987650\b/;

// Management screens may show only these controls (exact accessible names, or patterns for data-bearing names).
const MD_BUTTON_ALLOW: (string | RegExp)[] = [
  // shell: theme / account / notifications / nav overflow
  /^(Light theme|Dark theme)( \(current\))?$/, 'Search', /^Account: /, /^Notifications/,
  // lists: search clear, filters, pager, refresh, tabs
  /^(Clear search|Clear|Clear filters|Previous page|Next page|Page \d+|Refresh|Retry)$/i,
  /^(Status|Priority|Type|Location|Movement)\b/, // FilterMenu triggers ("Status · All")
  /^(Check availability)$/, // ItemsTab detail → availability (navigation)
  'Close', // drawer close (item detail)
  /^(GRN|JOB|SOUT|PO)-[A-Z]+-\d+$/, // journal reference → the source document (navigation)
  /^Actions for [A-Z0-9-]+$/, // row kebab: its menu items are checked separately (rowMenuClean)
  /^(Choose an item|Item|Pick an item|Change item)\b/i, // availability item picker
];
const isAllowed = (n: string) => MD_BUTTON_ALLOW.some((a) => (typeof a === 'string' ? a === n : a.test(n)));

const gap = (description: string) => test.info().annotations.push({ type: 'gap', description });

test('10 · Management read-only (no cost leakage) + Admin setting saves',
  { annotation: { type: 'roles', description: 'MANAGEMENT,SYSTEM_ADMIN,PURCHASE,ENGINEER,SALES,STORES_QUALITY' } },
  async ({ browser }, info) => {
    // ------------------------------------------------------------------ seed + dataset (this run only)
    const t = await createTeam('MD');
    const cust = await createCustomer('MD');
    const sup = await createSupplier('MD');
    const asm = await createAssembly('MD');
        const rack = await createCustodyLocation('MD');
    const item = await createApprovedItem(t.purchase, 'MD capacitor');
    const s: RepairState = {};
    const seed = { t, cust, sup, asm, rack, item };
    await apiIntake(seed, 'MD', s);
    await apiRepairJob(seed, MONEY, s, 'grn');

    const pur = await openPanel(browser, info, t.purchase);
    const mg = await openPanel(browser, info, t.mgmt);
    const adm = await openPanel(browser, info, t.admin);
    const P = pur.page; const M = mg.page; const A = adm.page;
    const mgBodies = watchResponses(mg, API);

    // Read-only + no-leak probe for the MD screen currently shown.
    async function mdScreenClean(where: string) {
      const { buttons, links } = await controlNames(M);
      test.info().annotations.push({ type: 'md-controls', description: `${where}: buttons [${buttons.join(' | ')}]` });
      const notAllowed = buttons.filter((n) => !isAllowed(n));
      expect.soft(notAllowed, `${where}: Management sees buttons outside the read-only allowlist`).toEqual([]);
      const actionLinks = links.filter((n) => /^(Create|New|Add|Assign|Release|Post|Edit|Issue|Approve|Raise|Record)\b/i.test(n));
      expect.soft(actionLinks, `${where}: Management sees action links`).toEqual([]);
      const text = await M.locator('body').innerText();
      for (const c of COST_TEXT) expect(text, `${where}: supplier cost "${c}" visible to Management`).not.toContain(c);
      for (const c of COST_TEXT.slice(0, 2)) await expect(M.getByText(c)).toHaveCount(0);
      await expect(M.getByRole('heading', { name: /Cost & margin/i })).toHaveCount(0);
      await expect(M.getByRole('columnheader', { name: /^(Unit price|Landed|Disc\.|Freight|Amount|Value)/ })).toHaveCount(0);
      await expect(M.getByText(/^PO value \(pre-tax\)/)).toHaveCount(0);
      const leaks = (await mgBodies.take()).filter((r) => COST_RAW.test(r.body)).map((r) => r.url);
      expect(leaks, `${where}: API responses to Management carry the supplier price`).toEqual([]);
    }

    /** Opens a row's kebab ("Actions for <number>") and asserts its menu holds no action (view / copy / navigation only). */
    async function rowMenuClean(number: string, expectItems: string[]) {
      await M.getByRole('button', { name: `Actions for ${number}` }).click();
      const items = (await M.getByRole('menuitem').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
      test.info().annotations.push({ type: 'md-controls', description: `row menu ${number}: [${items.join(' | ')}]` });
      expect(items, `row menu of ${number} for Management`).toEqual(expectItems);
      expect(items.filter((n) => ACTION_WORDS.test(n)), `row menu of ${number}: action items`).toEqual([]);
      await M.keyboard.press('Escape');
      await expect(M.getByRole('menuitem')).toHaveCount(0);
    }

    // ================================================================== control: the probe strings are real
    await step(pur, 'control: Purchase sees the supplier PO value on its own PO (the strings MD must never see)', async () => {
      await go(pur, `/p/orders/${s.po}`);
      await expect(P.getByText(rupees(PO_VALUE_PAISE)).first()).toBeVisible();
      await expect(P.getByText(rupees(Math.round(MONEY.supplierUnit * 100))).first()).toBeVisible();
    });

    // ================================================================== MANAGEMENT walk
    await step(mg, 'Overview: live counts, view only, no supplier cost', async () => {
      await go(mg, '/mg/overview');
      await expect(M.getByRole('heading', { level: 1 })).toHaveText('Business overview');
      await expect(M.getByText(/view only/i).first()).toBeVisible();
      await expect(M.getByText('OPEN JOBS').or(M.getByText(/open jobs/i)).first()).toBeVisible();
      await mdScreenClean('/mg/overview');
    });

    await step(mg, 'Jobs: the run job is listed; its job page is read-only', async () => {
      await go(mg, '/mg/jobs');
      await M.getByPlaceholder('Search job ID, equipment, customer').fill(s.jobNumber!);
      await expect(M.getByText(s.jobNumber!, { exact: true })).toBeVisible();
      await expect(M.getByText(cust.customer_name).first()).toBeVisible();
      await mdScreenClean('/mg/jobs');
      await rowMenuClean(s.jobNumber!, ['Open job', 'Copy job ID']);
      await M.getByText(s.jobNumber!, { exact: true }).click();
      await expect(M).toHaveURL(new RegExp(`/mg/jobs/${s.job}/overview$`));
      await expect(M.getByRole('heading', { level: 1 })).toContainText(s.jobNumber!);
      await expect(M.getByText(cust.customer_name).first()).toBeVisible();
      await expect(M.getByRole('tablist', { name: 'Job sections' })).toHaveCount(0);
      await mdScreenClean(`/mg/jobs/${s.job}/overview`);
    });

    await step(mg, 'Quotes: the run quote with its customer pre-tax value; the quote page has no Cost & margin', async () => {
      await go(mg, '/mg/quotes');
      await M.getByPlaceholder('Search quote, job, customer').fill(s.quoteNumber!);
      await expect(M.getByText(s.quoteNumber!, { exact: false }).first()).toBeVisible();
      await expect(M.getByText(rupees(PRE_TAX_PAISE)).first()).toBeVisible(); // customer-facing: allowed
      await mdScreenClean('/mg/quotes');
      await rowMenuClean(s.quoteNumber!, ['Open quote', 'Open job', 'Copy quote number']);
      await go(mg, `/mg/quotes/${s.quote}`);
      await expect(M.getByRole('heading', { level: 1 })).toContainText(s.jobNumber!);
      await expect(M.getByText('Drive repair and load test').first()).toBeVisible();
      await expect(M.getByText(rupees(PRE_TAX_PAISE)).first()).toBeVisible();
      await expect(M.getByText(/Management doesn.t see supplier cost/).first()).toBeVisible(); // MD-COST note in its place
      await mdScreenClean(`/mg/quotes/${s.quote}`);
    });

    await step(mg, 'Purchase orders: the run PO (RECEIVED) without any value; PO page shows qty only', async () => {
      await go(mg, '/mg/orders');
      const cell = await rowPaged(M, s.poNumber!);
      await expect(M.getByText(sup.legal_name).first()).toBeVisible();
      await mdScreenClean('/mg/orders');
      await cell.click();
      await expect(M).toHaveURL(new RegExp(`/mg/orders/${s.po}$`));
      await expect(M.getByRole('heading', { level: 1 })).toHaveText(s.poNumber!);
      await expect(M.getByText(`${sup.legal_name} · for ${s.jobNumber} · view only`)).toBeVisible();
      await expect(M.getByText('RECEIVED', { exact: true }).first()).toBeVisible();
      await expect(M.getByText(/Management doesn.t see supplier cost/).first()).toBeVisible();
      await mdScreenClean(`/mg/orders/${s.po}`);
    });

    await step(mg, 'Inventory: the run item shows its 10 received in the main store; journal lists the GRN receipt', async () => {
      await go(mg, `/mg/inventory?item=${item.id}`);
      await expect(M.getByText(item.code).first()).toBeVisible();
      await expect(M.getByText(/\b10\b/).first()).toBeVisible();
      await mdScreenClean('/mg/inventory');
      await go(mg, '/mg/inventory/journal');
      await M.getByPlaceholder('Search item, GRN, job, SOUT').fill(item.code);
      await expect(M.getByText(item.code).first()).toBeVisible();
      await mdScreenClean('/mg/inventory/journal');
    });

    await step(mg, 'Masters: the run item is listed and its detail is read-only; Assemblies list is read-only', async () => {
      await go(mg, '/mg/masters');
      await M.getByPlaceholder('Search code or name').fill(item.code);
      await expect(M.getByText(item.code).first()).toBeVisible();
      await mdScreenClean('/mg/masters');
      await M.getByText(item.code).first().click();
      await expect(M.getByText('Base UoM')).toBeVisible();
      await mdScreenClean('/mg/masters (item detail)');
      // Masters › Assemblies lists fdn_assembly_master; the run's repair equipment is a BR-02 `assemblies` row (no master screen).
      await go(mg, '/mg/masters/assemblies');
      await expect(M.getByPlaceholder('Search code, name or OEM')).toBeVisible();
      await mdScreenClean('/mg/masters/assemblies');
    });

    await step(mg, 'boundary: Management cannot open the Purchase PO screen (where the price is)', async () => {
      await go(mg, `/p/orders/${s.po}`);
      await expect(M).not.toHaveURL(/\/p\//);
      for (const c of COST_TEXT.slice(0, 2)) await expect(M.getByText(c)).toHaveCount(0);
      expect((await mgBodies.take()).filter((r) => COST_RAW.test(r.body)).map((r) => r.url)).toEqual([]);
    });

    await apiStep(t.mgmt, 'boundary: the Purchase PO + RFQ reads refuse Management (403)', async () => {
      await apiAs(t.mgmt, 'GET', `/purchase-orders/${s.po}`, undefined, { expectStatus: 403 });
      const mgPo = await apiAs(t.mgmt, 'GET', `/management/purchase-orders/${s.po}`);
      expect(JSON.stringify(mgPo)).not.toMatch(COST_RAW);
    });

    // ================================================================== SYSTEM_ADMIN: a setting saves, persists, restores
    const co = (await sql<{ id: string }>(`SELECT id FROM legal_entities WHERE entity_code='BLR'`))[0].id;
    const readMax = async () => (await sql<{ v: number | null; min: number | null }>(
      `SELECT supplier_return_window_max_days AS v, supplier_return_window_min_days AS min FROM company_policy_config WHERE company_id=$1`, [co]))[0];
    const orig = await readMax();
    expect(orig, 'company_policy_config row for BLR (seeded by the client config)').toBeTruthy();
    const ORIG = orig.v; // e.g. 20
    const NEXT = (ORIG ?? 20) + 7;
    const maxBox = (pg: Page) => pg.getByLabel('Supplier return window max days');
    const saveAndSee = async (panel: Panel, value: string) => {
      const pg = panel.page;
      await maxBox(pg).fill(value);
      await pg.getByRole('button', { name: 'Save changes' }).click();
      await expect(pg.getByText('Policies saved · BLR')).toBeVisible();
      await expect(pg.getByText(/^Saved just now · /)).toBeVisible();
    };

    try {
      await step(adm, `Settings › Policies: supplier return window max ${ORIG ?? '—'} → ${NEXT} days, saved`, async () => {
        await go(adm, '/a/settings/policies');
        await expect(maxBox(A)).toHaveValue(ORIG == null ? '' : String(ORIG));
        await expect(A.getByRole('button', { name: 'Save changes' })).toBeDisabled();
        await saveAndSee(adm, String(NEXT));
      });

      await step(adm, 'reloads: the new value persisted', async () => {
        await A.reload();
        await expect(A.locator('h1').first()).toBeVisible();
        await expect(maxBox(A)).toHaveValue(String(NEXT));
        await expect(A.getByText(new RegExp(`^Last saved .* · ${t.admin.name}$`))).toBeVisible();
        expect((await readMax()).v).toBe(NEXT);
      });

      await step(mg, 'boundary: Management cannot reach /a/settings', async () => {
        await go(mg, '/a/settings/policies');
        await expect(M).not.toHaveURL(/\/a\//);
        await expect(maxBox(M)).toHaveCount(0);
        await expect(M.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
      });

      await step(pur, 'boundary: Purchase cannot reach /a/settings', async () => {
        await go(pur, '/a/settings');
        await expect(P).not.toHaveURL(/\/a\//);
        await expect(P.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
      });

      await step(adm, `restores the original value (${ORIG ?? 'empty'}) and it persists`, async () => {
        await go(adm, '/a/settings/policies');
        await saveAndSee(adm, ORIG == null ? '' : String(ORIG));
        await A.reload();
        await expect(maxBox(A)).toHaveValue(ORIG == null ? '' : String(ORIG));
        expect((await readMax()).v).toBe(ORIG);
      });
    } finally {
      if ((await readMax()).v !== ORIG) {
        await apiAs(t.admin, 'PUT', `/admin/settings/companies/${co}/policies`, { company: { supplier_return_window_max_days: ORIG } });
        gap(`restore guard: supplier_return_window_max_days was restored to ${ORIG} through the API after a failed step`);
      }
    }

    test.info().annotations.push({ type: 'result', description: `job ${s.jobNumber} · quote ${s.quoteNumber} ${rupees(PRE_TAX_PAISE)} · PO ${s.poNumber} (supplier ${rupees(PO_VALUE_PAISE)}: never on an MD screen) · policy max days ${ORIG} → ${NEXT} → ${ORIG}` });
    await closePanels(pur, mg, adm);
  });
