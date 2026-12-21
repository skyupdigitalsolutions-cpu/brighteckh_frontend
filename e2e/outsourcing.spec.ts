// Send a repair job to an external vendor (backend migration 052), placed as the product owner asked (21 Dec 2026):
// - Purchase top-nav pill "Outsourced" (/p/outsourced, right after Dispatch): register, next-step buttons, detail drawer (?id=).
// - Job page: header action ("Send to external vendor" once authorised, or "External vendor · <stage>" while one is live) and the
//   "External vendor" card on the Repair & test tab.
// - Management: read-only register at /mg/jobs/outsourced (no money).
// Read-only: no send-out is created here (the write path is covered by the backend suite test/outsourcing.e2e-spec.ts). Sections
// that need data are skipped when the demo company has none. Logins + password come from e2e/support.ts (PLAYWRIGHT_DEMO_PASSWORD).
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

type Row = { id: string; job_id: string; job_number: string; challan_number: string | null; status: string };

test.describe('external vendor (outsourcing)', () => {
  test('Purchase: Outsourced pill next to Dispatch, register, drawer, job header + Repair & test card, challan print', async ({ page, request }) => {
    const s = await apiLogin(request, 'PURCHASE');
    const auth = { Authorization: `Bearer ${s.access_token}` };
    const list = (await (await request.get(`${API}/api/outsourcings?page_size=50`, { headers: auth })).json()) as { rows: Row[]; money_visible: boolean };
    expect(list.money_visible).toBe(true);

    const errors = await openAs(page, 'PURCHASE', '/p/outsourced');
    await expectHealthy(page, errors);
    const nav = page.getByRole('navigation').first();
    const pills = await nav.getByRole('link').allInnerTexts();
    const names = pills.map((t) => t.replace(/\d+/g, '').trim());
    expect(names.indexOf('Outsourced')).toBe(names.indexOf('Dispatch') + 1);
    await expect(page.getByRole('heading', { name: 'Outsourced', exact: true })).toBeVisible();

    // the old Jobs sub-tab path redirects to the pill
    await page.goto('/p/jobs/outsourced');
    await expect(page).toHaveURL(/\/p\/outsourced/);

    await page.getByRole('tab', { name: /^All · / }).click();
    if (!list.rows.length) {
      await expect(page.getByText('No outsourced jobs here')).toBeVisible();
      return;
    }
    await expect(page.getByText('External cost', { exact: true })).toBeVisible();
    await expect(page.getByText('Next step', { exact: true })).toBeVisible();

    // row -> detail drawer with the steps, deep-linkable
    const row = list.rows.find((r) => r.challan_number) ?? list.rows[0];
    await page.goto(`/p/outsourced?id=${row.id}`);
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText(row.job_number).first()).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'Open job' })).toBeVisible();
    await expect(drawer.getByTestId('job-cost')).toBeVisible();

    // job page: Repair & test card (old /outsourcing alert links redirect there) + header action
    await page.goto(`/p/jobs/${row.job_id}/outsourcing`);
    await expect(page).toHaveURL(new RegExp(`/p/jobs/${row.job_id}/repair-test`));
    await expectHealthy(page, errors);
    await expect(page.getByRole('heading', { name: /^External vendor · / })).toBeVisible();
    if (['PLANNED', 'SENT', 'IN_PROGRESS'].includes(row.status)) await expect(page.getByTestId('job-outsourced-link')).toBeVisible();
    await expect(page.getByRole('link', { name: 'External vendor', exact: true })).toHaveCount(0);   // no separate job tab

    if (row.challan_number) {
      await page.goto(`/print/vendor-challan/${row.id}`);
      await expect(page.getByText(row.challan_number).first()).toBeVisible();
      await expect(page.getByText('To (job worker)')).toBeVisible();
    }
  });

  test('Management: read-only register, no cost column, no Outsourced pill', async ({ page }) => {
    const errors = await openAs(page, 'MANAGEMENT', '/mg/jobs/outsourced');
    await expectHealthy(page, errors);
    await expect(page.getByText('Sent to external vendors · view only')).toBeVisible();
    await expect(page.getByText('External cost', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Next step', { exact: true })).toHaveCount(0);
  });
});
