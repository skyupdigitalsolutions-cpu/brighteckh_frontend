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
  /** Fields that must NOT be on the form (removed on purpose), neither marked required nor listed under "Still needed". */
  absent?: string[];
};

export const CASES: Case[] = [
  // (Login is not here: "Sign in" is never disabled — see the dedicated test at the end.)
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
  // Master data (036)
  { role: 'SALES', path: '/s/customers', open: 'New customer', submit: 'Save customer', required: ['Customer name', 'Mobile'], absent: ['Duplicate review note'] },
  { role: 'PURCHASE', path: '/p/stock/suppliers', open: 'New supplier', submit: 'Save supplier', required: ['Legal name', 'Mobile'], absent: ['Duplicate review note'] },
  { role: 'PURCHASE', path: '/p/stock/equipment', open: 'New equipment model', submit: 'Save model', required: ['Equipment model name', 'Repairable', 'Saleable', 'Duplicate review note'], prefilled: ['Repairable', 'Saleable'] },
  { role: 'PURCHASE', path: '/p/stock/items', open: 'New item', submit: 'Save draft', required: ['Standard name', 'Class (CC / SS / TT)', 'Record type', 'Base UOM', 'Use case', 'Stock flag'], prefilled: ['Base UOM'], absent: ['Duplicate review note'] },
  { role: 'PURCHASE', path: '/p/stock/assemblies', open: 'New assembly', submit: 'Save draft', required: ['Standard name', 'Class (CC / SS / TT)', 'Assembly type', 'Core function', 'BOM status', 'Repairable', 'Saleable', 'Duplicate review note'] },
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
    for (const a of c.absent ?? []) {
      expect(labels, `"${a}" should not be required`).not.toContain(a);
      expect(text, `"Still needed" should not list ${a}`).not.toContain(a);
      await expect(scope.getByLabel(a, { exact: true }), `"${a}" should not be on the form`).toHaveCount(0);
    }
  });
}

// B-140 (28 Dec 2026): the typed duplicate review note is gone; the automatic duplicate check replaces it. Name + mobile is
// enough to save, the request carries no note, and a duplicate the server finds (409 DUPLICATE) still blocks the save.
// The save itself is answered here (no customer is created); the real 409 is covered by brightech-jms test/master-data.
test('SALES · New customer: name + mobile is enough, no note is sent, a duplicate still blocks the save', async ({ page }) => {
  let posted: Record<string, unknown> | null = null;
  await page.route('**/api/customers', (r) => {
    if (r.request().method() !== 'POST') return r.continue();
    posted = r.request().postDataJSON();
    return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({
      statusCode: 409, error: 'DUPLICATE', duplicates: [],
      message: 'This phone number is already registered to customer CUST-BLR-000001 (Acme Industrial). Use that customer instead of creating a duplicate.' }) });
  });
  await openAs(page, 'SALES', '/s/customers');
  await page.getByRole('button', { name: 'New customer', exact: true }).first().click();
  const d = page.getByRole('dialog').first();
  const save = d.getByRole('button', { name: 'Save customer', exact: true });
  await expect(save).toBeDisabled();
  await d.getByLabel('Customer name', { exact: true }).fill(`Mandatory check ${Date.now()}`);
  await d.getByLabel('Mobile', { exact: true }).fill('9876501234');
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => posted).not.toBeNull();
  expect(posted).not.toHaveProperty('duplicate_review_note');
  await expect(d.getByText(/already registered to customer CUST-BLR-000001/)).toBeVisible();
  await expect(d).toBeVisible();   // not closed: nothing was saved
});

// Same rule for suppliers (B-140): Legal name + mobile is enough, no note is sent, a duplicate GSTIN / name answer still blocks.
test('PURCHASE · New supplier: legal name + mobile is enough, no note is sent, a duplicate still blocks the save', async ({ page }) => {
  let posted: Record<string, unknown> | null = null;
  await page.route('**/api/suppliers', (r) => {
    if (r.request().method() !== 'POST') return r.continue();
    posted = r.request().postDataJSON();
    return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({
      statusCode: 409, error: 'DUPLICATE', duplicates: [],
      message: 'This GSTIN is already registered to supplier SUP-00001 (Volt Components). Use that supplier instead of creating a duplicate.' }) });
  });
  await openAs(page, 'PURCHASE', '/p/stock/suppliers');
  await page.getByRole('button', { name: 'New supplier', exact: true }).first().click();
  const d = page.getByRole('dialog').first();
  const save = d.getByRole('button', { name: 'Save supplier', exact: true });
  await expect(save).toBeDisabled();
  await expect(d.getByLabel('Duplicate review note', { exact: true })).toHaveCount(0);
  await d.getByLabel('Legal name', { exact: true }).fill(`Mandatory supplier ${Date.now()}`);
  await d.getByLabel('Mobile', { exact: true }).fill('9876501235');
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(() => posted).not.toBeNull();
  expect(posted).not.toHaveProperty('duplicate_review_note');
  await expect(d.getByText(/already registered to supplier SUP-00001/)).toBeVisible();
  await expect(d).toBeVisible();
});

// Login: the first screen everyone sees must never look broken. Browser autofill can keep the saved password away from the
// page (no input event) until the user interacts, so "Sign in" is NEVER disabled; submit reads the inputs' real values.
test('signed out · /login: Sign in is never disabled; empty submit shows the fields; autofilled values are sent', async ({ page }) => {
  const posted: { login_id?: string; password?: string }[] = [];
  await page.route('**/api/**', (r) => {
    if (r.request().method() === 'GET') return r.continue();
    if (r.request().url().endsWith('/api/auth/login')) posted.push(r.request().postDataJSON());
    return r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ statusCode: 401, message: 'Unauthorized' }) });
  });
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const form = page.locator('form');
  const signIn = form.getByRole('button', { name: 'Sign in', exact: true });

  // fresh page: enabled, both fields marked required, nothing nagging yet
  await expect(signIn).toBeEnabled();
  expect(await requiredLabels(form)).toEqual(expect.arrayContaining(['Login ID', 'Password']));
  await expect(page.getByLabel('Login ID')).toHaveAttribute('aria-required', 'true');
  await expect(form.getByTestId('missing-fields')).toHaveCount(0);

  // genuinely empty: nothing is sent; inline errors + "Still needed"; focus on the first empty field
  await signIn.click();
  await expect(form.getByText('Enter your login ID')).toBeVisible();
  await expect(form.getByText('Enter your password')).toBeVisible();
  await expect(form.getByTestId('missing-fields')).toContainText('Login ID');
  await expect(form.getByTestId('missing-fields')).toContainText('Password');
  await expect(page.getByLabel('Login ID')).toBeFocused();
  expect(posted).toHaveLength(0);

  // autofill: values land in the DOM with NO input / change event (React state still empty) — Sign in still sends them
  await page.evaluate(() => {
    (document.getElementById('login-id') as HTMLInputElement).value = 'AUTOFILL-ID';
    (document.getElementById('password') as HTMLInputElement).value = 'autofilled-secret';
  });
  await expect(signIn).toBeEnabled();
  await signIn.click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toEqual({ login_id: 'AUTOFILL-ID', password: 'autofilled-secret' });
  await expect(form.getByText('Login ID or password is incorrect.')).toBeVisible();
  await expect(form.getByTestId('missing-fields')).toHaveCount(0);
});
