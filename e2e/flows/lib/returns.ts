// BR-12 flow helpers (e2e/flows/03-customer-return.spec.ts): the precondition fast-forward (one BR-11 product sale for this
// run's customer, dispatched + POD-delivered + invoiced as PRODUCT_SALES, partly paid) through the live API, mirroring the
// backend's own test/br12.e2e-spec.ts beforeAll. Config rows are INSERTED only when UNSET (never changed) and reported back.
import { expect, test, type Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { RUN, apiAs, companyId, idemKey, sql, todayIst, type Team } from '../fx';

/** 1x1 transparent PNG (valid file for POST /uploads). */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const png = (name = 'r.png') => ({ name, mimeType: 'image/png', buffer: PNG });

/** Config the precondition needs; inserted only when the row / value is missing. Returns what was inserted. */
export async function ensureSaleConfig(team: Team): Promise<string[]> {
  const co = await companyId();
  const inserted: string[] = [];
  // BR-11 11C-07 invoice trigger + 026 advance policy (unset on the disposable seed -> product invoice is CLIENT-UNCONFIRMED)
  const pol = await sql(
    `INSERT INTO br11_company_policies(company_id,invoice_trigger,requires_full_payment_for_closure,advance_policy,note,updated_by_id)
     VALUES ($1,'DELIVERY',false,'NONE',$2,$3) ON CONFLICT (company_id) DO NOTHING RETURNING company_id`,
    [co, `flow 03 (${RUN}): inserted because unset`, team.admin.id]);
  if (pol.length) inserted.push(`br11_company_policies(company BLR): invoice_trigger=DELIVERY, requires_full_payment_for_closure=false, advance_policy=NONE`);
  // BR-12 values the flow relies on must already be set by the client-config seed (asserted, never changed)
  const cfg = (await sql<{ w: number | null; f: string | null; r: string | null }>(
    `SELECT customer_return_window_days AS w, return_freight_payer AS f, customer_return_authority_role AS r
       FROM company_policy_config WHERE company_id=$1`, [co]))[0];
  expect(cfg, 'company_policy_config row (client-config seed)').toBeTruthy();
  expect(cfg.r, 'customer_return_authority_role (client value PURCHASE)').toBe('PURCHASE');
  expect(cfg.w, 'customer_return_window_days').not.toBeNull();
  expect(cfg.f, 'return_freight_payer').not.toBeNull();
  const gst = await sql(`SELECT 1 FROM br08_gst_rate_config WHERE is_active AND quote_line_type='PRODUCT_SALE'`);
  expect(gst.length, 'active PRODUCT_SALE GST rate (client-config seed)').toBe(1);
  // BR-08 entity profile fields an invoice needs: fill only the missing ones
  const prof = await apiAs(team.finance, 'GET', '/br08/entity-profile');
  const patch: Record<string, string> = {};
  if (!prof.gstin) patch.gstin = '29AAACB0000B1Z5';
  if (!prof.registered_address) patch.registered_address = 'Flow test address, Bengaluru';
  if (!prof.bank_name) patch.bank_name = 'Flow Test Bank';
  if (!prof.bank_account_no) patch.bank_account_no = '000111222333';
  if (!prof.bank_ifsc) patch.bank_ifsc = 'HDFC0000001';
  if (Object.keys(patch).length) {
    await apiAs(team.admin, 'PUT', '/br08/entity-profile', patch);
    inserted.push(`br08 entity profile (was unset): ${Object.keys(patch).join(', ')}`);
  }
  return inserted;
}

/** An APPROVED stock item of this run (BR-01 Item Master; the bridge row syncs by trigger). */
export async function createItem(team: Team, label: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = '020202' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    try {
      const item = await apiAs(team.purchase, 'POST', '/masters/items', {
        item_code: code, record_type: 'COMPONENT', standard_name: `Flow ${label} ${RUN}`, cc: '02', ss: '02', tt: '02', base_uom: 'NOS',
        use_case: 'flow test', stock_flag: 'STOCK', duplicate_review_note: `flow run ${RUN}`,
      });
      // product HSN is per item (026) and POST /masters/items takes none: this run's own item gets one directly
      await sql(`UPDATE fdn_item_master SET hsn_tax='8532' WHERE id=$1`, [item.id]);
      await apiAs(team.purchase, 'POST', `/masters/items/${item.id}/approve`);
      return { id: item.id as string, code };
    } catch (e) {
      if (/duplicate|unique/i.test(String(e))) continue;
      throw e;
    }
  }
  throw new Error('could not allocate a unique item code');
}

export type Sale = {
  item: { id: string; code: string }; soId: string; soNumber: string; solId: string; invoiceId: string; invoiceNumber: string;
  invoiceTotalPaise: number;
};

/**
 * One BR-11 sale of `qty` x `pricePaise` (+ 9 % CGST + 9 % SGST): enquiry -> quote -> issue -> dispatch -> accept -> SO ->
 * customer-PO authorisation -> verify -> reserve -> outward -> pick -> packing evidence -> dispatch -> POD -> PRODUCT_SALES
 * invoice. Same sequence as brightech-jms test/br12.e2e-spec.ts beforeAll.
 */
export async function productSale(team: Team, customerId: string, qty: number, pricePaise: number): Promise<Sale> {
  const P = team.purchase; const S = team.sales; const F = team.finance;
  const co = await companyId();
  const item = await createItem(team, 'rma-product');
  const main = (await sql<{ id: string }>(`SELECT id FROM fdn_inventory_locations WHERE company_id=$1 AND role='MAIN_STORE' ORDER BY code LIMIT 1`, [co]))[0].id;
  await apiAs(P, 'POST', '/inventory/receipts', {
    company_id: co, item_id: item.id, uom: 'NOS', qty: qty + 5, to_location_id: main, reference_id: randomUUID(),
  }, { idem: true });
  const validity = (await sql<{ d: string }>(`SELECT to_char(br08_local_today($1)+30,'YYYY-MM-DD') AS d`, [co]))[0].d;
  const enq = await apiAs(S, 'POST', '/sales-enquiries', {
    customer_id: customerId, enquiry_channel: 'EMAIL', enquiry_details: `Need ${qty} x capacitors (${RUN})`,
    source_evidence_uri: `s3://flow/r12-enq-${RUN}.eml`,
    lines: [{ product_description: 'Capacitor', item_id: item.id, requested_qty: qty, uom: 'NOS', desired_condition: 'NEW' }],
  });
  const q = await apiAs(P, 'POST', '/sales-quotes', {
    enquiry_id: enq.id, validity_until: validity, payment_terms: '30 days', delivery_terms: 'Ex-works', warranty_terms: '3 months', tax_terms: 'GST extra',
  });
  const rev = q.revisions[0];
  const qline = await apiAs(P, 'POST', `/sales-quote-revisions/${rev.id}/lines`, {
    item_id: item.id, product_condition: 'NEW', qty, unit_price_paise: pricePaise, list_unit_price_paise: pricePaise + 15000,
    manufacturer: 'Flow Mfr', part_number: 'CAP-R12',
  });
  await apiAs(P, 'POST', `/sales-quote-revisions/${rev.id}/issue`);
  await apiAs(S, 'POST', `/sales-quote-revisions/${rev.id}/dispatch`, { channel: 'EMAIL', recipient: 'buyer@flow.example' });
  await apiAs(S, 'POST', `/sales-quote-revisions/${rev.id}/responses`, { response_kind: 'ACCEPTED' });
  const so = await apiAs(S, 'POST', '/sales-orders', {
    quote_revision_id: rev.id, customer_order_reference: `PO-R12-${RUN}`, lines: [{ quote_line_id: qline.id, accepted_qty: qty }],
  });
  const solId = so.lines[0].sales_order_line_id as string;
  const ev = await apiAs(S, 'POST', `/sales-orders/${so.id}/authorisations`, {
    source_kind: 'CUSTOMER_PO', source_reference: `PO-R12-${RUN}`, received_at: new Date(Date.now() - 5000).toISOString(),
    evidence_uri: `s3://flow/r12-po-${RUN}.pdf`,
  });
  await apiAs(P, 'POST', `/sales-orders/${so.id}/verify`, { authorisation_event_id: ev.id });
  const res = await apiAs(P, 'POST', `/sales-order-lines/${solId}/reservations`, { qty }, { idem: true });
  const out = await apiAs(P, 'POST', '/sales-outwards', {
    customer_id: customerId, dispatch_mode: 'COURIER', carrier_name: 'Flow Courier', recipient_name: 'Flow Stores',
    destination_address: 'Flow customer site', lines: [{ reservation_request_id: res.id }],
  });
  const ol = out.lines[0].id;
  await apiAs(P, 'POST', `/sales-outward-lines/${ol}/pick`, { verification_note: `qty ${qty} checked` });
  await apiAs(P, 'POST', `/sales-outward-lines/${ol}/packing-evidence`, { evidence_kind: 'PHOTO', file_uri: `s3://flow/r12-pack-${RUN}.jpg`, file_name: 'p.jpg' });
  await apiAs(P, 'POST', `/sales-outwards/${out.id}/dispatch`, { tracking_reference: `AWB-R12-${RUN}` });
  const dispatchedAt = (await sql<{ t: Date }>(`SELECT dispatched_at + interval '1 millisecond' AS t FROM br11_outward_batches WHERE id=$1`, [out.id]))[0].t;
  await apiAs(P, 'POST', `/sales-outward-lines/${ol}/delivery`, {
    delivery_status: 'DELIVERED', delivered_qty: qty, received_by_name: 'Flow Stores', delivered_at: new Date(dispatchedAt).toISOString(),
    pod_uri: `s3://flow/r12-pod-${RUN}.pdf`,
  });
  const inv = await apiAs(F, 'POST', '/sales-invoices', { sales_order_id: so.id }, { idem: idemKey() });
  const soRow = (await sql<{ n: string; s: string }>(`SELECT sales_order_number AS n, status AS s FROM br11_sales_orders WHERE id=$1`, [so.id]))[0];
  const invRow = (await sql<{ n: string; t: string; ty: string }>(
    `SELECT invoice_number AS n, total_paise::text AS t, invoice_type AS ty FROM br08_invoices WHERE id=$1`, [inv.id]))[0];
  expect(invRow.ty, 'precondition invoice type').toBe('PRODUCT_SALES');
  return { item, soId: so.id, soNumber: soRow.n, solId, invoiceId: inv.id, invoiceNumber: invRow.n, invoiceTotalPaise: Number(invRow.t) };
}

/** BR-08 customer receipt allocated to the invoice (Finance). */
export async function payInvoice(team: Team, customerId: string, invoiceId: string, amountPaise: number, ref: string) {
  return apiAs(team.finance, 'POST', '/payments', {
    customer_id: customerId, amount_paise: amountPaise, received_on: todayIst(), payment_mode: 'NEFT',
    payment_reference: `UTR-R12-${ref}-${RUN}`, allocations: [{ invoice_id: invoiceId, amount_paise: amountPaise }],
  });
}

/**
 * Soft layout check: `field` must be usably wide (>= 24 px) and lie inside the drawer `dialog` horizontally (a field squeezed to 0 or pushed past the drawer's clipped edge
 * cannot be seen or clicked by a user). Recorded as a soft failure + a `bug` annotation so the flow keeps going and still fails.
 */
export async function softInsideDrawer(dialog: Locator, field: Locator, what: string, where: string) {
  const [d, f] = [await dialog.boundingBox(), await field.boundingBox()];
  const inside = !!d && !!f && f.width >= 24 && f.x >= d.x && f.x + f.width <= d.x + d.width + 0.5;
  if (!inside) {
    test.info().annotations.push({ type: 'bug', description: `${what} is squeezed to ${f?.width.toFixed(0)}px / pushed outside the drawer (x ${f?.x.toFixed(0)}..${f ? (f.x + f.width).toFixed(0) : '?'} vs drawer ${d?.x.toFixed(0)}..${d ? (d.x + d.width).toFixed(0) : '?'}): ${where}` });
  }
  expect.soft(inside, `LAYOUT BUG: ${what} is not visible/usable in the drawer (squeezed or clipped) — ${where}`).toBe(true);
  return inside;
}
