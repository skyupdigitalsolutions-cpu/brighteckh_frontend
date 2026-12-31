// Live bug 31 Dec 2026 (JOB-BLR-001155): Job › Assign engineer › "External engineers" showed only Reason — the picker, Expected
// return date and Agreed cost were squeezed out of a clipped body. Now: picker (GET /external-engineers, searchable, name + code /
// mobile) first, every field reachable on a short screen (the body scrolls, footer pinned), and an empty master shows a link to add one.
import { expect, test, type Page } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

const ENG = {
  id: '00000000-0000-4000-8000-0000000000f1', engineer_code: 'XENG-BLR-0099', full_name: 'Ravi External', mobile: '9876500099', email: null,
  vendor_id: '00000000-0000-4000-8000-0000000000f2', vendor_name: 'UI Vendor', vendor_code: 'SUP-UI', vendor_ok: true, skills: 'Drives',
  is_active: true, open_jobs: 0, created_at: '2026-12-31T05:00:00Z', created_by_name: 'Purchase',
};

async function openJob(request: import('@playwright/test').APIRequestContext) {
  const s = await apiLogin(request, 'PURCHASE');
  const r = await request.get(`${API}/api/jobs?page_size=50`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  const rows = ((await r.json()) as { rows: { id: string; status: string }[] }).rows;
  return rows.find((j) => !['CLOSED', 'CANCELLED', 'ON_HOLD', 'OUTSOURCED'].includes(j.status)) ?? null;
}

async function openExternalTab(page: Page, jobId: string) {
  await page.route(`**/api/jobs/${jobId}/outsourcing`, (r) => r.fulfill({ json: { rows: [], outsource_blocker: null, money_visible: true, authorised: true } }));
  const errors = await openAs(page, 'PURCHASE', `/p/jobs/${jobId}`);
  await expectHealthy(page, errors);
  await page.getByRole('button', { name: /^(Reassign|Assign) engineer$/ }).last().click();
  const d = page.getByRole('dialog');
  await d.getByRole('tab', { name: 'External engineers' }).click();
  return d;
}

test.describe('assign drawer › External engineers', () => {
  test('picker from the master + reason + return date + cost, all reachable on a short screen; picking enables Send', async ({ page, request }) => {
    const job = await openJob(request);
    test.skip(!job, 'no open job in the demo company');
    await page.setViewportSize({ width: 1280, height: 620 });
    let asked = false;
    await page.route('**/api/external-engineers?**', (r) => { asked = true; return r.fulfill({ json: { rows: [ENG], total: 1, page: 1, page_size: 50 } }); });
    const d = await openExternalTab(page, job!.id);
    const box = d.getByTestId('external-assign');
    await expect(box.getByText('External engineer', { exact: true })).toBeVisible();
    await expect(box.getByPlaceholder('Search by name, code or mobile')).toBeVisible();
    const option = box.getByRole('radio', { name: /Ravi External/ });
    await expect(option).toBeAttached();
    expect(asked).toBe(true);
    await expect(box).toContainText('XENG-BLR-0099');
    await expect(box).toContainText('9876500099');
    for (const label of ['Reason', 'Expected return date', 'Agreed cost (₹)']) {
      const f = d.getByLabel(label, { exact: true });
      await f.scrollIntoViewIfNeeded();
      await expect(f).toBeInViewport();
    }
    const card = box.getByText('Ravi External', { exact: true });   // the radio input is visually hidden; the card is what users click
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expect(option).toBeChecked();
    await d.getByLabel('Reason', { exact: true }).fill('In-house engineers fully booked');
    await d.getByLabel('Expected return date', { exact: true }).fill('2027-01-15');
    await d.getByLabel('Agreed cost (₹)', { exact: true }).fill('4500');
    const send = d.getByRole('button', { name: 'Send to Ravi External' });
    await expect(send).toBeInViewport();
    await expect(send).toBeEnabled();
  });

  test('no external engineers in the master: empty state links to Stock › External engineers', async ({ page, request }) => {
    const job = await openJob(request);
    test.skip(!job, 'no open job in the demo company');
    await page.route('**/api/external-engineers?**', (r) => r.fulfill({ json: { rows: [], total: 0, page: 1, page_size: 50 } }));
    const d = await openExternalTab(page, job!.id);
    const empty = d.getByTestId('external-engineers-empty');
    await expect(empty).toBeVisible();
    await expect(empty.getByRole('link', { name: /Stock › External engineers/ })).toHaveAttribute('href', '/p/stock/external-engineers');
    await expect(d.getByLabel('Expected return date', { exact: true })).toBeAttached();
    await expect(d.getByLabel('Agreed cost (₹)', { exact: true })).toBeAttached();
  });
});
