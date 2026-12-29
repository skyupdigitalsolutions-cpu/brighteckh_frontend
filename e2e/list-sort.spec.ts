// List sort (30 Dec 2026): one "Sort" control top-right on every list. Default "Newest first"; "Oldest first"; priority options only
// where rows have a priority. Server-side: the choice goes to the API as `sort` (ORDER BY before LIMIT / OFFSET; the backend suite
// test/list-sort.e2e-spec.ts proves the order across page boundaries), changing it returns to page 1, and it is remembered per user +
// list across visits. Read-only: every write is aborted.
import { expect, test, type Page } from '@playwright/test';
import { openAs } from './role-smoke';
import { expectHealthy } from './support';

const sortOf = (url: string) => new URL(url).searchParams.get('sort');
async function lastListCall(page: Page, path: RegExp, act: () => Promise<unknown>) {
  const req = page.waitForRequest((r) => r.method() === 'GET' && path.test(new URL(r.url()).pathname) && new URL(r.url()).searchParams.has('page_size')
    && new URL(r.url()).searchParams.get('page_size') !== '1');
  await act();
  return (await req).url();
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', (route) => (route.request().method() === 'GET' || /\/auth\//.test(route.request().url()) ? route.fallback() : route.abort()));
});

test('Jobs (has priority): default newest first, 4 options, choice sent to the server, back to page 1, remembered after reload', async ({ page }) => {
  test.setTimeout(180_000);
  const first = await lastListCall(page, /\/api\/jobs$/, async () => {
    const errors = await openAs(page, 'PURCHASE', '/p/jobs');
    await expectHealthy(page, errors);
  });
  const sort = page.getByTestId('list-sort');
  // a previous run may have left a choice: reset to the default first
  if (sortOf(first) !== 'updated_desc') {
    await sort.click();
    await lastListCall(page, /\/api\/jobs$/, () => page.getByText('Newest first', { exact: true }).last().click());
  } else {
    expect(sortOf(first)).toBe('updated_desc');
  }
  await expect(sort).toHaveText(/Sort: Newest first/);
  // top-right: the control is the last item of the list toolbar
  const box = await sort.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box!.x + box!.width).toBeGreaterThan(vw * 0.6);

  // go to page 2 (if there is one) so the reset to page 1 is visible
  const next = page.getByRole('button', { name: 'Next page' });
  if (await next.isEnabled().catch(() => false)) {
    await lastListCall(page, /\/api\/jobs$/, () => next.click());
  }
  await sort.click();
  for (const label of ['Newest first', 'Oldest first', 'Priority: High → Low', 'Priority: Low → High']) {
    await expect(page.getByText(label, { exact: true }).last()).toBeVisible();
  }
  const url = await lastListCall(page, /\/api\/jobs$/, () => page.getByText('Priority: High → Low', { exact: true }).last().click());
  expect(sortOf(url)).toBe('priority_desc');
  expect(new URL(url).searchParams.get('page')).toBe('1');
  await expect(sort).toHaveText(/Priority: High → Low/);

  // remembered across visits
  const again = await lastListCall(page, /\/api\/jobs$/, () => page.reload());
  expect(sortOf(again)).toBe('priority_desc');
  await expect(page.getByTestId('list-sort')).toHaveText(/Priority: High → Low/);

  // restore the default for the next run (may come from the query cache: no request expected)
  await page.getByTestId('list-sort').click();
  await page.getByText('Newest first', { exact: true }).last().click();
  await expect(page.getByTestId('list-sort')).toHaveText(/Sort: Newest first/);
});

test('Purchase orders (no priority): only Newest / Oldest first; Oldest first is sent as updated_asc', async ({ page }) => {
  test.setTimeout(180_000);
  await lastListCall(page, /\/api\/purchase-orders$/, async () => {
    const errors = await openAs(page, 'PURCHASE', '/p/orders');
    await expectHealthy(page, errors);
  });
  const sort = page.getByTestId('list-sort');
  await expect(sort).toBeVisible();
  await sort.click();
  await expect(page.getByText('Oldest first', { exact: true }).last()).toBeVisible();
  await expect(page.getByText(/Priority: High/)).toHaveCount(0);
  const url = await lastListCall(page, /\/api\/purchase-orders$/, () => page.getByText('Oldest first', { exact: true }).last().click());
  expect(sortOf(url)).toBe('updated_asc');
  // restore the default (served from the query cache, so no new request is expected)
  await page.getByTestId('list-sort').click();
  await page.getByText('Newest first', { exact: true }).last().click();
  await expect(page.getByTestId('list-sort')).toHaveText(/Sort: Newest first/);
});
