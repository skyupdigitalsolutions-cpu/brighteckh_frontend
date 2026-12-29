// Mandatory upfront (29 Dec 2026): a value a later step refuses without is required at the step that enters it, by the role that
// owns it. Read-only: every non-GET API call is aborted; sections that need a specific record are skipped when staging has none.
// Backend side: brightech-jms test/br11 (verify terms, pick photo), br12 (receipt photos), br13 (defect / packing photos),
// flow + br11 (validity in the past) — catalogue in MANDATORY_FIELDS.md "Mandatory upfront".
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin } from './support';

const pastYmd = () => new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);

test.describe('mandatory upfront', () => {
  test.setTimeout(120_000);
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort('blockedbyclient')));
  });

  test('Start quote: a valid-until date in the past is refused at entry', async ({ page }) => {
    await openAs(page, 'PURCHASE', '/p/supply/quotes');
    await page.getByRole('button', { name: 'Start quote', exact: true }).first().click();
    const d = page.getByRole('dialog').first();
    const date = d.getByLabel('Valid until', { exact: true });
    await expect(date).toHaveAttribute('min', /^\d{4}-\d{2}-\d{2}$/);
    await date.fill(pastYmd());
    await date.blur();
    await expect(d.getByTestId('missing-fields')).toContainText('Valid until');
    await expect(d.getByText("Valid until can't be in the past.").first()).toBeVisible();
    await expect(d.getByRole('button', { name: 'Start quote', exact: true }).last()).toBeDisabled();
  });

  test('Verify order: payment terms are part of verification when the company asks for them', async ({ page, request }) => {
    const pur = await apiLogin(request, 'PURCHASE');
    const h = { Authorization: `Bearer ${pur.access_token}` };
    const cfg = await (await request.get(`${API}/api/sales-config`, { headers: h })).json().catch(() => ({})) as { policy?: { advance_policy?: string | null } };
    const orders = await (await request.get(`${API}/api/sales-supply/orders?status=DRAFT&page_size=50`, { headers: h })).json() as
      { rows: { id: string; payment_terms_recorded: boolean; pending_authorisations?: number }[] };
    const o = orders.rows.find((r) => !r.payment_terms_recorded);
    test.skip(!o, 'needs a DRAFT sales order without payment terms');
    await openAs(page, 'PURCHASE', `/p/supply/orders/${o!.id}`);
    const verify = page.getByRole('button', { name: 'Verify order', exact: true }).first();
    test.skip(!(await verify.isVisible().catch(() => false)) || await verify.isDisabled(), 'no authorisation evidence to verify yet');
    await verify.click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Verify order' }) });
    if (cfg.policy?.advance_policy === 'NONE') {
      await expect(d.getByTestId('verify-terms')).toHaveCount(0);
      return;
    }
    await expect(d.getByTestId('verify-terms')).toBeVisible();
    await expect(d.getByTestId('missing-fields')).toContainText('Advance');
  });

  test('Outward pick: the packing photo is required to mark a line picked', async ({ page, request }) => {
    const pur = await apiLogin(request, 'PURCHASE');
    const h = { Authorization: `Bearer ${pur.access_token}` };
    const outs = await (await request.get(`${API}/api/sales-supply/outwards?status=DRAFT&page_size=20`, { headers: h })).json() as { rows: { id: string }[] };
    test.skip(!outs.rows.length, 'needs a DRAFT outward');
    await openAs(page, 'PURCHASE', `/p/supply/outwards/${outs.rows[0].id}`);
    const photo = page.getByTestId('pick-photo');
    test.skip(!(await photo.isVisible({ timeout: 15_000 }).catch(() => false)), 'every line already has a packing photo or is picked');
    await expect(page.getByTestId('pick-still-needed')).toContainText('packing photo');
    await expect(page.getByRole('button', { name: 'Mark picked' })).toBeDisabled();
  });
});
