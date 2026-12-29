// Inward "Add equipment group" -> "+ New equipment model" inline (29 Dec 2026).
// A unit whose model isn't in the master yet can be received without leaving the inward: the Equipment models create drawer
// opens over Add equipment group, and the saved model is selected at once. Since backend 059 (B-161) a Purchase-created model is
// APPROVED at creation, so there is no "waits for approval / can't be invoiced" warning. The writes (POST /equipment-models, POST /inward-receipts/:id/equipment-groups) are intercepted, so nothing is written
// to the shared staging data; the duplicate check (read-only) runs for real.
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

const FAKE_ID = '00000000-0000-4000-8000-0000000e0001';

test('Add equipment group: "+ New equipment model" creates a model inline and selects it', async ({ page, request }) => {
  test.setTimeout(180_000);
  const pur = await apiLogin(request, 'PURCHASE');
  const h = { Authorization: `Bearer ${pur.access_token}` };
  const list = await (await request.get(`${API}/api/inward-receipts?page_size=1`, { headers: h })).json() as { rows: { id: string }[] };
  test.skip(!list.rows.length, 'needs an inward receipt');
  const jin = list.rows[0].id;

  const name = `E2E inline model ${Date.now()}`;
  const model = {
    id: FAKE_ID, assembly_code: 'EQM-999901', assembly_name: name, status: 'APPROVED', repairable: true, saleable: false,
    duplicate_review_note: 'Searched name: none', created_at: new Date().toISOString(),
  };
  let createBody: Record<string, unknown> | null = null;
  let groupBody: Record<string, unknown> | null = null;
  await page.route('**/api/equipment-models', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    createBody = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(model) });
  });
  // the picker resolves the selected id through the lookup: answer for the fake model only
  await page.route('**/api/lookups/assemblies?*', async (route) => {
    if (!route.request().url().includes(FAKE_ID)) return route.fallback();
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ rows: [{ id: FAKE_ID, assembly_code: model.assembly_code, assembly_name: name, status: model.status, repairable: true }], total: 1, page: 1, page_size: 25 }),
    });
  });
  await page.route('**/api/inward-receipts/*/equipment-groups', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    groupBody = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: '00000000-0000-4000-8000-0000000e0002' }) });
  });

  const errors = await openAs(page, 'PURCHASE', `/p/inward/${jin}?action=add-group`);
  await expectHealthy(page, errors);
  const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add equipment group' }) });
  await expect(d).toBeVisible();
  await expect(d.getByText('Pick the model, or add a new one below (approved straight away)')).toBeVisible();
  await d.getByRole('button', { name: 'New equipment model' }).click();

  const nm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'New equipment model' }) });
  await expect(nm).toBeVisible();
  await expect(nm.getByText(/approved straight away, ready to use/)).toBeVisible();
  await nm.getByLabel('Equipment model name').fill(name);
  await nm.getByLabel('Duplicate review note').fill('Searched name: none');
  await nm.getByRole('button', { name: 'Save model' }).click();
  await expect(nm).toHaveCount(0);
  expect(createBody).toMatchObject({ assembly_name: name, repairable: true, saleable: false });

  // back on Add equipment group with the new model selected + the approval note
  await expect(d.getByText(`${model.assembly_code} ${name} was added and selected`)).toBeVisible();
  await expect(d.getByText('It is approved and ready to use: receive the unit now.')).toBeVisible();
  await expect(d.getByText(/waits for approval|can be invoiced once/)).toHaveCount(0);
  await expect(d.getByText(name).first()).toBeVisible();
  await expect(d.getByTestId('missing-fields')).toHaveCount(0);
  await d.getByRole('button', { name: 'Add group' }).click();
  await expect.poll(() => groupBody).not.toBeNull();
  expect(groupBody).toMatchObject({ assembly_id: FAKE_ID, quantity_received: 1 });
});
