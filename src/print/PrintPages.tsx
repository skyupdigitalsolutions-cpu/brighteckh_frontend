// Every printable document, each rendered with the shared PrintableDocument inside PrintFrame (no app shell).
// Routes: src/print/routes.tsx. Data comes from the same reads as the detail screens; nothing is computed that the API
// does not already state (quote totals stay as the existing preview shows them: open decision G-D-2).
import { useParams, useSearchParams } from 'react-router-dom';
import { enumLabel, formatDate, formatINR, formatPaise, formatQty, paiseOr0 } from '../lib/format';
import { useCustomerContext, type CustomerCtx } from '../ui/desktop/CustomerContext';
import { rupeeTextToPaise, useBatch, useChallan, useCreditNote, useInvoicePrint, useRepairInvoice, useReceipt as useMoneyReceipt } from '../pages/billing/api';
import { useOutward, useQuote as useProductQuote } from '../pages/supply/api';
import { lineLabel, useOutwardContext } from '../pages/supply/outward/data';
import { useJob, useQuote as useRepairQuote, useReceipt as useInwardReceipt } from '../pages/purchase/api';
import { lineAmount, qtyUom } from '../pages/sales/quote/api';
import { usePoDetail } from '../pages/purchase/orders/api';
import { useGrn } from '../pages/stores/api';
import { useSupplier } from '../pages/masters/api';
import { useOutsourcing } from '../pages/purchase/outsourcing/api';
import { useCreditNote as useSalesReturnCreditNote } from '../pages/returns/api';
import { PrintableDocument, type DocColumn, type DocParty, type Issuer } from './PrintableDocument';
import { PrintFrame, mergeQ, useIssuer } from './PrintFrame';
import { joinRefs } from '../ui/references';

const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const stateLine = (name: unknown, code: unknown) => (s(name) || s(code) ? `State ${s(name) ?? ''}${s(code) ? ` (${s(code)})` : ''}`.replace('State  (', 'State (') : null);
const gstinLine = (g: unknown) => (s(g) ? `GSTIN ${s(g)}` : null);
const contactLine = (c?: CustomerCtx | null) =>
  c ? [s(c.contact_person), s(c.mobile), s(c.email)].filter(Boolean).join(' · ') || null : null;
const customerParty = (label: string, name: string | null | undefined, c?: CustomerCtx | null, extra: (string | null)[] = []): DocParty => ({
  label,
  name: name ?? c?.customer_name ?? '—',
  lines: [...extra, s(c?.billing_address), gstinLine(c?.gstin), stateLine(c?.state_name, c?.state_code), contactLine(c)].filter(Boolean) as string[],
});
const issuerParty = (label: string, i: Issuer): DocParty => ({ label, name: i.name, lines: [i.address ?? null, gstinLine(i.gstin), i.state ?? null].filter(Boolean) as string[] });
const noIssuer: Issuer = { name: '' };
const gstRate = (l: { cgst_rate?: string | null; sgst_rate?: string | null; igst_rate?: string | null }) => {
  const n = Number(l.igst_rate ?? 0) || Number(l.cgst_rate ?? 0) + Number(l.sgst_rate ?? 0);
  return n ? `${n}%` : '—';
};

// ------------------------------------------------------------------ 1b. Job-work challan to an external vendor (052)
export function VendorChallanPrint() {
  const { id = '' } = useParams();
  const q = useOutsourcing(id);
  const o = q.data;
  return (
    <PrintFrame title="Delivery challan" q={q} docTitle={o?.challan_number ?? undefined}>
      {() => {
        if (!o?.challan_number) return <p className="text-[14px] text-[#5c5c66]">This send-out has not been shipped, so it has no challan yet.</p>;
        const from = (o.consignor_snapshot ?? {}) as unknown as Party;
        const to = (o.consignee_snapshot ?? {}) as unknown as Party & { supplier_code?: string; contact_person?: string | null; mobile?: string | null };
        const lines = (o.lines_snapshot ?? []) as unknown as DcLine[];
        const issuer: Issuer = { name: from.legal_name ?? '', address: from.address, gstin: from.gstin, state: stateLine(from.state_name, from.state_code)?.replace('State ', '') };
        const cols: DocColumn<DcLine>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'job', label: 'Job', mono: true, width: '130px', render: (l) => l.job_number },
          { key: 'eq', label: 'Equipment', render: (l) => [l.assembly_code, l.assembly_name].filter(Boolean).join(' · ') },
          { key: 'sn', label: 'Serial no.', render: (l) => l.serial_number ?? '—' },
          { key: 'q', label: 'Qty', align: 'right', width: '70px', render: (l) => `${l.quantity} ${l.uom}` },
        ];
        return (
          <PrintableDocument issuer={issuer} title="Delivery challan" number={o.challan_number}
            subtitle="Job work: customer-owned equipment sent to a job worker for repair and return. Not a sale."
            parties={[issuerParty('From (consignor)', issuer), {
              label: 'To (job worker)', name: to.name ?? o.vendor_name,
              lines: [to.supplier_code ? `Supplier ${to.supplier_code}` : null, s(to.address), gstinLine(to.gstin) ?? 'GSTIN not registered',
                stateLine(to.state_name, to.state_code), [s(to.contact_person), s(to.mobile)].filter(Boolean).join(' · ') || null].filter(Boolean) as string[],
            }]}
            meta={[
              { label: 'Challan no.', value: o.challan_number, mono: true },
              { label: 'Date', value: formatDate(o.challan_date) },
              { label: 'Carrier', value: o.carrier_name ?? '—' },
              { label: 'Carrier ref.', value: o.carrier_reference ?? '—' },
              { label: 'Expected back', value: formatDate(o.expected_return_date) },
            ]}
            columns={cols} rows={lines} rowKey={(l) => String(l.line_no)}
            signatures={["Job worker's signature and date", `For ${from.legal_name ?? ''}`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 1. Delivery challan (job work, BR-08)
type Party = { legal_name?: string; name?: string; gstin?: string | null; state_code?: string | null; state_name?: string | null; address?: string | null; customer_code?: string };
type DcLine = { line_no: number; job_number: string; assembly_code?: string; assembly_name?: string; serial_number?: string | null; quantity: number; uom: string };

export function DispatchChallanPrint() {
  const { batchId = '' } = useParams();
  const bq = useBatch(batchId);
  const dcId = bq.data?.delivery_challan?.id;
  const cq = useChallan(dcId);
  const q = mergeQ(bq, !!dcId && cq);
  const dc = cq.data;
  return (
    <PrintFrame title="Delivery challan" q={q} docTitle={dc?.challan_number}>
      {() => {
        if (!dc) return <p className="text-[14px] text-[#5c5c66]">This batch has not been dispatched, so it has no challan yet.</p>;
        const from = dc.consignor_snapshot as unknown as Party;
        const to = dc.consignee_snapshot as unknown as Party;
        const carrier = dc.carrier_snapshot as unknown as { carrier_name?: string; carrier_reference?: string | null };
        const lines = dc.lines_snapshot as unknown as DcLine[];
        const dcRefs = ((dc as { customer_refs?: { job_number: string; customer_dc_number?: string | null; customer_order_ref?: string | null }[] }).customer_refs) ?? [];
        const issuer: Issuer = { name: from.legal_name ?? '', address: from.address, gstin: from.gstin, state: stateLine(from.state_name, from.state_code)?.replace('State ', '') };
        const cols: DocColumn<DcLine>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'job', label: 'Job', mono: true, width: '130px', render: (l) => l.job_number },
          { key: 'eq', label: 'Equipment', render: (l) => [l.assembly_code, l.assembly_name].filter(Boolean).join(' · ') },
          { key: 'sn', label: 'Serial no.', render: (l) => l.serial_number ?? '—' },
          // 057: the customer's own DC / PO numbers, read live from the inward receipt / customer order (never typed here)
          { key: 'cref', label: 'Your DC / PO', render: (l) => {
            const r = dcRefs.find((x) => x.job_number === l.job_number);
            return [r?.customer_dc_number ? `DC ${r.customer_dc_number}` : null, r?.customer_order_ref ? `PO ${r.customer_order_ref}` : null].filter(Boolean).join(' · ') || '—';
          } },
          { key: 'q', label: 'Qty', align: 'right', width: '70px', render: (l) => `${l.quantity} ${l.uom}` },
        ];
        return (
          <PrintableDocument issuer={issuer} title="Delivery challan" number={dc.challan_number}
            subtitle="Job work: customer-owned equipment returned after repair. Not a sale."
            parties={[issuerParty('From (consignor)', issuer), { label: 'To (consignee)', name: to.name ?? '—', lines: [to.customer_code ? `Customer ${to.customer_code}` : null, s(to.address), gstinLine(to.gstin) ?? 'GSTIN not registered', stateLine(to.state_name, to.state_code)].filter(Boolean) as string[] }]}
            meta={[
              { label: 'Challan no.', value: dc.challan_number, mono: true },
              { label: 'Date', value: formatDate(dc.challan_date) },
              { label: 'Carrier', value: carrier.carrier_name ?? '—' },
              { label: 'Carrier ref.', value: carrier.carrier_reference ?? '—' },
            ]}
            columns={cols} rows={lines} rowKey={(l) => String(l.line_no)}
            signatures={["Receiver's signature and date", `For ${from.legal_name ?? ''}`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 2. Delivery challan (product sale, BR-11 SOUT)
export function SalesChallanPrint() {
  const { outwardId = '' } = useParams();
  const oq = useOutward(outwardId);
  const o = oq.data;
  const ctx = useOutwardContext(o);
  const cq = useCustomerContext(o?.customer_id);
  const issuer = useIssuer();
  const number = o?.outward_number ?? null;
  return (
    <PrintFrame title="Delivery challan" q={mergeQ(oq, !!o && cq)} docTitle={number ?? (o ? 'Draft outward' : null)}>
      {() => {
        const out = o!;
        const copy = out.status === 'DRAFT' ? 'Draft: not dispatched' : out.status === 'CANCELLED' ? 'Cancelled' : undefined;
        type L = typeof out.lines[number];
        const cols: DocColumn<L>[] = [
          { key: 'n', label: '#', width: '28px', render: (_l, i) => i + 1 },
          { key: 'item', label: 'Item', render: (l) => (
            <>
              <span>{lineLabel(l, ctx.lines[l.sales_order_line_id])}</span>
              {l.part_number && <span className="block text-[11px] text-[#5c5c66]">P/N {l.part_number}</span>}
            </>
          ) },
          { key: 'so', label: 'Sales order', mono: true, width: '120px', render: (l) => ctx.lines[l.sales_order_line_id]?.orderNumber ?? '—' },
          { key: 'sn', label: 'Serial nos.', render: (l) => (l.serial_numbers as string | null) ?? '—' },
          { key: 'q', label: 'Qty', align: 'right', width: '80px', render: (l) => formatQty(l.outward_qty, l.uom) },
        ];
        return (
          <PrintableDocument issuer={issuer ?? noIssuer} title="Delivery challan" number={number ?? 'Number at dispatch'} copy={copy}
            subtitle="Sale of goods. Tax invoice issued separately."
            parties={[issuerParty('From (consignor)', issuer ?? noIssuer),
              customerParty('To (consignee)', ctx.customerName, cq.data, [out.recipient_name ? `Attn: ${out.recipient_name}` : null, s(out.destination_address) ? `Ship to: ${out.destination_address}` : null])]}
            meta={[
              { label: 'Challan no.', value: number ?? '—', mono: true },
              { label: 'Date', value: formatDate(out.dispatched_at ?? out.created_at) },
              { label: 'Mode', value: enumLabel(out.dispatch_mode ?? '—') },
              { label: 'Carrier', value: out.carrier_name ?? '—' },
              { label: 'Tracking ref.', value: out.tracking_reference ?? '—', mono: true },
              { label: 'Sales order', value: ctx.orderNumbers.join(', ') || '—', mono: true },
              { label: 'Your PO', value: joinRefs((out.orders ?? []).map((x) => x.customer_reference)), mono: true },
            ]}
            columns={cols} rows={out.lines} rowKey={(l) => l.id}
            signatures={["Receiver's signature and date", `For ${issuer?.name ?? ''}`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 3. Tax invoice / cash bill (repair + product)
const COPY_LABEL: Record<string, string> = { ORIGINAL: 'Original for recipient', DUPLICATE: 'Duplicate for transporter', TRIPLICATE: 'Triplicate for supplier' };
type InvLine = { id: string; line_no: number; description: string; hsn_sac: string; quantity: string; uom: string; rate_paise: string | null; taxable_paise: string; cgst_rate?: string | null; sgst_rate?: string | null; igst_rate?: string | null; part_number?: string | null };

export function InvoicePrint() {
  const { invoiceId = '' } = useParams();
  const q = useInvoicePrint(invoiceId);
  return (
    <PrintFrame title="Invoice" q={q} docTitle={q.data?.document.invoice_number}>
      {() => {
        const p = q.data!;
        const d = p.document as typeof p.document & { sales_lines?: Record<string, string | number>[]; customer_order_refs?: { customer_order_ref?: string | null }[]; sales_source?: { sales_order_number?: string } | null; bank_snapshot?: Record<string, string | null> | null; credit_note?: { credit_note_number?: string } | null };
        const tax = p.show_tax;
        const repair = (d.lines ?? []) as unknown as (InvLine & { unit_price: string })[];
        const sales = (d.sales_lines ?? []) as unknown as (InvLine & { unit_price_paise: string })[];
        const lines: InvLine[] = d.invoice_type === 'PRODUCT_SALES'
          ? sales.map((l) => ({ ...l, rate_paise: l.unit_price_paise }))
          : repair.map((l) => ({ ...l, rate_paise: rupeeTextToPaise(l.unit_price) }));
        const jobs = (d.jobs ?? []) as { job_number: string; challan_number?: unknown }[];
        const challans = [...new Set(jobs.map((j) => j.challan_number).filter(Boolean).map(String))];
        const poRefs = (d.customer_order_refs ?? []).map((r) => r.customer_order_ref).filter(Boolean).join(', ');
        // 057: the customer's own DC numbers, read live from the inward receipts of the invoiced jobs
        const dcRefs = joinRefs(((d as { customer_dc_refs?: { customer_dc_number?: string | null }[] }).customer_dc_refs ?? []).map((r) => r.customer_dc_number));
        const bank = d.bank_snapshot;
        const issuer: Issuer = { name: d.supplier_legal_name, address: d.supplier_address, gstin: tax ? d.supplier_gstin : null, state: tax ? `${d.supplier_state_name} (${d.supplier_state_code})` : null };
        const cols: DocColumn<InvLine>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'd', label: 'Description', render: (l) => (
            <>
              <span>{l.description}</span>
              {l.part_number && <span className="block text-[11px] text-[#5c5c66]">P/N {l.part_number}</span>}
            </>
          ) },
          ...(tax ? [{ key: 'h', label: 'HSN/SAC', mono: true, width: '80px', render: (l: InvLine) => l.hsn_sac }] : []),
          { key: 'q', label: 'Qty', align: 'right', width: '70px', render: (l) => formatQty(l.quantity, l.uom) },
          { key: 'r', label: 'Rate', align: 'right', mono: true, width: '100px', render: (l) => formatPaise(l.rate_paise) },
          ...(tax ? [{ key: 'g', label: 'GST', align: 'right' as const, width: '48px', render: (l: InvLine) => gstRate(l) }] : []),
          { key: 't', label: tax ? 'Taxable' : 'Amount', align: 'right', mono: true, width: '110px', render: (l) => formatPaise(l.taxable_paise) },
        ];
        const cancelled = d.invoice_status === 'CANCELLED';
        return (
          <>
            {p.copies.map((copy) => (
              <PrintableDocument key={copy} issuer={issuer} title={p.document_title} number={d.invoice_number}
                copy={`${COPY_LABEL[copy] ?? copy}${cancelled ? ' · Cancelled' : ''}`}
                parties={[issuerParty('Supplier', issuer),
                  { label: 'Bill to', name: d.customer_name, lines: [s(d.customer_address), tax ? (gstinLine(d.customer_gstin) ?? 'GSTIN —') : null, tax ? stateLine(null, d.customer_state_code) : null].filter(Boolean) as string[] }]}
                meta={[
                  { label: tax ? 'Invoice no.' : 'Bill no.', value: d.invoice_number, mono: true },
                  { label: 'Date', value: formatDate(d.invoice_date) },
                  { label: 'Due date', value: `${formatDate(d.due_date)} (${d.credit_days} days)` },
                  { label: 'Place of supply', value: tax && d.place_of_supply_state_code ? `${d.place_of_supply_state_name} (${d.place_of_supply_state_code})` : null },
                  { label: 'Jobs', value: jobs.map((j) => j.job_number).join(', ') || null, mono: true },
                  { label: 'Delivery challan', value: challans.join(', ') || null, mono: true },
                  { label: 'Sales order', value: d.sales_source?.sales_order_number ?? null, mono: true },
                  { label: 'Customer PO', value: poRefs || null },
                  { label: 'Customer DC', value: dcRefs, mono: true },
                ]}
                columns={cols} rows={lines} rowKey={(l) => l.id}
                totals={[
                  { label: tax ? 'Taxable value' : 'Sub-total', value: formatPaise(d.sub_total_paise) },
                  ...(tax && d.tax_regime === 'INTRA_STATE' ? [{ label: 'CGST', value: formatPaise(d.cgst_paise) }, { label: 'SGST', value: formatPaise(d.sgst_paise) }] : []),
                  ...(tax && d.tax_regime === 'INTER_STATE' ? [{ label: 'IGST', value: formatPaise(d.igst_paise) }] : []),
                  { label: 'Total', value: formatPaise(d.total_paise), strong: true },
                ]}
                amountInWords={d.total_in_words}
                notes={[
                  { label: 'Bank details', body: bank ? [s(bank.account_name), s(bank.bank_name), s(bank.account_no) ? `A/c ${bank.account_no}` : null, s(bank.ifsc) ? `IFSC ${bank.ifsc}` : null, s(bank.branch)].filter(Boolean).join('\n') : null },
                  { label: 'Status', body: cancelled ? `Cancelled${d.credit_note?.credit_note_number ? ` by credit note ${d.credit_note.credit_note_number}` : ''}.` : null },
                ]}
                signatures={["Customer's signature", `For ${d.supplier_legal_name} · Authorised signatory`]} />
            ))}
          </>
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 4. Repair quote (BR-04)
export function RepairQuotePrint() {
  const { quoteId = '' } = useParams();
  const [sp] = useSearchParams();
  const qq = useRepairQuote(quoteId);
  const quote = qq.data;
  const jq = useJob(quote?.job_id);
  const rq = useInwardReceipt(jq.data?.inward_id);
  const cq = useCustomerContext(rq.data?.customer_id);
  const issuer = useIssuer();
  const revs = quote?.revisions ?? [];
  const rev = revs.find((r) => r.id === sp.get('rev')) ?? [...revs].sort((a, b) => b.revision_no - a.revision_no)[0];
  const number = quote ? `${quote.quote_number} · r${rev?.revision_no ?? 0}` : null;
  return (
    <PrintFrame title="Quotation" q={mergeQ(qq, !!quote?.job_id && jq, !!jq.data?.inward_id && rq, !!rq.data?.customer_id && cq)} docTitle={number}>
      {() => {
        if (!quote || !rev) return <p className="text-[14px] text-[#5c5c66]">This quote has no revision to print.</p>;
        const unit = rq.data?.equipment_units.find((u) => u.id === jq.data?.unit_id);
        const equipment = [unit?.observed_make, unit?.observed_model, unit?.serial_number ? `S/N ${unit.serial_number}` : null].filter(Boolean).join(' · ');
        const status = rev.quote_status;
        const copy = status === 'DRAFT' ? 'Draft: not released' : status === 'SUPERSEDED' ? 'Superseded' : undefined;
        type L = typeof rev.lines[number];
        const cols: DocColumn<L>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'd', label: 'Description', render: (l) => l.line_description },
          { key: 'q', label: 'Qty', align: 'right', width: '80px', render: (l) => qtyUom(l) },
          { key: 'r', label: 'Unit price', align: 'right', mono: true, width: '110px', render: (l) => formatINR(l.net_unit_price_pre_tax) },
          { key: 'a', label: 'Amount', align: 'right', mono: true, width: '110px', render: (l) => lineAmount(l) },
        ];
        const freight = Number(rev.freight_charge ?? 0);
        return (
          <PrintableDocument issuer={issuer ?? noIssuer} title="Quotation" number={number} copy={copy}
            subtitle="Repair quotation"
            parties={[customerParty('To', cq.data?.customer_name, cq.data),
              { label: 'Equipment', name: equipment || '—', lines: [jq.data?.job_number ? `Job ${jq.data.job_number}` : null].filter(Boolean) as string[] }]}
            meta={[
              { label: 'Quote no.', value: quote.quote_number, mono: true },
              { label: 'Revision', value: `r${rev.revision_no}` },
              { label: 'Date', value: formatDate((rev as { sent_at?: string | null }).sent_at ?? rev.created_at) },
              { label: 'Valid until', value: rev.valid_until ? formatDate(rev.valid_until) : '—' },
            ]}
            columns={cols} rows={rev.lines} rowKey={(l) => l.id}
            totals={[
              { label: 'Subtotal', value: formatINR(rev.revised_pre_tax) },
              ...(freight ? [{ label: 'Freight', value: formatINR(rev.freight_charge) }] : []),
              { label: 'Tax', value: formatINR(rev.tax_total) },
            ]}
            notes={[{ label: 'Your request', body: s(quote.customer_request?.reported_fault) }, { label: 'Terms', body: s(rev.terms_snapshot) }]}
            signatures={['Customer acceptance: signature and date', `For ${issuer?.name ?? ''} · Authorised signatory`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 5. Product quote (BR-11 SQ)
export function ProductQuotePrint() {
  const { quoteId = '' } = useParams();
  const [sp] = useSearchParams();
  const qq = useProductQuote(quoteId);
  const quote = qq.data;
  const issuer = useIssuer();
  const revs = quote?.revisions ?? [];
  const rev = revs.find((r) => r.id === sp.get('rev')) ?? [...revs].sort((a, b) => b.revision_no - a.revision_no)[0];
  const number = quote ? `${quote.quote_number} · r${rev?.revision_no ?? 0}` : null;
  return (
    <PrintFrame title="Quotation" q={qq} docTitle={number}>
      {() => {
        if (!quote || !rev) return <p className="text-[14px] text-[#5c5c66]">This quote has no revision to print.</p>;
        const c = (quote as { customer?: CustomerCtx | null }).customer ?? null;
        const status = rev.revision_status;
        const copy = status === 'DRAFT' ? 'Draft: not issued' : status === 'CANCELLED' ? 'Cancelled' : undefined;
        type L = typeof rev.lines[number];
        const total = rev.lines.reduce((a, l) => a + paiseOr0(l.line_total_paise), 0n);
        const cols: DocColumn<L>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'd', label: 'Item', render: (l) => (
            <>
              <span>{l.description_snapshot}</span>
              {[s(l.manufacturer_snapshot), s(l.part_number_snapshot) ? `P/N ${l.part_number_snapshot}` : null, l.product_condition ? enumLabel(l.product_condition) : null, s(l.alternative_label)].filter(Boolean).length > 0 && (
                <span className="block text-[11px] text-[#5c5c66]">
                  {[s(l.manufacturer_snapshot), s(l.part_number_snapshot) ? `P/N ${l.part_number_snapshot}` : null, l.product_condition ? enumLabel(l.product_condition) : null, s(l.alternative_label)].filter(Boolean).join(' · ')}
                </span>
              )}
            </>
          ) },
          { key: 'q', label: 'Qty', align: 'right', width: '80px', render: (l) => formatQty(l.qty, l.uom) },
          { key: 'r', label: 'Unit price', align: 'right', mono: true, width: '110px', render: (l) => formatPaise(l.unit_price_paise) },
          { key: 'a', label: 'Amount', align: 'right', mono: true, width: '110px', render: (l) => formatPaise(l.line_total_paise) },
        ];
        return (
          <PrintableDocument issuer={issuer ?? noIssuer} title="Quotation" number={number} copy={copy}
            parties={[customerParty('To', c?.customer_name, c), issuerParty('From', issuer ?? noIssuer)]}
            meta={[
              { label: 'Quote no.', value: quote.quote_number, mono: true },
              { label: 'Revision', value: `r${rev.revision_no}` },
              { label: 'Date', value: formatDate(rev.released_at ?? null) },
              { label: 'Valid until', value: rev.validity_until ? formatDate(rev.validity_until) : '—' },
              { label: 'Enquiry', value: quote.enquiry?.enquiry_number ?? null, mono: true },
              { label: 'Currency', value: rev.currency_code },
            ]}
            columns={cols} rows={rev.lines} rowKey={(l) => l.id}
            totals={[{ label: 'Total (before tax)', value: formatPaise(total), strong: true }]}
            notes={[
              { label: 'Payment terms', body: s(rev.payment_terms_snapshot) },
              { label: 'Delivery terms', body: s(rev.delivery_terms_snapshot) },
              { label: 'Warranty', body: s(rev.warranty_terms_snapshot) },
              { label: 'Taxes', body: s(rev.tax_terms_snapshot) },
            ]}
            signatures={['Customer acceptance: signature and date', `For ${issuer?.name ?? ''} · Authorised signatory`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 6. Purchase order (BR-06)
export function PurchaseOrderPrint() {
  const { poId = '' } = useParams();
  const pq = usePoDetail(poId);
  const po = pq.data;
  const sq = useSupplier(po?.supplier_id ?? null);
  const issuer = useIssuer();
  return (
    <PrintFrame title="Purchase order" q={mergeQ(pq, !!po?.supplier_id && sq)} docTitle={po?.po_number}>
      {() => {
        const p = po!;
        const sup = sq.data;
        type L = typeof p.lines[number];
        const amount = (l: L) => Math.round(Number(l.quantity) * Number(l.unit_price) * 100) / 100;
        const total = p.lines.reduce((a, l) => a + amount(l), 0);
        const money = (n: number | string) => (p.currency_code === 'INR' ? formatINR(String(n)) : `${p.currency_code} ${Number(n).toFixed(2)}`);
        const copy = p.po_status === 'DRAFT' ? 'Draft: not released' : p.po_status === 'CANCELLED' ? 'Cancelled' : undefined;
        const cols: DocColumn<L>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'c', label: 'Item code', mono: true, width: '110px', render: (l) => l.item_code ?? '—' },
          { key: 'd', label: 'Description', render: (l) => (
            <>
              <span>{l.item_name ?? '—'}</span>
              {(l.offered_make || l.part_number || l.offered_part_number || l.product_condition) && (
                <span className="block text-[11px] text-[#5c5c66]">{[l.offered_make, (l.part_number ?? l.offered_part_number) ? `P/N ${l.part_number ?? l.offered_part_number}` : null, l.product_condition ? enumLabel(l.product_condition) : null].filter(Boolean).join(' · ')}</span>
              )}
            </>
          ) },
          { key: 'q', label: 'Qty', align: 'right', width: '80px', render: (l) => formatQty(l.quantity, l.uom) },
          { key: 'r', label: 'Rate', align: 'right', mono: true, width: '100px', render: (l) => money(l.unit_price) },
          { key: 'a', label: 'Amount', align: 'right', mono: true, width: '110px', render: (l) => money(amount(l)) },
        ];
        return (
          <PrintableDocument issuer={issuer ?? noIssuer} title="Purchase order" number={p.po_number} copy={copy}
            parties={[
              { label: 'Supplier', name: sup?.legal_name ?? p.supplier_name_snapshot, lines: [sup ? `Supplier ${sup.supplier_code}` : null, s(sup?.address), gstinLine(sup?.gstin), stateLine(sup?.state_name, sup?.state_code), sup ? [s(sup.contact_person), s(sup.mobile), s(sup.email)].filter(Boolean).join(' · ') || null : null].filter(Boolean) as string[] },
              issuerParty('Bill and deliver to', issuer ?? noIssuer),
            ]}
            meta={[
              { label: 'PO no.', value: p.po_number, mono: true },
              { label: 'Date', value: formatDate(p.released_at ?? p.created_at) },
              { label: 'Payment terms', value: p.payment_terms ?? '—' },
              { label: 'Currency', value: p.currency_code },
              { label: 'Job', value: p.job_number ?? null, mono: true },
              { label: 'Sales order', value: p.sales_order_number ?? null, mono: true },
              { label: 'Supplier ref.', value: p.supplier_reference ?? p.acknowledgement?.supplier_reference ?? null },
              { label: 'Your quote', value: joinRefs(p.supplier_quote_refs), mono: true },
              { label: 'Expected', value: p.acknowledgement?.expected_delivery_date ? formatDate(p.acknowledgement.expected_delivery_date) : null },
            ]}
            columns={cols} rows={p.lines} rowKey={(l) => l.id}
            totals={[{ label: 'Total (before tax)', value: money(total.toFixed(2)), strong: true }]}
            signatures={['Supplier acknowledgement: signature and date', `For ${issuer?.name ?? ''} · Authorised signatory`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 7. Goods receipt note (BR-06, Stores)
export function GrnPrint() {
  const { grnId = '' } = useParams();
  const gq = useGrn(grnId);
  const issuer = useIssuer();
  const g = gq.data;
  return (
    <PrintFrame title="Goods receipt note" q={gq} docTitle={g?.grn_number}>
      {() => {
        const d = g!;
        type L = typeof d.lines[number];
        const cols: DocColumn<L>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'c', label: 'Item code', mono: true, width: '105px', render: (l) => l.item_code ?? '—' },
          { key: 'd', label: 'Item', render: (l) => (
            <>
              <span>{l.item_name ?? '—'}</span>
              {l.part_number && <span className="block text-[11px] text-[#5c5c66]">P/N {l.part_number}</span>}
            </>
          ) },
          { key: 'o', label: 'Ordered', align: 'right', width: '62px', render: (l) => formatQty(l.ordered_quantity) },
          { key: 'r', label: 'Received', align: 'right', width: '62px', render: (l) => formatQty(l.received_quantity) },
          { key: 'a', label: 'Accepted', align: 'right', width: '62px', render: (l) => (l.posted_at ? formatQty(l.accepted_quantity) : '—') },
          { key: 'x', label: 'Rejected', align: 'right', width: '62px', render: (l) => (l.posted_at ? formatQty(l.rejected_quantity) : '—') },
          { key: 'h', label: 'Held', align: 'right', width: '52px', render: (l) => (l.posted_at ? formatQty(l.held_quantity) : '—') },
          { key: 'u', label: 'UoM', width: '44px', render: (l) => l.uom },
        ];
        return (
          <PrintableDocument issuer={issuer ?? noIssuer} title="Goods receipt note" number={d.grn_number}
            copy={d.grn_status === 'POSTED' ? undefined : d.grn_status === 'PARTIAL' ? 'Partly posted' : 'Not posted yet'}
            parties={[{ label: 'Supplier', name: d.supplier_name ?? '—', lines: [`PO ${d.po_number}`] }, issuerParty('Received at', issuer ?? noIssuer)]}
            meta={[
              { label: 'GRN no.', value: d.grn_number, mono: true },
              { label: 'Received on', value: formatDate(d.received_at) },
              { label: 'Received by', value: d.received_by_name ?? '—' },
              { label: 'PO no.', value: d.po_number, mono: true },
              { label: 'Supplier ref.', value: d.supplier_reference ?? null, mono: true },
              { label: 'Supplier quote', value: joinRefs(d.supplier_quote_refs), mono: true },
              { label: 'Job', value: d.job_number ?? null, mono: true },
              { label: 'Sales order', value: d.sales_order_number ?? null, mono: true },
            ]}
            columns={cols} rows={d.lines} rowKey={(l) => l.id}
            notes={[{ label: 'Notes', body: s(d.notes) }]}
            signatures={[`Received by ${d.received_by_name ?? ''}`, 'Checked by (Stores / Quality)']} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 8. Credit note (BR-08)
type CnLine = { id: string; line_no: number; description: string; hsn_sac?: string | null; quantity?: string | null; uom?: string | null; rate_paise?: string | null; taxable_paise: string; cgst_rate?: string | null; sgst_rate?: string | null; igst_rate?: string | null };

export function CreditNotePrint() {
  const { creditNoteId = '' } = useParams();
  const cq = useCreditNote(creditNoteId);
  const cn = cq.data;
  const iq = useRepairInvoice(cn?.invoice_id ?? '');
  const salesReturn = cn?.reason_code === 'SALES_RETURN';
  const rq = useSalesReturnCreditNote(salesReturn ? creditNoteId : undefined);
  return (
    <PrintFrame title="Credit note" q={mergeQ(cq, !!cn && iq, salesReturn && rq)} docTitle={cn?.credit_note_number}>
      {() => {
        const c = cn!;
        const inv = iq.data!;
        const tax = inv.bill_kind !== 'CASH_BILL';
        const issuer: Issuer = { name: inv.supplier_legal_name, address: inv.supplier_address, gstin: tax ? inv.supplier_gstin : null, state: tax ? `${inv.supplier_state_name} (${inv.supplier_state_code})` : null };
        const lines: CnLine[] = salesReturn
          ? (rq.data?.lines ?? []).map((l) => ({ ...l, rate_paise: l.unit_price_paise }))
          : [{ id: 'full', line_no: 1, description: `${c.reason_code === 'WARRANTY_FAILURE' ? 'Warranty failure' : 'Invoice correction'}: full cancellation of invoice ${c.invoice_number ?? inv.invoice_number}${c.failed_job_number ? ` (job ${c.failed_job_number})` : ''}`, taxable_paise: String(c.sub_total_paise) }];
        const cols: DocColumn<CnLine>[] = [
          { key: 'n', label: '#', width: '28px', render: (l) => l.line_no },
          { key: 'd', label: 'Description', render: (l) => l.description },
          ...(tax && salesReturn ? [{ key: 'h', label: 'HSN/SAC', mono: true, width: '80px', render: (l: CnLine) => l.hsn_sac ?? '—' }] : []),
          ...(salesReturn ? [
            { key: 'q', label: 'Qty', align: 'right' as const, width: '70px', render: (l: CnLine) => formatQty(l.quantity, l.uom) },
            { key: 'r', label: 'Rate', align: 'right' as const, mono: true, width: '100px', render: (l: CnLine) => formatPaise(l.rate_paise) },
          ] : []),
          ...(tax && salesReturn ? [{ key: 'g', label: 'GST', align: 'right' as const, width: '48px', render: (l: CnLine) => gstRate(l) }] : []),
          { key: 't', label: tax ? 'Taxable' : 'Amount', align: 'right', mono: true, width: '110px', render: (l) => formatPaise(l.taxable_paise) },
        ];
        const reason = c.reason_code === 'WARRANTY_FAILURE' ? 'Warranty failure' : c.reason_code === 'SALES_RETURN' ? 'Sales return' : 'Invoice correction';
        return (
          <PrintableDocument issuer={issuer} title="Credit note" number={c.credit_note_number}
            parties={[issuerParty('Issued by', issuer),
              { label: 'Issued to', name: inv.customer_name, lines: [s(inv.customer_address), tax ? gstinLine(inv.customer_gstin) : null].filter(Boolean) as string[] }]}
            meta={[
              { label: 'Credit note no.', value: c.credit_note_number, mono: true },
              { label: 'Date', value: formatDate(c.credit_note_date) },
              { label: 'Against invoice', value: c.invoice_number ?? inv.invoice_number, mono: true },
              { label: 'Invoice date', value: formatDate(inv.invoice_date) },
              { label: 'Reason', value: reason },
              { label: 'Place of supply', value: tax && inv.place_of_supply_state_code ? `${inv.place_of_supply_state_name} (${inv.place_of_supply_state_code})` : null },
            ]}
            columns={cols} rows={lines} rowKey={(l) => l.id}
            totals={[
              { label: tax ? 'Taxable value' : 'Sub-total', value: formatPaise(c.sub_total_paise) },
              ...(tax && Number(c.cgst_paise) ? [{ label: 'CGST', value: formatPaise(c.cgst_paise) }, { label: 'SGST', value: formatPaise(c.sgst_paise) }] : []),
              ...(tax && Number(c.igst_paise) ? [{ label: 'IGST', value: formatPaise(c.igst_paise) }] : []),
              { label: 'Total credit', value: formatPaise(c.total_paise), strong: true },
            ]}
            notes={[{ label: 'Remarks', body: s(c.reason) }]}
            signatures={["Customer's acknowledgement", `For ${inv.supplier_legal_name} · Authorised signatory`]} />
        );
      }}
    </PrintFrame>
  );
}

// ------------------------------------------------------------------ 9. Payment receipt (BR-08)
export function PaymentReceiptPrint() {
  const { receiptId = '' } = useParams();
  const rq = useMoneyReceipt(receiptId);
  const r = rq.data;
  const cq = useCustomerContext(r?.customer_id);
  const issuer = useIssuer();
  const docTitle = r ? `Receipt ${r.customer_code ?? ''} ${formatDate(r.received_on)}`.trim() : null;
  return (
    <PrintFrame title="Payment receipt" q={mergeQ(rq, !!r?.customer_id && cq)} docTitle={docTitle}>
      {() => {
        const d = r!;
        const allocs = d.allocations.filter((a) => (a as { allocation_kind?: string }).allocation_kind !== 'CREDIT_NOTE_REVERSAL');
        type A = typeof allocs[number];
        const cols: DocColumn<A>[] = [
          { key: 'n', label: '#', width: '28px', render: (_a, i) => i + 1 },
          { key: 'i', label: 'Against invoice', mono: true, render: (a) => (a as { invoice_number?: string }).invoice_number ?? '—' },
          { key: 'd', label: 'Allocated on', width: '110px', render: (a) => formatDate((a as { allocated_at?: string }).allocated_at) },
          { key: 'a', label: 'Amount', align: 'right', mono: true, width: '120px', render: (a) => formatPaise(a.amount_paise) },
        ];
        return (
          <PrintableDocument issuer={issuer ?? noIssuer} title="Payment receipt" number={d.payment_reference ?? undefined}
            parties={[customerParty('Received from', d.customer_name, cq.data, [d.customer_code ? `Customer ${d.customer_code}` : null]), issuerParty('Received by', issuer ?? noIssuer)]}
            meta={[
              { label: 'Received on', value: formatDate(d.received_on) },
              { label: 'Mode', value: enumLabel(d.payment_mode) },
              { label: 'Reference', value: d.payment_reference ?? '—', mono: true },
              { label: 'Recorded by', value: d.recorded_by_name ?? '—' },
            ]}
            columns={cols} rows={allocs} rowKey={(a) => a.id} emptyText="Not allocated to an invoice yet."
            totals={[
              { label: 'Allocated', value: formatPaise(d.allocated_paise) },
              { label: 'Unallocated (on account)', value: formatPaise((d as { unallocated_paise?: string }).unallocated_paise ?? 0) },
              { label: 'Amount received', value: formatPaise(d.amount_paise), strong: true },
            ]}
            notes={[{ label: 'Remarks', body: s(d.remarks) }]}
            signatures={['', `For ${issuer?.name ?? ''} · Authorised signatory`]} />
        );
      }}
    </PrintFrame>
  );
}
