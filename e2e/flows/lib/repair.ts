// Helpers for flow 01 (service / repair job). Seed rows are this run's only (suffixed with RUN); UI helpers drive the kit
// components the repair screens use (LookupPicker combobox, paginated tables).
import { expect, type Locator, type Page } from '@playwright/test';
import { RUN, apiAs, companyId, sql, type User } from '../fx';

/** A valid 1x1 PNG (photo gates only check that a photo exists). */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const photo = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG_1X1 });

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** An APPROVED assembly of this run (BR-01 assemblies have no create API: same SQL as brightech-jms test/helpers). */
export async function createAssembly(label: string) {
  return (await sql<{ id: string; assembly_name: string }>(
    `INSERT INTO assemblies(assembly_code,assembly_name,status) VALUES ($1,$2,'APPROVED') RETURNING id, assembly_name`,
    [`FL-ASM-${label}-${RUN}`, `Flow Drive ${label} ${RUN}`]))[0];
}

/** A custody (rack) location of this run for the BR-02 group expansion (no create API). */
export async function createCustodyLocation(label: string) {
  return (await sql<{ id: string; location_name: string }>(
    `INSERT INTO custody_locations(company_id,location_code,location_name) VALUES ($1,$2,$3) RETURNING id, location_name`,
    [await companyId(), `FL-RACK-${label}-${RUN}`, `Flow Rack ${label} ${RUN}`]))[0];
}

/** An APPROVED stock item through the Masters API + its synced BR-03 catalog bridge row. */
export async function createApprovedItem(u: User, label: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = '020202' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    let item: { id: string; item_code: string };
    try {
      item = await apiAs(u, 'POST', '/masters/items', {
        item_code: code, record_type: 'COMPONENT', standard_name: `Flow ${label} ${RUN}`, cc: '02', ss: '02', tt: '02',
        base_uom: 'NOS', use_case: 'flow test', stock_flag: 'STOCK', duplicate_review_note: `flow run ${RUN}`,
      });
    } catch (e) {
      if (/duplicate|unique/i.test(String(e))) continue;
      throw e;
    }
    await apiAs(u, 'POST', `/masters/items/${item.id}/approve`);
    const bridge = (await sql<{ id: string; approval_status: string }>(
      `SELECT id, approval_status FROM br03_item_catalog_bridge WHERE br01_item_id=$1`, [item.id]))[0];
    if (bridge?.approval_status !== 'APPROVED') throw new Error(`item ${item.id}: bridge row ${bridge?.approval_status ?? 'missing'}`);
    return { id: item.id, code: item.item_code ?? code, bridgeId: bridge.id };
  }
  throw new Error('could not allocate a unique item code');
}

/**
 * BR-08 needs the company invoicing profile (GSTIN, address, bank). Fills ONLY the fields that are still empty (same rule
 * as brightech-jms test/flow.e2e-spec.ts) — a value the client config seed set is never overwritten. Returns what it set.
 */
export async function fillMissingInvoicingProfile(admin: User): Promise<string[]> {
  const prof = await apiAs<Record<string, string | null>>(admin, 'GET', '/br08/entity-profile');
  const patch: Record<string, string> = {};
  if (!prof.gstin) patch.gstin = '29AAACB0000B1Z5';
  if (!prof.registered_address) patch.registered_address = 'Flow test address, Bengaluru';
  if (!prof.bank_name) patch.bank_name = 'Flow Test Bank';
  if (!prof.bank_account_no) patch.bank_account_no = '000111222333';
  if (!prof.bank_ifsc) patch.bank_ifsc = 'HDFC0000001';
  if (Object.keys(patch).length) await apiAs(admin, 'PUT', '/br08/entity-profile', patch);
  return Object.keys(patch);
}

/** Kit LookupPicker: open the combobox by its label, type, click the option. */
export async function pickLookup(page: Page, scope: Locator | Page, label: RegExp, search: string, option: string) {
  const box = scope.getByRole('combobox', { name: label });
  await box.click();
  await box.fill(search);
  await page.getByRole('option', { name: new RegExp(esc(option)) }).first().click();
  await expect(box).toHaveValue(option);
}

/** A table row (kit TR) holding `text`, paging forward through the kit Pagination until it shows. */
export async function rowPaged(page: Page, text: string, pages = 20): Promise<Locator> {
  for (let i = 0; i < pages; i++) {
    const hit = page.getByText(text, { exact: true });
    try {
      await expect(hit.first()).toBeVisible({ timeout: 5_000 });
      return hit.first();
    } catch {
      const next = page.getByRole('button', { name: 'Next page' });
      if (!(await next.count()) || await next.isDisabled()) break;
      await next.click();
    }
  }
  throw new Error(`"${text}" is not on any page of the list`);
}

/** The value cell next to a totals label (TaxTotals: <p>label</p><p>value</p>). */
export const totalValue = (page: Page, label: string | RegExp) =>
  page.getByText(label, { exact: typeof label === 'string' }).locator('xpath=following-sibling::p[1]');

/**
 * Drops API errors that are a screen's documented "none yet" answer, not a failure (e.g. the engineer job screens read
 * GET /jobs/:id/inspection-report through orNull(): 404 = no report yet, nothing is shown to the user). Call at the END
 * of a step body; only exact matches of `re` are dropped, every other error still fails the step.
 */
export function dropBenign(panel: { errors: string[] }, re: RegExp) {
  for (let i = panel.errors.length - 1; i >= 0; i--) if (re.test(panel.errors[i])) panel.errors.splice(i, 1);
}
