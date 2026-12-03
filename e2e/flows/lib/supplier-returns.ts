// BR-13 supplier-return flow helpers (04-supplier-return.spec.ts): the API fast-forward to "goods received on a GRN of a
// supplier PO" (copied from brightech-jms/test/br13.e2e-spec.ts beforeAll: BR-11 sales order -> BR-06 sourcing -> PO ->
// release -> acknowledge -> Stores GRN), plus small UI helpers (evidence files, kit pagination).
import { expect, type Locator, type Page } from '@playwright/test';
import { RUN, apiAs, sql, type Team } from '../fx';

/** A 1x1 PNG (valid magic bytes: POST /uploads sniffs the type). */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const png = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });

/** Picks a file into a (hidden) <input type=file>. */
export async function pickFile(input: Locator, name: string) {
  await input.setInputFiles(png(name));
}

/** The hidden file input that a kit UploadButton clicks (it is the button's preceding sibling). */
export const uploadInputOf = (button: Locator) => button.locator('xpath=preceding-sibling::input[@type="file"][1]');

/** Kit EvidenceUpload inside a drawer: pick the file and wait for "· uploaded". */
export async function evidence(dialog: Locator, name: string, nth = 0) {
  await dialog.locator('input[type=file]').nth(nth).setInputFiles(png(name));
  await expect(dialog.getByText(`${name} · uploaded`)).toBeVisible();
}

/** Walks a kit <Pagination> (Next page) until `row` is visible; fails with `what` if it never shows. */
export async function findOnPages(page: Page, row: Locator, what: string, maxPages = 40) {
  for (let i = 0; i < maxPages; i++) {
    if (await row.first().isVisible()) return;
    const next = page.getByRole('button', { name: 'Next page' });
    if (!(await next.isVisible()) || !(await next.isEnabled())) break;
    await next.click();
    await page.waitForTimeout(300);
  }
  await expect(row.first(), `${what} not found on any page`).toBeVisible();
}

const pastIso = () => new Date(Date.now() - 5000).toISOString();

/** An APPROVED Item Master item (Purchase creates + approves; 12-digit code, cc/ss/tt 02). */
export async function createItem(t: Team, label: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = '020202' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    try {
      const item = await apiAs<{ id: string }>(t.purchase, 'POST', '/masters/items', {
        item_code: code, record_type: 'COMPONENT', standard_name: `Flow relay ${label} ${RUN}`, cc: '02', ss: '02', tt: '02',
        base_uom: 'NOS', use_case: 'flow test', stock_flag: 'STOCK', duplicate_review_note: `flow run ${RUN}`,
      });
      await apiAs(t.purchase, 'POST', `/masters/items/${item.id}/approve`);
      return { id: item.id, code };
    } catch (e) {
      if (!/duplicate|unique/i.test(String(e))) throw e;
    }
  }
  throw new Error('could not allocate a unique item code');
}

type Po = { id: string; po_number: string; lines: { id: string }[] };
type Grn = { id: string; grn_number: string; lines: { id: string }[] };

/**
 * Sales order of `qty` -> sourcing from `supplier` at `rate` rupees/unit -> SALES_ORDER PO -> released + acknowledged ->
 * Stores GRN counting `received` (NOT posted: Stores posts it in the UI).
 */
export async function supplierPoWithGrn(t: Team, o: {
  customerId: string; supplier: { id: string; legal_name: string }; itemId: string; qty: number; rate: number; received: number;
}): Promise<{ po: Po; grn: Grn }> {
  const today = (await sql<{ d: string }>(`SELECT to_char(current_date + 30,'YYYY-MM-DD') AS d`))[0].d;
  const enq = await apiAs(t.sales, 'POST', '/sales-enquiries', {
    customer_id: o.customerId, enquiry_channel: 'EMAIL', enquiry_details: `Need ${o.qty} x relays (flow ${RUN})`,
    source_evidence_uri: `s3://flow/sr-enq-${RUN}.eml`,
    lines: [{ product_description: 'Relay', item_id: o.itemId, requested_qty: o.qty, uom: 'NOS', desired_condition: 'NEW' }],
  });
  const q = await apiAs(t.purchase, 'POST', '/sales-quotes', {
    enquiry_id: enq.id, validity_until: today, payment_terms: '30 days', delivery_terms: 'Ex-works', warranty_terms: '3 months',
    tax_terms: 'GST extra',
  });
  const rev = q.revisions[0];
  const qline = await apiAs(t.purchase, 'POST', `/sales-quote-revisions/${rev.id}/lines`, {
    item_id: o.itemId, product_condition: 'NEW', qty: o.qty, unit_price_paise: o.rate * 100 * 2, list_unit_price_paise: o.rate * 100 * 2,
    manufacturer: 'Flow Mfr', part_number: `RLY-${RUN}`,
  });
  await apiAs(t.purchase, 'POST', `/sales-quote-revisions/${rev.id}/issue`);
  await apiAs(t.sales, 'POST', `/sales-quote-revisions/${rev.id}/dispatch`, { channel: 'EMAIL', recipient: 'buyer@flow.example' });
  await apiAs(t.sales, 'POST', `/sales-quote-revisions/${rev.id}/responses`, { response_kind: 'ACCEPTED' });
  const so = await apiAs(t.sales, 'POST', '/sales-orders', {
    quote_revision_id: rev.id, customer_order_reference: `PO-SR-${RUN}`, lines: [{ quote_line_id: qline.id, accepted_qty: o.qty }],
  });
  const sol = so.lines[0].sales_order_line_id;
  const ev = await apiAs(t.sales, 'POST', `/sales-orders/${so.id}/authorisations`, {
    source_kind: 'CUSTOMER_PO', source_reference: `PO-SR-${RUN}`, received_at: pastIso(), evidence_uri: `s3://flow/sr-po-${RUN}.pdf`,
  });
  await apiAs(t.purchase, 'POST', `/sales-orders/${so.id}/verify`, { authorisation_event_id: ev.id });
  const auth = await apiAs(t.purchase, 'POST', `/sales-order-lines/${sol}/sourcing-authorisations`, {
    quantity: o.qty, supplier_id: o.supplier.id, supplier_name: o.supplier.legal_name, supplier_unit_price: o.rate,
    supplier_offer_evidence_uri: 's3://flow/offer.pdf', comparison_evidence_uri: 's3://flow/cmp.xlsx', selected_rank: 1,
  });
  const po = await apiAs<Po>(t.purchase, 'POST', `/sales-orders/${so.id}/purchase-orders`, { sourcing_authorisation_ids: [auth.id] });
  await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/release`);
  await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/acknowledge`, { supplier_reference: `ACK-SR-${RUN}` });
  const grn = await apiAs<Grn>(t.stores, 'POST', `/purchase-orders/${po.id}/grns`, {
    lines: [{ po_line_id: po.lines[0].id, received_quantity: o.received }],
  });
  return { po, grn };
}
