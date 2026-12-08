// Mandatory fields (both verticals): every create / submit form marks its basic mandatory fields up front, keeps submit
// DISABLED while one is empty, and lists the missing ones ("Still needed: …"). The backend side is covered by the
// brightech-jms jest specs test/mandatory-*.e2e-spec.ts (a missing field is refused with "<Field> is required.").
// Read-only: forms are opened empty and never submitted; every non-GET API call is aborted anyway.
// Only forms that open from a list page are here (the rest need a specific record); the full catalogue of fields per
// process is MANDATORY_FIELDS.md in brightech-jms.
import { expect, test, type Locator } from '@playwright/test';
import { openAs } from './role-smoke';
import type { DEMO_LOGINS } from './support';

type Case = {
  /** null = signed out (the login page). */
  role: keyof typeof DEMO_LOGINS | null;
  path: string;
  /** Button (accessible name) that opens the form; omitted = the form is on the page itself. */
  open?: string;
  /** Submit button (accessible name). */
  submit: string;
  /** Labels (text, without the asterisk) that must be marked required while the form is empty. */
  required: string[];
  /** Required fields the form pre-fills (e.g. a date defaulting to now): marked, but not listed as missing. */
  prefilled?: string[];
};

export const CASES: Case[] = [
  // Signed out
  { role: null, path: '/login', submit: 'Sign in', required: ['Login ID', 'Password'] },
  // Service / repair (Purchase)
  { role: 'PURCHASE', path: '/p/inward', open: 'Create JIN', submit: 'Save & add equipment', required: ['Customer', 'Received at', 'Channel', 'Customer DC no.'], prefilled: ['Received at'] },
  { role: 'PURCHASE', path: '/p/sourcing', open: 'New RFQ', submit: 'Open job sourcing', required: ['Job'] },
  { role: 'PURCHASE', path: '/p/quotes', open: 'New quote', submit: 'Open job quote', required: ['Job'] },
  // Sales & supply
  { role: 'SALES', path: '/s/enquiries', open: 'New enquiry', submit: 'Save enquiry', required: ['Customer', 'Channel', 'Enquiry details'] },
  { role: 'PURCHASE', path: '/p/supply/quotes', open: 'Start quote', submit: 'Start quote', required: ['Enquiry', 'Valid until'] },
  { role: 'PURCHASE', path: '/p/supply/outwards', open: 'New outward', submit: 'Create draft outward', required: ['Customer / order'] },
  // Returns
  { role: 'SALES', path: '/s/returns', open: 'Register return', submit: 'Register return', required: ['Original sales order'] },
  { role: 'PURCHASE', path: '/p/returns/supplier', open: 'Register supplier return', submit: 'Register', required: ['Purchase order'] },
  // Admin
  { role: 'SYSTEM_ADMIN', path: '/a/settings/calendar', open: 'Add holiday', submit: 'Add holiday', required: ['Date', 'Holiday name'] },
  { role: 'SYSTEM_ADMIN', path: '/a', open: 'New binding', submit: 'Create binding', required: ['Employee', 'MIS role'] },
  { role: 'SYSTEM_ADMIN', path: '/a/grants', open: 'New grant', submit: 'Create grant', required: ['Employee', 'Report', 'Action', 'Data-owner company'], prefilled: ['Action', 'Data-owner company'] },
];

/** The label text next to every required-field asterisk (RequiredLabel's [data-required-mark]) inside the scope. */
async function requiredLabels(scope: Locator): Promise<string[]> {
  return scope.locator('[data-required-mark]').evaluateAll((els) => els.map((el) =>
    (el.parentElement?.textContent ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim()));
}

for (const c of CASES) {
  test(`${c.role ?? 'signed out'} · ${c.open ?? c.path}: submit blocked until ${c.required.join(', ')}`, async ({ page }) => {
    await page.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort('blockedbyclient')));
    if (c.role) await openAs(page, c.role, c.path);
    else await page.goto(c.path, { waitUntil: 'domcontentloaded' });
    let scope = page.locator('body');
    if (c.open) {
      await page.getByRole('button', { name: c.open, exact: true }).first().click();
      scope = page.getByRole('dialog').first();
      await expect(scope).toBeVisible();
    }
    const submit = scope.getByRole('button', { name: c.submit, exact: true }).last();
    await expect(submit).toBeVisible();
    await expect(submit, 'submit must stay disabled while mandatory fields are empty').toBeDisabled();

    const labels = await requiredLabels(scope);
    for (const r of c.required) expect(labels, `"${r}" should be marked required`).toContain(r);

    const missing = scope.getByTestId('missing-fields');
    await expect(missing).toBeVisible();
    const text = (await missing.innerText()).replace(/\s+/g, ' ');
    for (const r of c.required.filter((x) => !c.prefilled?.includes(x))) expect(text, `"Still needed" should list ${r}`).toContain(r);
  });
}
