// Client-demo feedback (backend migrations 053-055, 23 Dec 2026):
// - A1 Sales "New enquiry": each line is "From catalogue" or "New part (not in catalogue)" (part number + make + description);
//   one real enquiry is saved (catalogue line + new part) and Purchase sees the new part flagged. Phone layout checked.
// - B Purchase Sales & Supply › Enquiries (/p/supply/enquiries, first sub-tab): list + per-enquiry sourcing page (lines, supplier
//   enquiry, comparison, customer quote).
// - C1 Assign engineer: exactly two tabs "Internal engineers" / "External engineers"; Stock › External engineers master.
// - C2 Sales read-only job page /s/jobs/:id (inspection alert target).
// Otherwise read-only on the shared staging data: drawers are opened, never submitted (writes are covered by test/buy-to-order.e2e-spec.ts in
// brightech-jms). Sections that need data are skipped when the demo company has none. Logins: e2e/support.ts.
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

test.describe('buy-to-order sourcing + external engineers', () => {
  // Writes ONE real enquiry on staging (an approved customer + an approved item that already exist): one catalogue line and one
  // brand-new part (part number typed, no item). Checks the request, the Sales detail page and that Purchase sees the part flagged.
  test('Sales: enquiry with a catalogue line + a typed new part saves both; Purchase sees the new part flagged to link', async ({ page, request, browser }) => {
    const pur = await apiLogin(request, 'PURCHASE');
    const pAuth = { Authorization: `Bearer ${pur.access_token}` };
    const custs = await (await request.get(`${API}/api/lookups/customers?status=APPROVED&page_size=1`, { headers: pAuth })).json() as { rows: { id: string; customer_name: string }[] };
    // the catalogue picker offers APPROVED + ACTIVE items (staging holds ACTIVE ones)
    type ItemRow = { id: string; item_code: string; standard_name: string };
    const items = (await Promise.all(['APPROVED', 'ACTIVE'].map(async (st) =>
      await (await request.get(`${API}/api/masters/items?status=${st}`, { headers: pAuth })).json() as ItemRow[]))).flat();
    test.skip(!custs.rows.length || !items.length, 'needs an approved customer and an approved / active item');
    const cust = custs.rows[0];
    const item = items[0];
    const tag = `E2E${Date.now().toString(36).toUpperCase()}`;
    const partNo = `6SL-${tag}`;

    const errors = await openAs(page, 'SALES', '/s/enquiries');
    await expectHealthy(page, errors);
    await page.getByRole('button', { name: 'New enquiry' }).click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'New enquiry' }) });

    // empty state + required customer / channel / details
    await expect(d.getByText('No lines yet')).toBeVisible();
    const box = d.getByRole('combobox', { name: 'Customer', exact: true });
    await box.click(); await box.fill(cust.customer_name.slice(0, 20));
    await page.getByRole('option').filter({ hasText: cust.customer_name }).first().click();
    await d.getByRole('radio', { name: 'EMAIL' }).click();
    await d.getByLabel('Enquiry details', { exact: true }).fill(`Line editor check ${tag}`);

    // line 1: from the catalogue (default tab)
    await d.getByRole('button', { name: 'Add the first line' }).click();
    const tabs = d.getByRole('tablist', { name: 'Line type' });
    await expect(tabs.getByRole('tab')).toHaveText(['From catalogue', 'New part (not in catalogue)']);
    await expect(tabs.getByRole('tab', { name: 'From catalogue' })).toHaveAttribute('aria-selected', 'true');
    const itemBox = d.getByRole('combobox', { name: 'Catalogue item', exact: true });
    await itemBox.click(); await itemBox.fill(item.item_code);
    await page.getByRole('option').filter({ hasText: item.item_code }).first().click();
    await d.getByLabel('Qty', { exact: true }).fill('2');
    await d.getByRole('button', { name: 'Add line', exact: true }).click();
    await expect(d.getByTestId('enquiry-line')).toHaveCount(1);
    await expect(d.getByTestId('enquiry-line').first()).toContainText(item.item_code);

    // line 2: brand-new part, typed (no catalogue item)
    await d.getByRole('button', { name: 'Add line', exact: true }).click();
    await d.getByRole('tab', { name: 'New part (not in catalogue)' }).click();
    await expect(d.getByRole('combobox', { name: 'Catalogue item', exact: true })).toHaveCount(0);
    await d.getByLabel('Part number', { exact: true }).fill(partNo);
    await d.getByLabel('Make / manufacturer', { exact: true }).fill('Siemens');
    await d.getByLabel('Description', { exact: true }).fill(`Power module 7.5 kW ${tag}`);
    await d.getByLabel('Qty', { exact: true }).fill('1');
    await d.getByRole('button', { name: 'Add line', exact: true }).click();
    const rows = d.getByTestId('enquiry-line');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1).getByText('New part', { exact: true })).toBeVisible();
    await expect(rows.nth(1)).toContainText(`Part no. ${partNo}`);
    await expect(rows.first().getByText('New part', { exact: true })).toHaveCount(0);
    await expect(d.getByRole('button', { name: 'Remove line 2' })).toBeVisible();

    const req = page.waitForRequest((r) => r.url().endsWith('/api/sales-enquiries') && r.method() === 'POST');
    const res = page.waitForResponse((r) => r.url().endsWith('/api/sales-enquiries') && r.request().method() === 'POST');
    await d.getByRole('button', { name: 'Save enquiry' }).click();
    const body = (await req).postDataJSON() as { lines: Record<string, unknown>[] };
    expect(body.lines).toHaveLength(2);
    expect(body.lines[0]).toMatchObject({ item_id: item.id, requested_qty: 2 });
    expect(body.lines[0].part_number).toBeUndefined();
    expect(body.lines[1]).toMatchObject({ part_number: partNo, manufacturer: 'Siemens', requested_qty: 1, product_description: `Power module 7.5 kW ${tag}` });
    expect(body.lines[1].item_id).toBeUndefined();
    const saved = await (await res).json() as { id: string };
    expect((await res).status()).toBe(201);

    // Sales detail page shows both lines, the new part with its status
    await expect(page).toHaveURL(new RegExp(`/s/enquiries/${saved.id}$`));
    await expect(page.getByText(partNo).first()).toBeVisible();
    await expect(page.getByText(/New part · Purchase is adding it to the catalogue/)).toBeVisible();

    // Purchase sees the new part flagged for linking (API + its sourcing page)
    const det = await (await request.get(`${API}/api/sales-sourcing/enquiries/${saved.id}`, { headers: pAuth })).json() as {
      stage: string; lines: { line_no: number; provisional: boolean; part_number: string | null; item_id: string | null }[];
    };
    expect(det.stage).toBe('NEW_PARTS');
    const byNo = Object.fromEntries(det.lines.map((l) => [l.line_no, l]));
    expect(byNo[1]).toMatchObject({ provisional: false, item_id: item.id });
    expect(byNo[2]).toMatchObject({ provisional: true, part_number: partNo, item_id: null });
    // Purchase in its own browser context (the Sales session above would redirect /p to the Sales home)
    const ctx = await browser.newContext();
    try {
      const pPage = await ctx.newPage();
      const perr = await openAs(pPage, 'PURCHASE', `/p/supply/enquiries/${saved.id}`);
      await expectHealthy(pPage, perr);
      await expect(pPage.getByText(partNo).first()).toBeVisible();
      await expect(pPage.getByRole('button', { name: 'Link item' })).toHaveCount(1);
    } finally { await ctx.close(); }
  });

  test('Sales: line editor works on a phone (single column, reachable buttons, no sideways scroll)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await openAs(page, 'SALES', '/s/enquiries');
    await expectHealthy(page, errors, { mobile: true });
    await page.getByRole('button', { name: 'New enquiry' }).click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'New enquiry' }) });
    await d.getByRole('button', { name: 'Add the first line' }).click();
    await d.getByRole('tab', { name: 'New part (not in catalogue)' }).click();
    const part = d.getByLabel('Part number', { exact: true });
    const make = d.getByLabel('Make / manufacturer', { exact: true });
    const [pb, mb] = [await part.boundingBox(), await make.boundingBox()];
    expect(mb!.y).toBeGreaterThan(pb!.y + pb!.height - 1);     // stacked, not side by side
    await d.getByLabel('Description', { exact: true }).fill('Relay 24 V');
    await d.getByLabel('Qty', { exact: true }).fill('3');
    const add = d.getByRole('button', { name: 'Add line', exact: true });
    await add.scrollIntoViewIfNeeded();
    await expect(add).toBeInViewport();
    await add.click();
    await expect(d.getByTestId('enquiry-line')).toHaveCount(1);
    await expect(d.getByRole('button', { name: 'Remove line 1' })).toBeVisible();
    const overflow = await d.evaluate((el) => Array.from(el.querySelectorAll('*')).some((n) => (n as HTMLElement).scrollWidth > (n as HTMLElement).clientWidth + 1
      && getComputedStyle(n).overflowX !== 'visible' && getComputedStyle(n).overflowX !== 'hidden' && getComputedStyle(n).overflowX !== 'clip'));
    expect(overflow).toBe(false);
    const dw = await d.boundingBox();
    expect(dw!.width).toBeLessThanOrEqual(390);
    await d.getByRole('button', { name: 'Remove line 1' }).click();
    await expect(d.getByText('No lines yet')).toBeVisible();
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
