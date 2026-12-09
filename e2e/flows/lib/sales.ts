// Helpers for flow 2 (BR-11 sales / supply order). Seeding of THIS run's data + small UI helpers for the kit pickers and the
// evidence / photo uploads. Never touches other runs' rows; company config is only ever filled where it is missing.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { apiAs, companyId, RUN, sql, type Team } from '../fx';

/** A valid 1×1 PNG (the upload endpoint sniffs the bytes). */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

export type SaleItem = { id: string; item_code: string; standard_name: string };

/**
 * An APPROVED Item Master item of this run that can be quoted and invoiced. The item API has no HSN field and no screen
 * writes `fdn_item_master.hsn_tax` (product HSN is per item since migration 026), so the HSN is set on this run's own
 * item by SQL before approval — reported as a gap by the spec.
 */
export async function seedSaleItem(team: Team, label: string, hsn: string): Promise<SaleItem> {
  const standard_name = `Flow ${label} ${RUN}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const item_code = `020202${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;
    try {
      const it = await apiAs<{ id: string }>(team.purchase, 'POST', '/masters/items', {
        item_code, record_type: 'COMPONENT', standard_name, cc: '02', ss: '02', tt: '02', base_uom: 'NOS',
        use_case: 'flow test product sale', stock_flag: 'STOCK', duplicate_review_note: `flow run ${RUN}`,
      });
      await sql(`UPDATE fdn_item_master SET hsn_tax=$2 WHERE id=$1`, [it.id, hsn]);
      await apiAs(team.purchase, 'POST', `/masters/items/${it.id}/approve`);
      return { id: it.id, item_code, standard_name };
    } catch (e) {
      if (/duplicate|unique/i.test(String(e))) continue;
      throw e;
    }
  }
  throw new Error('could not allocate a unique item code');
}

/**
 * Product invoicing prerequisites, filled ONLY where nothing is set (never overwrites a configured value):
 *  - br11_company_policies: the client-confirmed values the client-config seed writes (DISPATCH / no payment before
 *    closure / advance NONE). The seed skips the row when the company had no SYSTEM_ADMIN at seed time.
 *  - the BR-08 invoicing profile (GSTIN / address / bank), same fill-missing rule as the backend BR-11 suite.
 * Returns what was inserted, for the report.
 */
let triggerNow: 'DISPATCH' | 'DELIVERY' = 'DISPATCH';
/** The BR-11 invoice trigger in force (read by ensureProductInvoicingConfig). */
export const invoiceTrigger = () => triggerNow;

export async function ensureProductInvoicingConfig(team: Team): Promise<string[]> {
  const co = await companyId();
  const done: string[] = [];
  const ins = await sql(
    `INSERT INTO br11_company_policies(company_id,invoice_trigger,requires_full_payment_for_closure,advance_policy,note,updated_by_id)
     VALUES ($1,'DISPATCH',false,'NONE',$2,$3) ON CONFLICT (company_id) DO NOTHING RETURNING company_id`,
    [co, `Flow ${RUN}: client-confirmed values (seed skipped: no SYSTEM_ADMIN at seed time)`, team.admin.id]);
  if (ins.length) done.push('br11_company_policies row INSERTED (DISPATCH / no full payment / advance NONE)');
  const pol = (await sql<{ invoice_trigger: string; advance_policy: string; note: string | null }>(
    `SELECT invoice_trigger, advance_policy, note FROM br11_company_policies WHERE company_id=$1`, [co]))[0];
  // Never overwritten. The flow follows whatever trigger is set (DISPATCH = client-confirmed; DELIVERY needs a POD first).
  expect(pol.advance_policy, 'BR-11 advance policy').toBe('NONE');
  expect(['DISPATCH', 'DELIVERY'], `BR-11 invoice trigger ${pol.invoice_trigger}`).toContain(pol.invoice_trigger);
  if (!ins.length && pol.invoice_trigger !== 'DISPATCH') {
    done.push(`br11_company_policies already set by someone else to ${pol.invoice_trigger} (client-confirmed value is DISPATCH; `
      + `note: "${pol.note ?? ''}") — left untouched; the flow records a POD before invoicing`);
  }
  triggerNow = pol.invoice_trigger as 'DISPATCH' | 'DELIVERY';

  const prof = await apiAs<Record<string, string | null>>(team.finance, 'GET', '/br08/entity-profile');
  const patch: Record<string, string> = {};
  if (!prof.gstin) patch.gstin = '29AAACB0000B1Z5';
  if (!prof.registered_address) patch.registered_address = 'Flow test registered address, Bengaluru';
  if (!prof.bank_name) patch.bank_name = 'Flow Test Bank';
  if (!prof.bank_account_no) patch.bank_account_no = '000111222333';
  if (!prof.bank_ifsc) patch.bank_ifsc = 'HDFC0000001';
  if (Object.keys(patch).length) {
    try {
      await apiAs(team.admin, 'PUT', '/br08/entity-profile', patch);
      done.push(`BR-08 entity profile: filled missing ${Object.keys(patch).join(', ')}`);
    } catch (e) {
      // another flow filled it concurrently (GSTIN freezes once a BR-08 document exists): accept if it is now complete
      const again = await apiAs<Record<string, string | null>>(team.finance, 'GET', '/br08/entity-profile');
      if (!again.gstin || !again.registered_address || !again.bank_account_no) throw e;
    }
  }
  return done;
}

/** Kit LookupPicker: open the combobox by its label, type, pick the one option matching `option` (list is portalled). */
export async function pickOption(scope: Locator | Page, page: Page, label: string | RegExp, search: string, option: string | RegExp) {
  const box = scope.getByRole('combobox', { name: label, exact: typeof label === 'string' });
  await box.click();
  await box.fill(search);
  const opt = page.getByRole('option').filter({ hasText: option });
  await expect(opt, `option ${option} in ${label}`).toHaveCount(1);
  await opt.click();
}

/** Chooses an option of a themed Select (the kit's dropdown; no native <select>): by its text, or by index. */
export async function chooseOption(scope: Locator | Page, page: Page, label: string, option: string | RegExp | { index: number }) {
  const box = scope.getByRole('combobox', { name: label, exact: true });
  await box.click();
  const list = page.getByRole('listbox');
  await expect(list, `options of ${label}`).toBeVisible();
  const opt = typeof option === 'object' && 'index' in option
    ? list.getByRole('option').nth(option.index)
    : list.getByRole('option').filter({ hasText: option });
  await expect(opt, `option ${String(typeof option === 'object' && 'index' in option ? option.index : option)} in ${label}`).toHaveCount(1);
  await opt.click();
  await expect(list).toHaveCount(0);
}

/** Puts a tiny PNG into a (hidden) file input and waits for the write it triggers (POST /uploads, then any follow-up). */
export async function attachPng(page: Page, input: Locator, name: string, waitFor: RegExp = /\/api\/uploads$/) {
  const done = page.waitForResponse((r) => waitFor.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await input.setInputFiles({ name, mimeType: 'image/png', buffer: PNG });
  const r = await done;
  expect(r.status(), `${name} upload -> ${r.url()}`).toBeLessThan(400);
}

/** The value cell next to a TaxTotals label (FI1 / FI2: label <p> followed by the amount <p>). */
export const totalOf = (page: Page, label: string | RegExp) =>
  page.getByText(label, { exact: typeof label === 'string' }).locator('xpath=following-sibling::p[1]');

/** A connective SQL / config fact the report needs. */
export function note(type: 'gap' | 'config' | 'bug', description: string) {
  test.info().annotations.push({ type, description });
}
