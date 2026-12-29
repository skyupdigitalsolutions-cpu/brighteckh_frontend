// Stale Next-step link (30 Dec 2026, JOB-BLR-001000): `?step=CREATE_RFQ` stayed in the URL after the RFQ was raised, so a reload /
// Back re-opened Create RFQ with an EMPTY "Shortages *" list ("Create RFQ for 0 shortages", disabled). The shortage was IN_RFQ (on
// RFQ-000156), not OPEN, so there was nothing to RFQ. Now: the step is removed from the URL once handled, and the Sourcing tab opens
// the drawer only when an OPEN shortage exists; otherwise it says which RFQ covers the shortage. Read-only (nothing is posted).
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

type Shortage = { id: string; shortage_status: string };

test('a CREATE_RFQ link on a job whose shortages are all on an RFQ says so (no empty drawer) and is cleared from the URL', async ({ page, request }) => {
  test.setTimeout(180_000);
  const pur = await apiLogin(request, 'PURCHASE');
  const h = { Authorization: `Bearer ${pur.access_token}` };
  // the reported job first; else any recent job whose shortages are all past OPEN
  const jobs = await (await request.get(`${API}/api/jobs?page_size=50&search=JOB-BLR-001000`, { headers: h })).json() as { rows: { id: string }[] };
  const more = await (await request.get(`${API}/api/jobs?page_size=50`, { headers: h })).json() as { rows: { id: string }[] };
  let target: string | null = null;
  for (const j of [...jobs.rows, ...more.rows]) {
    const s = await (await request.get(`${API}/api/jobs/${j.id}/shortages`, { headers: h })).json() as Shortage[];
    if (Array.isArray(s) && s.length && s.every((x) => x.shortage_status === 'IN_RFQ')) { target = j.id; break; }
  }
  test.skip(!target, 'needs a job whose shortages are all on an RFQ');

  await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));
  const errors = await openAs(page, 'PURCHASE', `/p/jobs/${target}/sourcing?step=CREATE_RFQ`);
  await expectHealthy(page, errors);
  await expect(page.getByText('Nothing left to put on an RFQ')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Every shortage on this job is already on RFQ/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create RFQ' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/step=CREATE_RFQ/);

  // a reload no longer re-fires the step
  await page.reload();
  await expect(page.getByText('Stock vs required')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Create RFQ' })).toHaveCount(0);
  await expect(page.getByText('Nothing left to put on an RFQ')).toHaveCount(0);
});
