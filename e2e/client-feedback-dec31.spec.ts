// Client feedback 31 Dec 2026 (backend 061 / 062):
//  (1) The repair quote presents WHAT THE CUSTOMER ASKED FOR: the builder seeds one repair line from the inward unit's request and
//      shows the engineer's parts only as an internal costing note; no line is copied from the material request.
//  (2) Service / repair SAC is fixed at 998732: Admin › Company & tax shows it locked (no input).
//  (3) External engineers have no login: Purchase records their work on the send-out (mocked API here, so nothing is written on
//      staging; the write path is covered by the backend suite test/external-engineer-work.e2e-spec.ts). Management sees completed
//      jobs by internal vs external engineers with a date range.
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

const FAKE_SENDOUT = '00000000-0000-4000-8000-0000000000e1';
const FAKE_ENGINEER = '00000000-0000-4000-8000-0000000000e2';

async function firstJob(request: import('@playwright/test').APIRequestContext) {
  const s = await apiLogin(request, 'PURCHASE');
  const r = await request.get(`${API}/api/jobs?page_size=1`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  const rows = ((await r.json()) as { rows: { id: string; job_number: string }[] }).rows;
  return rows[0] ?? null;
}

test.describe('client feedback 31 Dec 2026', () => {
  test('(1) new repair quote: one line from the customer\'s request; engineer parts are internal only', async ({ page, request }) => {
    const job = await firstJob(request);
    test.skip(!job, 'no job in the demo company');
    const ask = {
      job_id: job!.id, job_number: job!.job_number, reported_fault: 'Drive trips on overcurrent at start', assembly_name: 'AC drive 7.5 kW',
      observed_make: 'ABB', observed_model: 'ACS550', serial_number: 'SN-UI-1', customer_dc_number: 'DC-UI-1',
      suggested_line_description: 'Repair of AC drive 7.5 kW (S/N SN-UI-1) — reported fault: Drive trips on overcurrent at start',
    };
    await page.route(`**/api/jobs/${job!.id}/quotes`, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.continue()));
    await page.route(`**/api/jobs/${job!.id}/customer-request`, (r) => r.fulfill({ json: ask }));
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${job!.id}/quote?step=CREATE_QUOTE`);
    await expectHealthy(page, errors);
    const box = page.getByTestId('customer-request');
    await expect(box).toContainText('Customer\'s request');
    await expect(box).toContainText(ask.reported_fault);
    await expect(page.getByLabel('Line 1 description')).toHaveValue(ask.suggested_line_description);
    await expect(page.getByLabel('Line 2 description')).toHaveCount(0);
    await expect(page.getByTestId('lines-from-request')).toBeVisible();
    await expect(page.getByTestId('lines-from-mr')).toHaveCount(0);
    // when the engineer raised parts they are labelled internal, never copied into lines
    const parts = page.getByTestId('internal-parts');
    if (await parts.count()) await expect(parts).toContainText('Not shown to the customer');
  });

  test('(2) Admin › Company & tax: service SAC 998732 is fixed (no input)', async ({ page }) => {
    const errors = await openAs(page, 'SYSTEM_ADMIN', '/a/settings/company');
    await expectHealthy(page, errors);
    const sac = page.getByLabel('Service / repair SAC');
    await expect(sac).toHaveValue('998732');
    await expect(sac).not.toBeEditable();
    await expect(page.getByText('Fixed: every repair invoice line uses it automatically.')).toBeVisible();
    await expect(page.getByLabel('Service SAC', { exact: true })).toHaveCount(0);
  });

  test('(3) Purchase records the external engineer\'s work on the send-out (mocked), attributed to them', async ({ page, request }) => {
    const job = await firstJob(request);
    test.skip(!job, 'no job in the demo company');
    const row = {
      id: FAKE_SENDOUT, job_id: job!.id, job_number: job!.job_number, job_status: 'OUTSOURCED', customer_name: 'UI Customer', assembly_name: 'AC drive',
      serial_number: 'SN-UI-1', vendor_id: FAKE_ENGINEER, vendor_name: 'UI Vendor', vendor_code: 'SUP-UI', external_engineer_id: FAKE_ENGINEER,
      external_engineer_name: 'Ravi (external)', reason: 'Specialist repair', expected_return_date: '2027-01-15', status: 'SENT', overdue: false,
      challan_number: '1/UI/NA/2026-27', challan_date: '2026-12-31', carrier_name: 'Own vehicle', carrier_reference: null,
      created_at: '2026-12-31T05:00:00Z', created_by_name: 'Purchase', dispatched_at: '2026-12-31T06:00:00Z', dispatched_by_name: 'Purchase',
      in_progress_at: null, progress_note: null, received_at: null, received_by_name: null, received_condition: null, vendor_return_reference: null,
      vendor_invoice_number: null, vendor_invoice_date: null, cancelled_at: null, cancel_reason: null,
      agreed_cost_paise: '250000', vendor_invoice_amount_paise: null, external_cost_paise: '250000',
    };
    const entries: Record<string, unknown>[] = [];
    let posted: Record<string, unknown> | null = null;
    const list = () => ({ outsourcing_id: FAKE_SENDOUT, external_engineer_id: FAKE_ENGINEER, external_engineer_name: 'Ravi (external)',
      can_record: true, record_blocker: null, entries });
    await page.route(`**/api/jobs/${job!.id}/outsourcing`, (r) => r.fulfill({ json: { rows: [row], outsource_blocker: null, money_visible: true, authorised: true } }));
    await page.route(`**/api/outsourcings/${FAKE_SENDOUT}/work-entries`, async (r) => {
      if (r.request().method() === 'POST') {
        posted = r.request().postDataJSON();
        entries.push({ id: '00000000-0000-4000-8000-0000000000e3', outsourcing_id: FAKE_SENDOUT, job_id: job!.id, external_engineer_id: FAKE_ENGINEER,
          external_engineer_name: 'Ravi (external)', external_engineer_code: 'XENG-BLR-0001', entry_kind: 'INSPECTION', description: posted!.description,
          inspection_outcome: posted!.inspection_outcome, root_cause: null, parts_replaced_summary: null, item_id: null, item_code: null, item_name: null,
          quantity: null, uom: null, file_uri: null, file_name: null, media_type: null, recorded_by_id: FAKE_ENGINEER, recorded_by_name: 'Demo Purchase',
          recorded_at: new Date().toISOString() });
      }
      return r.fulfill({ json: list() });
    });
    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${job!.id}/repair-test`);
    await expectHealthy(page, errors);
    const section = page.getByTestId('external-work');
    await expect(section).toContainText('External engineer work · Ravi (external)');
    await expect(section).toContainText('Nothing recorded yet.');
    await section.getByTestId('xw-INSPECTION').click();
    const d = page.getByRole('dialog');
    await expect(d).toContainText('Recorded for Ravi (external)');
    await d.getByLabel('Inspection outcome').click();
    await page.getByRole('option').filter({ hasText: /^repair required/i }).first().click();
    await d.getByLabel('Findings').fill('IGBT shorted on phase W');
    await d.getByTestId('xw-submit').click();
    await expect(d).toHaveCount(0);
    expect(posted).toMatchObject({ entry_kind: 'INSPECTION', inspection_outcome: 'REPAIR_REQUIRED', description: 'IGBT shorted on phase W' });
    await expect(section).toContainText('IGBT shorted on phase W');
    await expect(section).toContainText('by Ravi (external) (entered by Demo Purchase)');
  });

  test('(3) Management: completed jobs by internal vs external engineers, per engineer, date range', async ({ page }) => {
    const errors = await openAs(page, 'MANAGEMENT', '/mg/jobs/engineer-work');
    await expectHealthy(page, errors);
    await expect(page.getByRole('link', { name: 'Engineer work' })).toBeVisible();
    const totals = page.getByTestId('engineer-work-totals');
    await expect(totals).toContainText('INTERNAL ENGINEERS');
    await expect(totals).toContainText('EXTERNAL ENGINEERS');
    await expect(totals).not.toContainText('…');
    await expect(page.getByText('One count per completed job.')).toBeVisible();
    // a new range refetches with the dates
    const req = page.waitForRequest((r) => r.url().includes('/api/management/engineer-work') && r.url().includes('from=2026-01-01'));
    await page.getByLabel('From').fill('2026-01-01');
    await req;
    // the overview card links here
    await page.goto('/mg/overview');
    await expect(page.getByTestId('work-done-card')).toContainText('Work done this month');
    await page.getByTestId('work-done-card').getByRole('link', { name: 'Per engineer' }).click();
    await expect(page).toHaveURL(/\/mg\/jobs\/engineer-work/);
  });
});
