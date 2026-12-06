// Regression: "Post refund" white-screened the app (TypeError: Cannot convert undefined to a BigInt) when the credit-note
// read came back without its money fields (stale API) or never loaded (expired session). The drawer must render a
// disabled "refund info unavailable" state instead, and a 401 must send the user to /login.
// The case is picked at run time (as FINANCE): an RMA with a REFUND disposition whose credit note still has a balance to
// refund, so the "Post refund" button is shown. No such case on this database = skipped with a reason.
// The credit-note GET is intercepted in the browser (page.route); nothing is written to the database.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API, apiLogin } from './support';
import { paiseOr0 } from '../src/lib/format';
import { openAs } from './role-smoke';

const CN_READ = /\/api\/credit-notes\/[0-9a-f-]{36}\/sales-return(\?.*)?$/;

async function refundableCase(request: APIRequestContext): Promise<string | null> {
  const s = await apiLogin(request, 'FINANCE');
  const H = { Authorization: `Bearer ${s.access_token}` };
  const list = await (await request.get(`${API}/api/return-cases?page_size=100`, { headers: H })).json() as { rows: { id: string }[] };
  for (const c of list.rows) {
    const d = await (await request.get(`${API}/api/return-cases/${c.id}`, { headers: H })).json();
    let hit = false;
    const walk = (o: unknown) => {
      if (hit || !o || typeof o !== 'object') return;
      const x = o as { disposition?: string; credit_request?: { br08_credit_note_id?: string; refunded_paise?: string; credit_note_total_paise?: string } };
      const cr = x.credit_request;
      if (x.disposition === 'REFUND' && cr?.br08_credit_note_id && paiseOr0(cr.refunded_paise) < paiseOr0(cr.credit_note_total_paise)) hit = true;
      Object.values(o).forEach(walk);
    };
    walk(d);
    if (hit) return c.id;
  }
  return null;
}

let caseId: string | null = null;
test.beforeAll(async ({ request }) => { caseId = await refundableCase(request); });

/** Open the Finance return case and click its "Post refund" button. Returns the uncaught page errors seen so far. */
async function openRefund(page: Page) {
  test.skip(!caseId, 'no RMA with a REFUND credit note that still has a balance to refund on this database');
  const errors = await openAs(page, 'FINANCE', `/f/returns/${caseId}`);
  await page.getByRole('button', { name: 'Post refund' }).first().click();
  return errors;
}

async function expectNoCrash(page: Page, errors: string[]) {
  await expect(page.getByTestId('error-boundary')).toHaveCount(0);
  expect(errors.filter((e) => /BigInt/i.test(e)), 'no BigInt TypeError').toEqual([]);
  expect(errors, 'no uncaught page errors').toEqual([]);
  await expect(page.locator('#root')).not.toBeEmpty();
}

test.describe('Refund drawer: never crashes on missing credit-note money', () => {
  test('missing / null money fields -> "Refund info unavailable", Post refund disabled', async ({ page }) => {
    await page.route(CN_READ, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      const body = await res.json() as Record<string, unknown>;
      delete body.refundable_paise; // the field a stale API does not return
      body.invoice_paid_paise = null;
      delete body.invoice_refunded_paise;
      await route.fulfill({ response: res, json: body });
    });
    const errors = await openRefund(page);
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('Refund info unavailable')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Post refund' })).toBeDisabled();
    await expect(drawer.getByLabel('Amount (₹)')).toBeDisabled();
    await expectNoCrash(page, errors);
  });

  test('credit-note read fails (500) -> drawer still opens in the unavailable state', async ({ page }) => {
    await page.route(CN_READ, (route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 500, json: { statusCode: 500, message: 'boom' } }) : route.continue());
    const errors = await openRefund(page);
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('Refund info unavailable')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Post refund' })).toBeDisabled();
    await expectNoCrash(page, errors);
  });

  test('credit-note read 401s (session gone) -> sent to /login, no white screen', async ({ page }) => {
    await page.route(CN_READ, (route) => route.request().method() === 'GET'
      ? route.fulfill({ status: 401, json: { statusCode: 401, message: 'Unauthorized' } }) : route.continue());
    const errors = await openRefund(page);
    await expect(page).toHaveURL(/\/login/);
    await expectNoCrash(page, errors);
  });
});
