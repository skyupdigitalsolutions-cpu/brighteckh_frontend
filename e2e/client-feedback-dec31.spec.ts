// Client feedback 31 Dec 2026 (backend 061 / 062):
//  (1) The repair quote presents WHAT THE CUSTOMER ASKED FOR: the builder seeds one repair line from the inward unit's request and
//      shows the engineer's parts only as an internal costing note; no line is copied from the material request.
//  (2) Service / repair SAC is fixed at 998732: Admin › Company & tax shows it locked (no input).
//  (3) External engineers have no login (063: a complete path): Purchase records their inspection + parts and their repair result
//      on the send-out (mocked API here, so nothing is written on staging; the write path is covered by the backend suite
//      test/external-engineer-work.e2e-spec.ts). Management sees completed jobs by internal vs external engineers with a date range.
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

  test('(3) external engineer path (063, mocked): Purchase records the inspection + parts, then the repair result, in their name', async ({ page, request }) => {
    const job = await firstJob(request);
    test.skip(!job, 'no job in the demo company');
    const row = {
      id: FAKE_SENDOUT, job_id: job!.id, job_number: job!.job_number, job_status: 'OUTSOURCED', customer_name: 'UI Customer', assembly_name: 'AC drive',
      serial_number: 'SN-UI-1', vendor_id: FAKE_ENGINEER, vendor_name: 'UI Vendor', vendor_code: 'SUP-UI', external_engineer_id: FAKE_ENGINEER,
      external_engineer_name: 'Ravi', reason: 'Specialist repair', expected_return_date: '2027-01-15', status: 'SENT', overdue: false,
      challan_number: '1/UI/NA/2026-27', challan_date: '2026-12-31', carrier_name: 'Own vehicle', carrier_reference: null,
      created_at: '2026-12-31T05:00:00Z', created_by_name: 'Purchase', dispatched_at: '2026-12-31T06:00:00Z', dispatched_by_name: 'Purchase',
      in_progress_at: null, progress_note: null, received_at: null, received_by_name: null, received_condition: null, vendor_return_reference: null,
      vendor_invoice_number: null, vendor_invoice_date: null, cancelled_at: null, cancel_reason: null,
      agreed_cost_paise: '250000', vendor_invoice_amount_paise: null, external_cost_paise: '250000',
    };
    const ITEM = '00000000-0000-4000-8000-0000000000e4';
    const ISSUE = '00000000-0000-4000-8000-0000000000e5';
    const UPLOAD = '/api/uploads/00000000-0000-4000-8000-0000000000e6';
    const base = {
      is_current_engineer: true, inspection: null as unknown, material_requests: [] as unknown[], parts_to_issue: [], issues: [] as unknown[], repair: null as unknown,
      dispatch_released_at: null, can_record_inspection: true, inspection_blocker: null, can_add_parts: false, parts_blocker: 'Record the external engineer\'s inspection first.',
      can_issue_parts: false, can_record_repair: false, repair_blocker: 'Record the external engineer\'s inspection first.', can_return_parts: true, return_blocker: null,
      can_release: false, release_blocker: 'Record the external engineer\'s repair result first.',
    };
    let official: Record<string, unknown> = { ...base };
    const posts: Record<string, Record<string, unknown>> = {};
    const list = () => ({ outsourcing_id: FAKE_SENDOUT, external_engineer_id: FAKE_ENGINEER, external_engineer_name: 'Ravi',
      can_record: true, record_blocker: null, entries: [], official });
    await page.route(`**/api/jobs/${job!.id}/outsourcing`, (r) => r.fulfill({ json: { rows: [row], outsource_blocker: null, money_visible: true, authorised: true } }));
    await page.route(`**/api/outsourcings/${FAKE_SENDOUT}/work-entries`, (r) => r.fulfill({ json: list() }));
    await page.route('**/api/uploads**', (r) => (r.request().method() === 'POST'
      ? r.fulfill({ json: { id: UPLOAD.split('/').pop(), file_uri: UPLOAD, file_name: 'insp.png', content_type: 'image/png', byte_size: 68 } })
      : r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') })));
    await page.route('**/api/lookups/item-bridge**', (r) => r.fulfill({ json: { rows: [{ item_bridge_id: '00000000-0000-4000-8000-0000000000e7', br01_item_id: ITEM,
      item_code: '020202000123', item_name: 'IGBT module 1200 V', uom: 'NOS', approval_status: 'APPROVED', is_active: true }], total: 1, page: 1, page_size: 8 } }));
    await page.route(`**/api/outsourcings/${FAKE_SENDOUT}/external-inspection`, (r) => {
      posts.inspection = r.request().postDataJSON();
      official = { ...official, inspection: { id: 'v', version_no: 0, outcome: 'REPAIR_REQUIRED', inspection_description: 'IGBT shorted on phase W',
        submitted_at: new Date().toISOString(), recorded_by_name: 'Demo Purchase' },
        material_requests: [{ id: 'm', request_number: 'MR-UI-1', status: 'PROCESSING', submitted_at: null,
          lines: [{ item_code: '020202000123', item_name: 'IGBT module 1200 V', quantity: '2', uom: 'NOS' }] }],
        can_add_parts: true, parts_blocker: null,
        issues: [{ id: ISSUE, item_code: '020202000123', item_name: 'IGBT module 1200 V', uom: 'NOS', issued: '2', used: '0', returned: '0', held: '2',
          issue_status: 'ACKNOWLEDGED', issued_at: new Date().toISOString() }],
        can_record_repair: true, repair_blocker: null };
      return r.fulfill({ json: list() });
    });
    await page.route(`**/api/outsourcings/${FAKE_SENDOUT}/external-repair`, (r) => {
      posts.repair = r.request().postDataJSON();
      official = { ...official, repair: { id: 'r', version_no: 1, work_performed: 'Replaced one IGBT', root_cause: null, parts_replaced_summary: null,
        submitted_at: new Date().toISOString(), recorded_by_name: 'Demo Purchase' }, can_record_repair: false,
        release_blocker: 'The unit is still with the external engineer: record its receipt back first.' };
      return r.fulfill({ json: list() });
    });

    const errors = await openAs(page, 'PURCHASE', `/p/jobs/${job!.id}/repair-test`);
    await expectHealthy(page, errors);
    const section = page.getByTestId('external-work');
    await expect(section).toContainText('External engineer · Ravi');
    await expect(section).toContainText('no in-house test');
    await expect(section.getByTestId('xw-repair')).toBeDisabled();

    // 1. inspection + parts
    await section.getByTestId('xw-inspect').click();
    const d = page.getByRole('dialog');
    await expect(d).toContainText('Recorded for Ravi');
    await expect(d.getByTestId('xw-submit')).toBeDisabled();
    await d.getByLabel('Inspection outcome').click();
    await page.getByRole('option').filter({ hasText: /^repair required/i }).first().click();
    await d.getByLabel('Findings').fill('IGBT shorted on phase W');
    await d.locator('input[type=file]').first().setInputFiles({ name: 'insp.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64') });
    await d.getByTestId('xw-part-search').fill('IGBT');
    await d.getByTestId('xw-part-option').first().click();
    await d.getByTestId('xw-part-line').getByRole('textbox').fill('2');
    await d.getByTestId('xw-submit').click();
    await expect(d).toHaveCount(0);
    expect(posts.inspection).toMatchObject({ outcome: 'REPAIR_REQUIRED', inspection_description: 'IGBT shorted on phase W',
      photos: [{ file_uri: UPLOAD }], parts: { lines: [{ item_id: ITEM, quantity: 2 }] } });
    await expect(section.getByTestId('xw-inspection')).toContainText('IGBT shorted on phase W');
    await expect(section.getByTestId('xw-mr')).toContainText('MR-UI-1');

    // 3. repair result with the parts used
    await section.getByTestId('xw-repair').click();
    const r = page.getByRole('dialog');
    await expect(r).toContainText('This is the job\'s repair report');
    await r.getByLabel('Work performed').fill('Replaced one IGBT');
    await r.getByLabel('Used').fill('1');
    await r.getByTestId('xw-submit').click();
    await expect(r).toHaveCount(0);
    expect(posts.repair).toMatchObject({ work_performed: 'Replaced one IGBT', parts_used: [{ issue_id: ISSUE, quantity: 1 }] });
    await expect(section.getByTestId('xw-repair-result')).toContainText('Replaced one IGBT');
    await expect(section).toContainText('still with the external engineer');
    await expect(section.getByTestId('xw-return')).toBeVisible();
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
