// Stale stock recheck dead end (30 Dec 2026, JOB-BLR-001000). The job was released from a recheck that saw 0 in store; the part's GRN
// posted afterwards (allocatable 1), so the server blocks RESERVE_PARTS ("stock arrived after the stock recheck"): a reservation is
// capped at the release's recheck, and a release is unique per authorisation. The Authorisation tab showed every step done and no
// button. Now it shows the reason + "Recheck stock now" = authorise again (same verified order) -> fresh recheck -> release; then the
// usual Reserve button. Writes are intercepted here (nothing posted to the shared staging data); the server accepting that exact
// sequence on this job was checked in a rolled-back transaction.
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

type Step = { key: string; blocker?: { reason: string } | null };

test('released before the GRN posted: the Authorisation tab offers "Recheck stock now" (authorise -> recheck -> release)', async ({ page, request }) => {
  test.setTimeout(180_000);
  const pur = await apiLogin(request, 'PURCHASE');
  const h = { Authorization: `Bearer ${pur.access_token}` };
  const jobs = await (await request.get(`${API}/api/jobs?page_size=5&search=JOB-BLR-001000`, { headers: h })).json() as { rows: { id: string; job_number: string }[] };
  const job = jobs.rows.find((j) => j.job_number === 'JOB-BLR-001000');
  test.skip(!job, 'needs JOB-BLR-001000');
  const ns = await (await request.get(`${API}/api/next-step/JOB/${job!.id}`, { headers: h })).json() as { primary: Step | null; also: Step[] };
  const reserve = [ns.primary, ...ns.also].find((t) => t?.key === 'RESERVE_PARTS');
  test.skip(!reserve?.blocker || !/arrived after the stock recheck|rechecked after the job was released/.test(reserve.blocker.reason),
    'the job is no longer in the stale-recheck state');

  const calls: { path: string; body: unknown }[] = [];
  // registered first = tried last: any other write is aborted, reads go through
  await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.fallback() : route.abort()));
  await page.route('**/api/jobs/*/authorisations', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    calls.push({ path: 'authorisations', body: route.request().postDataJSON() });
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: '00000000-0000-4000-8000-0000000a0001' }) });
  });
  await page.route('**/api/jobs/*/stock-rechecks', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    calls.push({ path: 'stock-rechecks', body: route.request().postDataJSON() });
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({
      id: '00000000-0000-4000-8000-0000000a0002', lines: [{ id: '00000000-0000-4000-8000-0000000a0003', required_quantity: '1', available_store_quantity: '1' }] }) });
  });
  await page.route('**/api/jobs/*/release', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    calls.push({ path: 'release', body: route.request().postDataJSON() });
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: '00000000-0000-4000-8000-0000000a0004' }) });
  });

  const errors = await openAs(page, 'PURCHASE', `/p/jobs/${job!.id}/authorisation`);
  await expectHealthy(page, errors);
  await expect(page.getByText('Stock arrived after this recheck')).toBeVisible({ timeout: 30_000 });
  // the misleading "reserve the rest after its GRN posts" alert is gone in this state
  await expect(page.getByText(/reserve the rest after its GRN posts/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Recheck stock now' }).click();
  await expect.poll(() => calls.map((c) => c.path), { timeout: 20_000 }).toEqual(['authorisations', 'stock-rechecks', 'release']);
  expect(calls[0]!.body).toMatchObject({ order_job_allocation_id: expect.any(String) });
  expect(calls[1]!.body).toMatchObject({ material_request_id: expect.any(String) });
  await expect(page.getByText('Stock rechecked')).toBeVisible();
});
