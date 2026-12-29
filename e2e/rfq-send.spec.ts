// Repair RFQ "Send to supplier" = the sales buy-to-order pattern (backend migration 058, 29 Dec 2026).
// - The repair RFQ drawer is "Send to supplier": Supplier Master picker + Email / WhatsApp, no typed supplier name / contact.
//   Sending shows "Sent to <supplier>" (the POST is intercepted here, so nothing is written to the shared staging data; the real
//   write -> outbox -> offer -> repair quote -> Sales chain is covered by test/flow.e2e-spec.ts in brightech-jms).
// - The sales enquiry drawer uses the same kit and wording.
// - An invitation with a logged request shows "Sent to … · logged (automatic sending off)".
import { expect, test } from '@playwright/test';
import { openAs } from './role-smoke';
import { API, apiLogin, expectHealthy } from './support';

type RfqRow = { id: string; rfq_number: string; rfq_status: string };

test.describe('Send to supplier (repair RFQ + sales enquiry, one pattern)', () => {
  test.setTimeout(180_000);

  test('repair RFQ: Supplier Master pick + channel, no typed supplier; send shows "Sent to <supplier>"', async ({ page, request }) => {
    const pur = await apiLogin(request, 'PURCHASE');
    const h = { Authorization: `Bearer ${pur.access_token}` };
    const rfqs = await (await request.get(`${API}/api/rfqs?status=DRAFT,SENT,OFFERS_RECEIVED&page_size=20`, { headers: h })).json() as { rows: RfqRow[] };
    test.skip(!rfqs.rows.length, 'needs an open repair RFQ');
    const rfq = rfqs.rows[0];

    // intercept the send: answer like the server does while automatic sending is off
    let sent: { supplier_ids: string[]; channel: string } | null = null;
    let pickedName = '';
    await page.route('**/api/rfqs/*/supplier-invites', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent = route.request().postDataJSON();
      await route.fulfill({
        status: 201, contentType: 'application/json',
        body: JSON.stringify({
          rfq_id: rfq.id, rfq_number: rfq.rfq_number, invites: [],
          requests: [{ supplier_id: sent!.supplier_ids[0], supplier_name: pickedName, outbox_id: '00000000-0000-4000-8000-000000000000',
            channel: sent!.channel, status: 'SUPPRESSED', recipient_address: null, will_send: false, requested_at: new Date().toISOString(),
            blockers: ['External messages are switched off for this company (Admin › Settings › Notifications).'] }],
        }),
      });
    });
    const errors = await openAs(page, 'PURCHASE', `/p/rfqs/${rfq.id}?tab=suppliers`);
    await expectHealthy(page, errors);
    await expect(page.getByRole('button', { name: /Invite/ })).toHaveCount(0);
    await page.getByTestId('send-to-supplier').click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Send to supplier' }) });
    await expect(d).toBeVisible();
    // no free-typed supplier any more
    await expect(d.getByLabel('Supplier name', { exact: true })).toHaveCount(0);
    await expect(d.getByLabel(/Contact \(email/)).toHaveCount(0);
    await expect(d.getByText('How this works')).toBeVisible();
    await expect(d.getByRole('radio', { name: 'Email' })).toBeVisible();
    await expect(d.getByRole('radio', { name: 'WhatsApp' })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Choose suppliers' })).toBeDisabled();

    const picker = d.getByTestId('supplier-picker');
    await expect(picker.locator('input[type=checkbox]').first()).toBeVisible({ timeout: 20_000 });
    const free = picker.locator('input[type=checkbox]:not([disabled])');
    test.skip(await free.count() === 0, 'every active supplier is already on this RFQ');
    pickedName = (await free.first().getAttribute('aria-label')) ?? '';
    await free.first().check();
    await d.getByRole('radio', { name: 'WhatsApp' }).click();
    await d.getByRole('button', { name: 'Send to 1 supplier' }).click();

    await expect.poll(() => sent).not.toBeNull();
    expect(sent!.channel).toBe('WHATSAPP');
    expect(sent!.supplier_ids).toHaveLength(1);
    await expect(page.getByText(`Sent to ${pickedName}`).first()).toBeVisible();
    await expect(page.getByText(/automatic sending is off/).first()).toBeVisible();
  });

  test('an invitation with a logged request shows "Sent to … · logged"', async ({ page, request }) => {
    const pur = await apiLogin(request, 'PURCHASE');
    const h = { Authorization: `Bearer ${pur.access_token}` };
    const rfqs = await (await request.get(`${API}/api/rfqs?page_size=50`, { headers: h })).json() as { rows: RfqRow[] };
    let found: { id: string; name: string } | null = null;
    for (const r of rfqs.rows) {
      const d = await (await request.get(`${API}/api/rfqs/${r.id}`, { headers: h })).json() as
        { invites: { supplier_name_snapshot: string; quote_request: { status: string } | null }[] };
      const i = d.invites.find((x) => x.quote_request && x.quote_request.status !== 'SENT');
      if (i) { found = { id: r.id, name: i.supplier_name_snapshot }; break; }
    }
    test.skip(!found, 'no RFQ with a logged quotation request yet');
    const errors = await openAs(page, 'PURCHASE', `/p/rfqs/${found!.id}?tab=suppliers`);
    await expectHealthy(page, errors);
    await expect(page.getByTestId('quote-request').filter({ hasText: `Sent to ${found!.name}` }).first()).toContainText('logged (automatic sending off)');
  });

  test('sales enquiry: the same Send to supplier drawer (picker + channel + how it works)', async ({ page, request }) => {
    const pur = await apiLogin(request, 'PURCHASE');
    const h = { Authorization: `Bearer ${pur.access_token}` };
    const list = await (await request.get(`${API}/api/sales-sourcing/enquiries?stage=TO_SEND,AWAITING_QUOTES,READY_TO_PRICE&page_size=5`, { headers: h })).json() as { rows: { id: string }[] };
    test.skip(!list.rows.length, 'needs a sales enquiry that can be sent to suppliers');
    const errors = await openAs(page, 'PURCHASE', `/p/supply/enquiries/${list.rows[0].id}`);
    await expectHealthy(page, errors);
    const btn = page.getByRole('button', { name: 'Send to supplier' });
    await expect(btn).toBeVisible();
    test.skip(await btn.isDisabled(), 'every line is still a new part');
    await btn.click();
    const d = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Send to supplier' }) });
    await expect(d.getByText('How this works')).toBeVisible();
    await expect(d.getByTestId('supplier-picker')).toBeVisible();
    await expect(d.getByRole('radio', { name: 'WhatsApp' })).toBeVisible();
    await d.getByRole('button', { name: 'Cancel' }).click();
  });
});
