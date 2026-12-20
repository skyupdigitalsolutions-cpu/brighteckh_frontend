// Send a repair job to an external vendor (backend migration 052): the Jobs › Outsourced register, the job's "External vendor"
// tab, Management's read-only register (no money) and the job-work challan print. Read-only: no send-out is created here (the
// write path is covered by the backend suite test/outsourcing.e2e-spec.ts). Sections that need a shipped send-out are skipped
// when the demo company has none. Logins + password come from e2e/support.ts (PLAYWRIGHT_DEMO_PASSWORD, never hard-coded).
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

type Row = { id: string; job_id: string; job_number: string; challan_number: string | null; status: string };

test.describe('external vendor (outsourcing)', () => {
  test('Purchase: Jobs › Outsourced register, the job tab with its cost card, the challan print', async ({ page, request }) => {
    const s = await apiLogin(request, 'PURCHASE');
    const res = await request.get(`${API}/api/outsourcings?page_size=50`, { headers: { Authorization: `Bearer ${s.access_token}` } });
    expect(res.ok()).toBeTruthy();
    const list = (await res.json()) as { rows: Row[]; money_visible: boolean };
    expect(list.money_visible).toBe(true);

    const errors = await openAs(page, 'PURCHASE', '/p/jobs/outsourced');
    await expectHealthy(page, errors);
    await expect(page.getByRole('link', { name: /^All jobs/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Outsourced/ })).toBeVisible();
    await page.getByRole('tab', { name: /^All · / }).click();
    if (!list.rows.length) {
      await expect(page.getByText('No outsourced jobs here')).toBeVisible();
      return;
    }
    await expect(page.getByText('External cost', { exact: true })).toBeVisible();

    const shipped = list.rows.find((r) => r.challan_number);
    const row = shipped ?? list.rows[0];
    await page.goto(`/p/jobs/${row.job_id}/outsourcing`);
    await expectHealthy(page, errors);
    await expect(page.getByRole('link', { name: 'External vendor' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^External vendor · / })).toBeVisible();
    await expect(page.getByTestId('job-cost')).toBeVisible();

    if (shipped) {
      await page.goto(`/print/vendor-challan/${shipped.id}`);
      await expect(page.getByText(shipped.challan_number!).first()).toBeVisible();
      await expect(page.getByText('To (job worker)')).toBeVisible();
    }
  });

  test('Management: read-only register, no cost column', async ({ page }) => {
    const errors = await openAs(page, 'MANAGEMENT', '/mg/jobs/outsourced');
    await expectHealthy(page, errors);
    await expect(page.getByText('Sent to external vendors · view only')).toBeVisible();
    await expect(page.getByText('External cost', { exact: true })).toHaveCount(0);
  });
});
