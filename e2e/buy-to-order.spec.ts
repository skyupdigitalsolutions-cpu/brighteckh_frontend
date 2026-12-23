// Client-demo feedback (backend migrations 053-055, 23 Dec 2026):
// - A1 Sales "New enquiry": a line with no catalogue item is a NEW PART (part number + make fields).
// - B Purchase Sales & Supply › Enquiries (/p/supply/enquiries, first sub-tab): list + per-enquiry sourcing page (lines, supplier
//   enquiry, comparison, customer quote).
// - C1 Assign engineer: exactly two tabs "Internal engineers" / "External engineers"; Stock › External engineers master.
// - C2 Sales read-only job page /s/jobs/:id (inspection alert target).
// Read-only on the shared staging data: drawers are opened, never submitted (writes are covered by test/buy-to-order.e2e-spec.ts in
// brightech-jms). Sections that need data are skipped when the demo company has none. Logins: e2e/support.ts.
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

test.describe('buy-to-order sourcing + external engineers', () => {
  test('Sales: New enquiry offers a new part (part number + make) when no catalogue item is picked', async ({ page }) => {
    const errors = await openAs(page, 'SALES', '/s/enquiries');
    await expectHealthy(page, errors);
    await page.getByRole('button', { name: 'New enquiry' }).click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'New enquiry' }) });
    await d.getByRole('button', { name: 'Add line' }).click();
    await expect(d.getByLabel('Part number (new part)')).toBeVisible();
    await expect(d.getByLabel('Make (new part)')).toBeVisible();
    await expect(d.getByText(/type a new part \(part number, make, description\)/)).toBeVisible();
  });

  test('Purchase: Enquiries sub-tab first, list, sourcing page with its four steps', async ({ page, request }) => {
    const s = await apiLogin(request, 'PURCHASE');
    const auth = { Authorization: `Bearer ${s.access_token}` };
    const list = await (await request.get(`${API}/api/sales-sourcing/enquiries?page_size=5`, { headers: auth })).json() as { rows: { id: string; enquiry_number: string }[] };

    const errors = await openAs(page, 'PURCHASE', '/p/supply/enquiries');
    await expectHealthy(page, errors);
    const tabs = page.getByRole('navigation', { name: 'Sales & Supply' });
    const labels = (await tabs.getByRole('link').allInnerTexts()).map((t) => t.replace(/\d+/g, '').trim());
    expect(labels.slice(0, 2)).toEqual(['Enquiries', 'Quotes to price']);
    await expect(page.getByRole('radiogroup', { name: 'Stage' }).getByRole('radio', { name: /^Send to suppliers/ })).toBeVisible();

    if (!list.rows.length) return;
    const row = list.rows[0];
    await page.goto(`/p/supply/enquiries/${row.id}`);
    await expectHealthy(page, errors);
    await expect(page.getByRole('heading', { name: row.enquiry_number })).toBeVisible();
    for (const h of ['1 · What the customer asked for', '2 · Supplier enquiry', '3 · Supplier comparison', '4 · Customer quote']) {
      await expect(page.getByRole('heading', { name: h })).toBeVisible();
    }
    // Sales never reaches the sourcing page data
    const salesS = await apiLogin(request, 'SALES');
    const r = await request.get(`${API}/api/sales-sourcing/enquiries/${row.id}`, { headers: { Authorization: `Bearer ${salesS.access_token}` } });
    expect(r.status()).toBe(403);
  });

  test('Purchase: Stock › External engineers + the assign drawer has Internal / External tabs', async ({ page, request }) => {
    const errors = await openAs(page, 'PURCHASE', '/p/stock/external-engineers');
    await expectHealthy(page, errors);
    await expect(page.getByRole('navigation', { name: 'Stock sections' }).getByRole('link', { name: 'External engineers' })).toBeVisible();
    await page.getByRole('button', { name: 'New external engineer' }).click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'New external engineer' }) });
    await expect(d.getByLabel('Mobile', { exact: true })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Add engineer' })).toBeDisabled();
    await d.getByRole('button', { name: 'Cancel' }).click();

    // an open job the drawer can be opened on
    const s = await apiLogin(request, 'PURCHASE');
    const jobs = await (await request.get(`${API}/api/jobs?status=JOB_CREATED,AWAITING_ASSIGNMENT,ASSIGNED,ACCEPTED,INSPECTION&page_size=1`,
      { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as { rows: { id: string }[] };
    if (!jobs.rows.length) return;
    await page.goto(`/p/jobs/${jobs.rows[0].id}/overview`);
    await expectHealthy(page, errors);
    await page.getByRole('button', { name: /^(Re)?[Aa]ssign engineer$/ }).first().click();
    const tl = page.getByRole('tablist', { name: 'Engineer type' });
    await expect(tl.getByRole('tab')).toHaveText(['Internal engineers', 'External engineers']);
    await expect(tl.getByRole('tab', { name: 'Internal engineers' })).toHaveAttribute('aria-selected', 'true');
    await tl.getByRole('tab', { name: 'External engineers' }).click();
    await expect(page.getByLabel('Expected return')).toBeVisible();
    await expect(page.getByLabel('Agreed cost (₹)')).toBeVisible();
  });

  test('Sales: read-only job page opens (inspection alert target)', async ({ page, request }) => {
    const s = await apiLogin(request, 'PURCHASE');
    const jobs = await (await request.get(`${API}/api/jobs?page_size=1`, { headers: { Authorization: `Bearer ${s.access_token}` } })).json() as { rows: { id: string; job_number: string }[] };
    test.skip(!jobs.rows.length, 'no jobs in the demo company');
    const errors = await openAs(page, 'SALES', `/s/jobs/${jobs.rows[0].id}`);
    await expectHealthy(page, errors);
    await expect(page.getByRole('heading', { name: jobs.rows[0].job_number })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Inspection report' })).toBeVisible();
    await expect(page.getByText('For your information')).toBeVisible();
  });
});
