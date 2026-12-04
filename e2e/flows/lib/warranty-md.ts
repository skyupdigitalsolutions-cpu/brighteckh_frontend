// Helpers for flows 07 (warranty) and 10 (Management read-only + Admin setting). Data is this run's only.
// - apiRepairJob: the flow-01 repair sequence (brightech-jms test/flow.e2e-spec.ts BR-02 -> BR-08) as labelled (api) steps,
//   for flows where the repair job is a PRECONDITION, not the handoff under test. Stops at `until`.
// - Management leakage probes: every visible button / link name on a screen, and every API response body the panel saw.
import { expect, type Page } from '@playwright/test';
import { RUN, apiAs, apiStep, sql, type Panel, type Team } from '../fx';

export type RepairMoney = {
  supplierUnit: number; // rupee decimal, offer line (10 offered) -> PO value 10 x supplierUnit
  matQty: number; matUnit: number; svcUnit: number; // customer quote (rupee decimals)
};
export type RepairSeed = {
  t: Team; cust: { id: string }; sup: { legal_name: string }; asm: { id: string }; rack: { id: string }; item: { bridgeId: string };
};
export type RepairState = {
  jin?: string; job?: string; jobNumber?: string; mr?: string; offerLine?: string; quote?: string; quoteNumber?: string; revision?: string;
  po?: string; poNumber?: string; grn?: string; batch?: string; invoice?: string; invoiceNumber?: string;
};
export type Stage = 'quote' | 'grn' | 'invoice';
const ORDER: Stage[] = ['quote', 'grn', 'invoice'];

/** BR-02 intake through the API: JIN -> 1-unit group of `asm` -> expand -> photo -> verify (Job ID) -> assign. */
export async function apiIntake(seed: RepairSeed, label: string, s: RepairState) {
  const { t } = seed;
  await apiStep(t.purchase, 'JIN → 1-unit equipment group → expand → photo → verify (Job ID) → assign engineer', async () => {
    const jin = await apiAs(t.purchase, 'POST', '/inward-receipts', {
      customer_id: seed.cust.id, receipt_at: new Date().toISOString(), receipt_channel: 'WALK_IN', customer_dc_number: `DC-${label}-${RUN}`,
    });
    const g = await apiAs(t.purchase, 'POST', `/inward-receipts/${jin.id}/equipment-groups`, { assembly_id: seed.asm.id, quantity_received: 1 });
    const ex = await apiAs(t.purchase, 'POST', `/equipment-groups/${g.id}/expand`, { location_id: seed.rack.id, custodian_id: t.purchase.id });
    const unit = ex.units[0].id;
    await apiAs(t.purchase, 'POST', `/equipment-units/${unit}/photos`, { file_uri: `s3://flow/${label}-${RUN}.png`, file_name: 'unit.png' });
    const v = await apiAs(t.purchase, 'POST', `/equipment-units/${unit}/verify`);
    await apiAs(t.purchase, 'POST', `/jobs/${v.job.id}/assign`, { engineer_id: t.engineer.id });
    s.jin = jin.id; s.job = v.job.id; s.jobNumber = v.job.job_number;
  });
}

/**
 * From an assigned job to `until` (flow 01's sequence, all connective): engineer custody + inspection (Purchase accepts) ·
 * MR -> stock check -> RFQ -> offer -> quote -> release -> Sales sends -> ACCEPTED -> authority -> allocate -> authorise ->
 * recheck -> release ['quote'] · PO -> release -> ack -> Stores GRN 10 -> photo -> post ['grn'] · re-authorise -> reserve ->
 * issue -> engineer repair + test PASS -> handoff -> dispatch release -> dispatch batch -> Finance invoice ['invoice'].
 */
export async function apiRepairJob(seed: RepairSeed, m: RepairMoney, s: RepairState, until: Stage) {
  const { t } = seed;
  const job = s.job!;
  const reach = (st: Stage) => ORDER.indexOf(until) >= ORDER.indexOf(st);
  const preTax = m.matQty * m.matUnit + m.svcUnit;
  let report = '';

  await apiStep(t.engineer, 'custody → inspection session → report (+photo) submitted', async () => {
    await apiAs(t.engineer, 'POST', `/jobs/${job}/custody-ack`, { condition_note: 'ok' });
    const sess = await apiAs(t.engineer, 'POST', `/jobs/${job}/inspection-sessions`);
    await apiAs(t.engineer, 'POST', `/inspection-sessions/${sess.id}/stop`);
    const rep = await apiAs(t.engineer, 'POST', `/jobs/${job}/inspection-reports`);
    await apiAs(t.engineer, 'POST', `/inspection-reports/${rep.id}/media`, { media_type: 'PHOTO', file_uri: `s3://flow/insp-${RUN}.png`, file_name: 'insp.png' });
    await apiAs(t.engineer, 'POST', `/inspection-reports/${rep.id}/submit`, { inspection_description: 'DC bus capacitors failed', outcome: 'REPAIR_REQUIRED' });
    report = rep.id;
  });
  await apiStep(t.purchase, 'accepts the inspection report', async () => {
    const rv = await apiAs(t.purchase, 'POST', `/inspection-reports/${report}/review`, { decision: 'ACCEPT' });
    expect(rv.version.version_status).toBe('ACCEPTED');
  });
  await apiStep(t.engineer, `raises + submits the material request (${m.matQty} parts)`, async () => {
    s.mr = (await apiAs(t.engineer, 'POST', `/jobs/${job}/material-requests`, { priority: 'NORMAL' })).id;
    await apiAs(t.engineer, 'POST', `/material-requests/${s.mr}/lines`, { item_bridge_id: seed.item.bridgeId, quantity: m.matQty });
    await apiAs(t.engineer, 'POST', `/material-requests/${s.mr}/submit`);
  });
  await apiStep(t.purchase, 'stock check → RFQ → supplier offer (valid) → quote → release to Sales', async () => {
    await apiAs(t.purchase, 'POST', `/material-requests/${s.mr}/start-processing`);
    await apiAs(t.purchase, 'POST', `/jobs/${job}/stock-checks`, { material_request_id: s.mr });
    const sh = await apiAs(t.purchase, 'GET', `/jobs/${job}/shortages`);
    const rfq = await apiAs(t.purchase, 'POST', `/jobs/${job}/rfqs`, { lines: [{ shortage_source_id: sh[0].id, technical_specification: '470uF 450V 105C' }] });
    const inv = await apiAs(t.purchase, 'POST', `/rfqs/${rfq.id}/supplier-invites`, { supplier_name_snapshot: seed.sup.legal_name });
    await apiAs(t.purchase, 'POST', `/rfqs/${rfq.id}/offers`, {
      supplier_invite_id: inv.id, lines: [{ rfq_line_id: rfq.lines[0].id, offered_quantity: 10, quoted_unit_price: m.supplierUnit }],
    });
    s.offerLine = (await apiAs(t.purchase, 'GET', `/rfqs/${rfq.id}`)).offers[0].lines[0].id;
    await apiAs(t.purchase, 'POST', `/offer-lines/${s.offerLine}/mark-validity`, { valid: true });
    const q = await apiAs(t.purchase, 'POST', `/jobs/${job}/quotes`, {
      quote_type: 'ITEM', reference_offer_line_id: s.offerLine, procurement_offer_line_id: s.offerLine,
      lines: [
        { line_type: 'MATERIAL', line_description: 'DC bus capacitor 470uF', quantity: m.matQty, uom: 'NOS', net_unit_price_pre_tax: m.matUnit },
        { line_type: 'REPAIR_SERVICE', line_description: 'Drive repair and load test', quantity: 1, uom: 'NOS', net_unit_price_pre_tax: m.svcUnit },
      ],
    });
    expect(Number(q.revision.revised_pre_tax)).toBe(preTax);
    s.quote = q.id; s.revision = q.revision.id;
    s.quoteNumber = (await apiAs(t.purchase, 'GET', `/quotes/${s.quote}`)).quote_number;
    await apiAs(t.purchase, 'POST', `/quotes/${s.quote}/release-to-sales`, { assigned_sales_id: t.sales.id });
  });
  await apiStep(t.sales, 'sends the quote and records the customer ACCEPTED response', async () => {
    await apiAs(t.sales, 'POST', `/quotes/${s.quote}/send`);
    await apiAs(t.sales, 'POST', `/jobs/${job}/quote-responses`, { br04_quote_revision_id: s.revision, response_type: 'ACCEPTED', response_channel: 'EMAIL' });
  });
  await apiStep(t.purchase, 'customer authority (email) → allocate → verify → authorise → recheck → release', async () => {
    const o = await apiAs(t.purchase, 'POST', `/jobs/${job}/customer-authority`, {
      authority_type: 'EMAIL_AUTHORISATION', customer_email_sender: 'buyer@example.com', customer_email_received_at: new Date().toISOString(),
    });
    await apiAs(t.purchase, 'POST', `/customer-authority/${o.id}/verify`, {});
    const resp = (await apiAs(t.purchase, 'GET', `/jobs/${job}/quote-responses`))[0];
    const alloc = await apiAs(t.purchase, 'POST', `/jobs/${job}/order-allocations`, {
      order_id: o.id, quote_revision_ref_id: resp.quote_revision_id, allocated_pre_tax: preTax,
    });
    await apiAs(t.purchase, 'POST', `/order-allocations/${alloc.id}/verify`);
    await apiAs(t.purchase, 'POST', `/jobs/${job}/authorisations`, { order_job_allocation_id: alloc.id });
    await apiAs(t.purchase, 'POST', `/jobs/${job}/stock-rechecks`, { material_request_id: s.mr });
    await apiAs(t.purchase, 'POST', `/jobs/${job}/release`, { release_notes: 'flow' });
  });
  if (!reach('grn')) return;

  await apiStep(t.purchase, 'supplier PO from the valid offer → release → acknowledge', async () => {
    const po = await apiAs(t.purchase, 'POST', `/jobs/${job}/purchase-orders`, { offer_line_ids: [s.offerLine] });
    await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/release`);
    await apiAs(t.purchase, 'POST', `/purchase-orders/${po.id}/acknowledge`, { supplier_reference: `SO-${RUN}` });
    s.po = po.id; s.poNumber = po.po_number ?? (await apiAs(t.purchase, 'GET', `/purchase-orders/${po.id}`)).po_number;
    (s as Record<string, unknown>).poLine = po.lines[0].id;
  });
  await apiStep(t.stores, 'GRN of 10 → line photo → post (10 accepted → main store)', async () => {
    const grn = await apiAs(t.stores, 'POST', `/purchase-orders/${s.po}/grns`, {
      lines: [{ po_line_id: (s as Record<string, unknown>).poLine, received_quantity: 10 }],
    });
    s.grn = grn.id;
    await apiAs(t.stores, 'POST', `/grn-lines/${grn.lines[0].id}/media`, { file_uri: `s3://flow/grn-${RUN}.png`, file_name: 'grn.png' });
    await apiAs(t.stores, 'POST', `/grn-lines/${grn.lines[0].id}/post`, { accepted_quantity: 10, rejected_quantity: 0, held_quantity: 0 });
  });
  if (!reach('invoice')) return;

  await apiStep(t.purchase, `re-authorise → recheck → release → reserve ${m.matQty} → issue to the engineer`, async () => {
    const alloc = (await apiAs(t.purchase, 'GET', `/jobs/${job}/order-allocations`))[0];
    await apiAs(t.purchase, 'POST', `/jobs/${job}/authorisations`, { order_job_allocation_id: alloc.id });
    const rc = (await apiAs(t.purchase, 'POST', `/jobs/${job}/stock-rechecks`, { material_request_id: s.mr })).lines[0];
    await apiAs(t.purchase, 'POST', `/jobs/${job}/release`, { release_notes: 'post-GRN' });
    const r = await apiAs(t.purchase, 'POST', `/jobs/${job}/reservations`, { stock_recheck_line_id: rc.id, reserved_quantity: m.matQty });
    const iss = await apiAs(t.purchase, 'POST', `/jobs/${job}/material-issues`, { br05_material_reservation_id: r.id });
    expect(iss.issue_status).toBe('ISSUED');
    (s as Record<string, unknown>).issue = iss.id;
  });
  await apiStep(t.engineer, 'acknowledges parts → repair session → repair report → test PASS → handoff', async () => {
    await apiAs(t.engineer, 'POST', `/material-issues/${(s as Record<string, unknown>).issue}/acknowledge`, {});
    const rs = await apiAs(t.engineer, 'POST', `/jobs/${job}/repair-sessions`);
    await apiAs(t.engineer, 'POST', `/repair-sessions/${rs.id}/stop`);
    await apiAs(t.engineer, 'POST', `/jobs/${job}/repair-report`, { work_performed: 'Replaced DC bus capacitors' });
    const tr = await apiAs(t.engineer, 'POST', `/jobs/${job}/test-runs`, { test_procedure: 'Full-load run 30 min' });
    await apiAs(t.engineer, 'POST', `/test-runs/${tr.id}/result`, { result: 'PASS', observations: 'no trips' });
    await apiAs(t.engineer, 'POST', `/jobs/${job}/technical-handoff`, { note: 'ready' });
  });
  await apiStep(t.purchase, 'dispatch release → dispatch batch + Job Work challan', async () => {
    await apiAs(t.purchase, 'POST', `/jobs/${job}/dispatch-release`, { note: 'release' });
    const b = await apiAs(t.purchase, 'POST', '/dispatch-batches', {
      customer_id: seed.cust.id, carrier_name: 'Flow Carrier', destination_address: 'Flow customer site', job_ids: [job],
    });
    const d = await apiAs(t.purchase, 'POST', `/dispatch-batches/${b.id}/dispatch`, { carrier_reference: `AWB-${RUN}` });
    expect(d.batch.batch_status).toBe('DISPATCHED');
    s.batch = b.id;
  });
  await apiStep(t.finance, 'issues the repair tax invoice', async () => {
    const inv = await apiAs(t.finance, 'POST', '/invoices', { job_ids: [job] });
    expect(inv.invoice_status).toBe('ISSUED');
    s.invoice = inv.id; s.invoiceNumber = inv.invoice_number;
  });
}

/** Proof of delivery at a time between dispatch and DB now() (as brightech-jms test/flow.e2e-spec.ts). Returns the POD date. */
export async function podTimeFor(batchId: string): Promise<string> {
  const r = (await sql<{ t: Date }>(
    `SELECT dispatched_at + (now() - dispatched_at) / 2 AS t FROM br08_dispatch_batches WHERE id=$1`, [batchId]))[0];
  return r.t.toISOString();
}

/** `date` + `months` as YYYY-MM-DD, computed by Postgres (same date arithmetic as the 028 trigger). */
export async function addMonths(date: string, months: number): Promise<string> {
  return (await sql<{ d: string }>(`SELECT ($1::date + make_interval(months => $2::int))::date::text AS d`, [date, months]))[0].d;
}

// ------------------------------------------------------------------ Management read-only / no-cost probes

/** Accessible names of every visible button and link on the page (nav pills included), trimmed. */
export async function controlNames(page: Page): Promise<{ buttons: string[]; links: string[] }> {
  await page.waitForLoadState('networkidle').catch(() => { /* long-poll: fall through */ });
  // One snapshot per role (evaluateAll): a list re-rendering mid-scan cannot detach a handle we still hold.
  const names = (role: 'button' | 'link') => page.getByRole(role).evaluateAll((els) => els
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })
    .map((e) => (e.getAttribute('aria-label') ?? (e as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()));
  return { buttons: await names('button'), links: await names('link') };
}

/** Any button / link whose name is an action word (Assign, Release, Post, Create, Edit, Save, Issue, Approve...). */
export const ACTION_WORDS =
  /\b(assign|reassign|release|post|create|new|add|edit|save|issue|approve|reject|send|verify|authori[sz]e|accept|cancel|delete|record|submit|acknowledge|receive|mark|allocate|reserve|start|stop|upload|return|revise|discard)\b/i;

/**
 * Collects every API response body the panel sees (JSON / text) so a step can assert no supplier-cost string reached the
 * browser at all (stronger than the visible text). `take()` returns and clears what was collected.
 */
export function watchResponses(panel: Panel, apiBase: string) {
  const pending: Promise<{ url: string; body: string }>[] = [];
  panel.page.on('response', (r) => {
    if (!r.url().startsWith(`${apiBase}/api/`) || r.request().method() === 'OPTIONS') return;
    pending.push(r.text().then((body) => ({ url: `${r.request().method()} ${r.url().slice(apiBase.length)}`, body })).catch(() => ({ url: r.url(), body: '' })));
  });
  return {
    async take() {
      const all = await Promise.all(pending.splice(0));
      return all;
    },
  };
}
