// BR-13 action drawers (kit Drawer). Each posts to its BR-13 / BR-06 / BR-08 adapter endpoint; the server enforces every
// rule (eligible qty, pack gate, ledger, ack caps, remedy caps, AP caps / idempotency) and its refusal text is shown as is.
import { useEffect, useRef, useState } from 'react';
import { formatPaise, formatQty, paiseOr0, paiseOrNull } from '../../lib/format';
import { Button, ChoiceChips, DateField, Drawer, FormErrors, InlineAlert, SelectField, TextAreaField, TextInput } from '../../ui/desktop';
import { useEvidence } from '../supply/order/evidence';
import { CompactInput, EvidenceUpload } from '../supply/order/ui';
import { newKey, paiseToRupeesInput, parseQty, rupeesToPaise, todayIst } from '../returns/helpers';
import { num, srApi, unshipped, useSrMutation, useSupplierInvoices, type ApInboxRow, type SLine, type SOutwardLine, type SRemedy, type SupplierCase } from './api';

const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const opts = <V extends string>(vs: readonly V[]) => vs.map((value) => ({ value, label: nice(value) }));
function Footer({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) {
  return <><Button kind="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" busy={busy}>{label}</Button></>;
}
/** Reset a drawer's local state whenever it opens. */
function useOnOpen(open: boolean, reset: () => void) {
  const r = useRef(reset); r.current = reset;
  useEffect(() => { if (open) r.current(); }, [open]);
}

// ------------------------------------------------------------------ formal claim
export function FormalClaimDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: SupplierCase }) {
  const [ref, setRef] = useState('');
  const [touched, setTouched] = useState(false);
  const ev = useEvidence();
  const m = useSrMutation(() => srApi.formalClaim(c.id, { claim_evidence_uri: ev.uri!, ...(ref.trim() ? { claim_reference: ref.trim() } : {}) }));
  useOnOpen(open, () => { setRef(''); setTouched(false); ev.clear(); m.reset(); });
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Raise formal supplier claim" subtitle={`${c.case_number} · ${c.supplier_name_snapshot}`}
      onSubmit={() => { setTouched(true); if (ev.uri) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Raise claim" />}>
      <EvidenceUpload label="Claim sent to the supplier" prompt="Claim letter / email (PDF)" evidence={ev} error={touched && !ev.uri ? 'Required' : null} />
      <TextInput label="Supplier claim / RMA reference (optional)" value={ref} onChange={(e) => setRef(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ outward create / pack / handover
const MODES = ['COURIER', 'SUPPLIER_PICKUP', 'OWN_TRANSPORT', 'OTHER'] as const;


export function CreateOutwardDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: SupplierCase }) {
  const lines = c.lines.filter((l) => l.source_location !== 'NOT_RECEIVED' && l.status === 'AUTHORISED' && unshipped(c, l) > 0);
  const [mode, setMode] = useState<(typeof MODES)[number] | null>(null);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  const picked = lines.filter((l) => qty[l.return_line_id]?.trim());
  const err = (l: SLine) => { const q = parseQty(qty[l.return_line_id] ?? ''); return q == null ? 'Enter a quantity > 0' : q > unshipped(c, l) ? `Max ${formatQty(unshipped(c, l))}` : null; };
  const m = useSrMutation(() => srApi.createOutward(c.id, {
    dispatch_mode: mode!, ...(carrier.trim() ? { carrier: carrier.trim() } : {}), ...(tracking.trim() ? { tracking_reference: tracking.trim() } : {}),
    lines: picked.map((l) => ({ return_line_id: l.return_line_id, qty: parseQty(qty[l.return_line_id])! })),
  }));
  useOnOpen(open, () => { setMode(null); setCarrier(''); setTracking(''); setQty(Object.fromEntries(lines.map((l) => [l.return_line_id, String(unshipped(c, l))]))); setTouched(false); m.reset(); });
  const ok = !!mode && picked.length > 0 && picked.every((l) => !err(l));
  return (
    <Drawer open={open} onClose={onClose} width={600} busy={m.isPending} title="Create supplier outward" subtitle={`${c.case_number} · own VOUT number`}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Create draft outward" />}>
      <ChoiceChips label="Mode" value={mode} options={opts(MODES)} onChange={setMode} error={touched && !mode ? 'Pick one' : null} />
      <TextInput label="Carrier (optional)" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
      <TextInput label="Tracking / AWB (required for COURIER by handover)" value={tracking} onChange={(e) => setTracking(e.target.value)} />
      <p className="text-[14px] font-medium leading-[20px] text-fg">Lines</p>
      {lines.map((l) => (
        <div key={l.id} className="flex w-full items-start gap-[10px] rounded-[16px] bg-subtle px-[16px] py-[10px]">
          <div className="flex min-w-px flex-1 flex-col pt-[6px]">
            <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{l.line_no}. {l.item_code} · {nice(l.source_location)}</span>
            <span className="text-[12px] leading-[16px] text-fg-2">{formatQty(unshipped(c, l), l.uom)} not on an outward</span>
          </div>
          <CompactInput label="Qty" mono inputMode="decimal" className="w-[100px] shrink-0" value={qty[l.return_line_id] ?? ''}
            onChange={(e) => setQty((s) => ({ ...s, [l.return_line_id]: e.target.value }))} error={touched && qty[l.return_line_id]?.trim() ? err(l) : null} />
        </div>
      ))}
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function PackDrawer({ open, onClose, line, itemCode }: { open: boolean; onClose: () => void; line: SOutwardLine | null; itemCode: string }) {
  const [part, setPart] = useState('');
  const [serial, setSerial] = useState('');
  const [qty, setQty] = useState('');
  const [touched, setTouched] = useState(false);
  const m = useSrMutation(() => srApi.pack(line!.id, { part_number: part.trim(), qty: parseQty(qty)!, ...(serial.trim() ? { serial: serial.trim() } : {}) }));
  useOnOpen(open, () => { setPart(''); setSerial(''); setQty(''); setTouched(false); m.reset(); });
  const ok = !!part.trim() && parseQty(qty) != null;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Pack check" subtitle={`Scan / type what is in the box · line qty ${formatQty(line?.qty)}`}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Confirm packed" />}>
      <InlineAlert tone="neutral" title={`Part number must be ${itemCode}; quantity must equal the outward line`} />
      <TextInput label="Part number" mono value={part} onChange={(e) => setPart(e.target.value)} error={touched && !part.trim() ? 'Required' : null} />
      <TextInput label="Serial(s) (when serialised)" value={serial} onChange={(e) => setSerial(e.target.value)} />
      <TextInput label="Quantity packed" mono inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} error={touched && parseQty(qty) == null ? 'Enter a quantity > 0' : null} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function HandoverDrawer({ open, onClose, outwardId, tracking: initial }: { open: boolean; onClose: () => void; outwardId: string | null; tracking: string | null }) {
  const [by, setBy] = useState('');
  const [tracking, setTracking] = useState('');
  const [touched, setTouched] = useState(false);
  const ev = useEvidence();
  const m = useSrMutation(() => srApi.handover(outwardId!, { collected_by_name: by.trim(), handover_evidence_uri: ev.uri!, ...(tracking.trim() ? { tracking_reference: tracking.trim() } : {}) }));
  useOnOpen(open, () => { setBy(''); setTracking(initial ?? ''); setTouched(false); ev.clear(); m.reset(); });
  const ok = !!by.trim() && !!ev.uri;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Hand over to the supplier" subtitle="Actual collection — custody changes only now"
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record handover" />}>
      <InlineAlert tone="neutral" title="Posted stock leaves through the stock ledger; never-stocked goods get a custody release only">
        Main-store and quarantine lines post a SUPPLIER_RETURN movement (journal id kept as the acknowledgement). Unposted goods
        are released without any stock reversal.
      </InlineAlert>
      <TextInput label="Collected by" value={by} onChange={(e) => setBy(e.target.value)} error={touched && !by.trim() ? 'Required' : null} helper="Courier rider / supplier representative / driver" />
      <EvidenceUpload label="Custody evidence" prompt="Signed handover / courier receipt" evidence={ev} error={touched && !ev.uri ? 'Required' : null} />
      <TextInput label="Tracking / AWB" value={tracking} onChange={(e) => setTracking(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ supplier acknowledgement (per outward line, partial)
export function AckDrawer({ open, onClose, line, label }: { open: boolean; onClose: () => void; line: SOutwardLine | null; label: string }) {
  const [acc, setAcc] = useState('');
  const [rej, setRej] = useState('');
  const [dis, setDis] = useState('');
  const [on, setOn] = useState(todayIst());
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const ev = useEvidence();
  const done = (line?.acknowledgements ?? []).reduce((a, x) => a + num(x.accepted_qty) + num(x.rejected_qty) + num(x.disputed_qty), 0);
  const left = num(line?.qty) - done;
  const n = (v: string) => (v.trim() ? parseQty(v) : 0);
  const vals = [n(acc), n(rej), n(dis)];
  const total = vals.reduce<number>((a, v) => a + (v ?? 0), 0);
  const m = useSrMutation(() => srApi.ack(line!.id, {
    accepted_qty: vals[0] ?? 0, rejected_qty: vals[1] ?? 0, disputed_qty: vals[2] ?? 0, acknowledged_on: on, evidence_uri: ev.uri!,
    ...(ref.trim() ? { supplier_reference: ref.trim() } : {}), ...(note.trim() ? { dispute_note: note.trim() } : {}),
  }));
  useOnOpen(open, () => { setAcc(''); setRej(''); setDis(''); setOn(todayIst()); setRef(''); setNote(''); setTouched(false); ev.clear(); m.reset(); });
  const errs = {
    qty: vals.some((v) => v == null) ? 'Quantities must be numbers' : total <= 0 ? 'Enter at least one quantity' : total > left ? `Max ${formatQty(left)} still unacknowledged` : null,
    note: (vals[2] ?? 0) > 0 && !note.trim() ? 'A disputed quantity needs a note' : null,
    ev: !ev.uri ? 'Required' : null,
  };
  const ok = Object.values(errs).every((e) => !e) && !!on;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Supplier acknowledgement" subtitle={`${label} · ${formatQty(left)} of ${formatQty(line?.qty)} unacknowledged`}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record acknowledgement" />}>
      <InlineAlert tone="neutral" title="Partial acknowledgements are fine — the line is FULL only when everything handed over is acknowledged" />
      <div className="grid w-full grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-[12px]">
        <CompactInput label="Accepted" mono inputMode="decimal" value={acc} onChange={(e) => setAcc(e.target.value)} />
        <CompactInput label="Rejected" mono inputMode="decimal" value={rej} onChange={(e) => setRej(e.target.value)} />
        <CompactInput label="Disputed" mono inputMode="decimal" value={dis} onChange={(e) => setDis(e.target.value)} />
      </div>
      {touched && errs.qty && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{errs.qty}</p>}
      {(vals[2] ?? 0) > 0 && <TextAreaField label="Dispute note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} error={touched ? errs.note : null} />}
      <DateField label="Acknowledged on" value={on} onChange={(e) => setOn(e.target.value)} helper="Between the handover date and today" />
      <TextInput label="Supplier reference (optional)" value={ref} onChange={(e) => setRef(e.target.value)} />
      <EvidenceUpload label="Evidence" prompt="Supplier's acknowledgement / debit note / mail" evidence={ev} error={touched ? errs.ev : null} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ remedy (PURCHASE)
const REMEDIES = ['REPLACEMENT', 'ALTERNATE_PRODUCT', 'SUPPLIER_REPAIR', 'VENDOR_CREDIT', 'SUPPLIER_REFUND', 'REJECTION', 'PARTIAL_SETTLEMENT'] as const;
const MONEY = new Set<string>(['VENDOR_CREDIT', 'SUPPLIER_REFUND', 'PARTIAL_SETTLEMENT']);
const REMEDY_HELP: Record<(typeof REMEDIES)[number], string> = {
  REPLACEMENT: 'Stores receives it as a NEW GRN on the original PO line; done when posted into the main store.',
  ALTERNATE_PRODUCT: 'Received on the original PO line (same item) — a different item needs a new PO.',
  SUPPLIER_REPAIR: 'The repaired unit comes back as a replacement GRN.',
  VENDOR_CREDIT: 'Request the AP action against the original supplier invoice; done when Finance posts it.',
  SUPPLIER_REFUND: 'Finance posts the refund with the bank reference; done when posted.',
  REJECTION: 'The supplier refused the claim (closes the line with no follow-up).',
  PARTIAL_SETTLEMENT: 'Needs the configured write-off authority (not you) to approve; amount 0 = pure write-off.',
};

export function RemedyDrawer({ open, onClose, line, cap, writeoffRole }: { open: boolean; onClose: () => void; line: SLine | null; cap: number; writeoffRole: string | null }) {
  const [kind, setKind] = useState<(typeof REMEDIES)[number] | null>(null);
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const money = !!kind && MONEY.has(kind);
  const m = useSrMutation(() => srApi.remedy(line!.id, { remedy_kind: kind!, qty: parseQty(qty)!, reason: reason.trim(), ...(money ? { amount_paise: rupeesToPaise(amount)! } : {}) }));
  useOnOpen(open, () => { setKind(null); setQty(''); setAmount(''); setReason(''); setTouched(false); m.reset(); });
  const q = parseQty(qty);
  const p = rupeesToPaise(amount);
  const errs = {
    kind: !kind ? 'Pick one' : kind === 'PARTIAL_SETTLEMENT' && !writeoffRole ? 'BLOCKED: no supplier write-off authority is configured (CLIENT-UNCONFIRMED)' : null,
    qty: q == null ? 'Enter a quantity > 0' : q > cap ? `Max ${formatQty(cap)} open on this line` : null,
    amount: !money ? null : p == null ? 'Enter an amount in ₹' : kind !== 'PARTIAL_SETTLEMENT' && p <= 0 ? 'Must be > 0' : null,
    reason: !reason.trim() ? 'Required' : null,
  };
  const ok = Object.values(errs).every((e) => !e);
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record supplier remedy" subtitle={line ? `${line.line_no}. ${line.item_code} · ${formatQty(cap)} open` : ''}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record remedy" />}>
      <ChoiceChips label="Remedy" value={kind} options={opts(REMEDIES)} onChange={setKind} error={touched ? errs.kind : null} helper={kind ? REMEDY_HELP[kind] : undefined} />
      <TextInput label="Quantity" mono inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} error={touched ? errs.qty : null} />
      {money && <TextInput label="Amount (₹)" mono="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={touched ? errs.amount : null} helper="Validated against the original supplier invoice when the AP action is requested" />}
      <TextAreaField label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={touched ? errs.reason : null} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ AP request (PURCHASE)
export function ApRequestDrawer({ open, onClose, c, remedy }: { open: boolean; onClose: () => void; c: SupplierCase; remedy: SRemedy | null }) {
  const invoices = useSupplierInvoices(c.po_id, open);
  const [inv, setInv] = useState('');
  const [amount, setAmount] = useState('');
  const [touched, setTouched] = useState(false);
  const key = useRef(newKey());
  const requested = (remedy?.ap_requests ?? []).reduce((a, r) => a + paiseOr0(r.amount_paise), 0n);
  const remaining = paiseOrNull(remedy?.amount_paise) != null ? paiseOr0(remedy?.amount_paise) - requested : 0n;
  const m = useSrMutation(() => srApi.apRequest(remedy!.id, { supplier_invoice_ref_id: inv, amount_paise: rupeesToPaise(amount)! }, key.current));
  useOnOpen(open, () => { setInv(''); setAmount(remaining > 0n ? paiseToRupeesInput(remaining) : ''); setTouched(false); key.current = newKey(); m.reset(); });
  const p = rupeesToPaise(amount);
  const errs = { inv: !inv ? 'Pick the original supplier invoice' : null, amount: p == null || p <= 0 ? 'Enter an amount in ₹' : BigInt(p) > remaining ? `Max ${formatPaise(remaining.toString())} left on this remedy` : null };
  const ok = Object.values(errs).every((e) => !e);
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title={`Request ${remedy?.remedy_kind === 'SUPPLIER_REFUND' ? 'supplier refund' : 'vendor credit'}`}
      subtitle={`${c.case_number} · ${c.supplier_name_snapshot} · remedy ${formatPaise(remedy?.amount_paise)}`}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Request AP action" />}>
      <InlineAlert tone="neutral" title="Checked against the original invoice, PO and line">
        Same PO and supplier; amount ≤ qty × PO rate at the invoice tax ratio; credits ≤ invoice total; refunds ≤ what was paid to the supplier.
      </InlineAlert>
      {invoices.isPending ? <p className="text-[14px] text-fg-2">Loading supplier invoices…</p> : invoices.isError ? <FormErrors error={invoices.error} title="Couldn't load supplier invoices" /> :
        invoices.data.length === 0 ? (
          <InlineAlert tone="blocked" title="No supplier invoice registered for this PO">Finance (the configured AP officer) registers the original supplier invoice first.</InlineAlert>
        ) : (
          <SelectField label="Original supplier invoice" value={inv} placeholder="Select…" onChange={(e) => setInv(e.target.value)} error={touched ? errs.inv : null}>
            {invoices.data.map((i) => (
              <option key={i.id} value={i.id}>{i.supplier_invoice_number} · total {formatPaise(i.total_paise)} · paid {formatPaise(i.paid_paise)} · credited {formatPaise(i.credited_paise)}</option>
            ))}
          </SelectField>
        )}
      <TextInput label="Amount (₹)" mono="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={touched ? errs.amount : null} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ AP posting (FINANCE, configured AP officer)
/** What the posting drawer needs: an inbox row, or an AP request from the case detail. */
export type ApTarget = Pick<ApInboxRow, 'id' | 'request_kind' | 'amount_paise'> & {
  case_number?: string | null; supplier_name_snapshot: string; supplier_invoice_number?: string | null;
};

export function ApPostDrawer({ open, onClose, req }: { open: boolean; onClose: () => void; req: ApTarget | null }) {
  const [ext, setExt] = useState('');
  const [bank, setBank] = useState('');
  const [on, setOn] = useState(todayIst());
  const [touched, setTouched] = useState(false);
  const key = useRef(newKey());
  const refund = req?.request_kind === 'SUPPLIER_REFUND';
  const m = useSrMutation(() => srApi.postAp(req!.id, { external_ap_document_ref: ext.trim(), posted_on: on, ...(bank.trim() ? { bank_reference: bank.trim() } : {}) }, key.current));
  useOnOpen(open, () => { setExt(''); setBank(''); setOn(todayIst()); setTouched(false); key.current = newKey(); m.reset(); });
  const errs = { ext: !ext.trim() ? 'Required' : null, bank: refund && !bank.trim() ? 'Required — correspondence is not payment' : null };
  const ok = Object.values(errs).every((e) => !e) && !!on;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title={`Post ${refund ? 'supplier refund' : 'vendor credit'}`}
      subtitle={req ? `${req.case_number ?? ''} · ${req.supplier_name_snapshot} · ${formatPaise(req.amount_paise)}${req.supplier_invoice_number ? ` on ${req.supplier_invoice_number}` : ''}` : ''}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Verify & post" />}>
      <InlineAlert tone="neutral" title="The server re-checks company, supplier, original invoice, amount, currency and the caps">
        A refund can't exceed what was paid to the supplier; a credit can't exceed the invoice total.
      </InlineAlert>
      <TextInput label="Posted AP document reference" value={ext} onChange={(e) => setExt(e.target.value)} error={touched ? errs.ext : null} helper="Vendor credit note no. / AP voucher" />
      {refund && <TextInput label="Bank / UTR reference" value={bank} onChange={(e) => setBank(e.target.value)} error={touched ? errs.bank : null} />}
      <DateField label="Posted on" value={on} onChange={(e) => setOn(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ supplier invoice (FINANCE, configured AP officer)
export function SupplierInvoiceDrawer({ open, onClose, poId, poNumber, currency, supplier }: {
  open: boolean; onClose: () => void; poId: string; poNumber: string; currency: string; supplier: string;
}) {
  const [no, setNo] = useState('');
  const [date, setDate] = useState(todayIst());
  const [taxable, setTaxable] = useState('');
  const [tax, setTax] = useState('');
  const [paid, setPaid] = useState('');
  const [touched, setTouched] = useState(false);
  const doc = useEvidence();
  const t = rupeesToPaise(taxable);
  const x = rupeesToPaise(tax);
  const pd = paid.trim() ? rupeesToPaise(paid) : 0;
  const m = useSrMutation(() => srApi.registerInvoice({
    po_id: poId, supplier_invoice_number: no.trim(), invoice_date: date, currency_code: currency, taxable_paise: t!, tax_paise: x!, paid_paise: pd ?? 0, document_uri: doc.uri!,
  }));
  useOnOpen(open, () => { setNo(''); setDate(todayIst()); setTaxable(''); setTax(''); setPaid(''); setTouched(false); doc.clear(); m.reset(); });
  const total = t != null && x != null ? t + x : null;
  const errs = {
    no: !no.trim() ? 'Required' : null,
    taxable: t == null || t <= 0 ? 'Enter the taxable value in ₹' : null,
    tax: x == null ? 'Enter the tax in ₹ (0 if none)' : null,
    paid: pd == null ? 'Enter a ₹ amount' : total != null && pd > total ? 'Paid can’t exceed the invoice total' : null,
    doc: !doc.uri ? 'Required' : null,
  };
  const ok = Object.values(errs).every((e) => !e) && !!date;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Register original supplier invoice" subtitle={`${poNumber} · ${supplier} · ${currency}`}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Register invoice" />}>
      <InlineAlert tone="neutral" title="Finance-entered: there is no AP module">
        Append-only once saved — the paid amount caps supplier refunds, the total caps vendor credits.
      </InlineAlert>
      <TextInput label="Supplier invoice number" value={no} onChange={(e) => setNo(e.target.value)} error={touched ? errs.no : null} />
      <DateField label="Invoice date" value={date} onChange={(e) => setDate(e.target.value)} />
      <div className="flex w-full gap-[12px]">
        <TextInput label="Taxable (₹)" mono="number" inputMode="decimal" value={taxable} onChange={(e) => setTaxable(e.target.value)} error={touched ? errs.taxable : null} />
        <TextInput label="Tax (₹)" mono="number" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} error={touched ? errs.tax : null} />
      </div>
      <p className="text-[14px] leading-[20px] text-fg-2">Total {total != null ? formatPaise(total) : '—'}</p>
      <TextInput label="Paid to the supplier (₹)" mono="number" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} error={touched ? errs.paid : null} helper="Leave empty if nothing is paid yet" />
      <EvidenceUpload label="Invoice document" prompt="Supplier invoice (PDF / photo)" evidence={doc} error={touched ? errs.doc : null} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ communication + close (PURCHASE)
const COMM_KINDS = ['CLAIM_NOTICE', 'OUTWARD_NOTICE', 'FOLLOW_UP', 'SUPPLIER_RESPONSE', 'SETTLEMENT', 'CLOSURE', 'OTHER'] as const;
const CHANNELS = ['EMAIL', 'WHATSAPP', 'PHONE', 'PORTAL', 'LETTER', 'OTHER'] as const;

export function CommunicationDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: SupplierCase }) {
  const [kind, setKind] = useState<(typeof COMM_KINDS)[number] | null>(null);
  const [channel, setChannel] = useState<(typeof CHANNELS)[number] | null>(null);
  const [summary, setSummary] = useState('');
  const [touched, setTouched] = useState(false);
  const ev = useEvidence();
  const m = useSrMutation(() => srApi.communication(c.id, { comm_kind: kind!, channel: channel!, summary: summary.trim(), ...(ev.uri ? { evidence_uri: ev.uri } : {}) }));
  useOnOpen(open, () => { setKind(null); setChannel(null); setSummary(''); setTouched(false); ev.clear(); m.reset(); });
  const ok = kind && channel && summary.trim() && ev.ev?.state !== 'uploading';
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record supplier communication" subtitle={`${c.case_number ?? 'Draft'} · ${c.supplier_name_snapshot}`}
      onSubmit={() => { setTouched(true); if (ok) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record" />}>
      <ChoiceChips label="Kind" value={kind} options={opts(COMM_KINDS)} onChange={setKind} error={touched && !kind ? 'Pick one' : null} />
      <ChoiceChips label="Channel" value={channel} options={opts(CHANNELS)} onChange={setChannel} error={touched && !channel ? 'Pick one' : null} />
      <TextAreaField label="Summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} error={touched && !summary.trim() ? 'Required' : null} />
      <EvidenceUpload label="Evidence (optional)" prompt="Sent mail / letter" evidence={ev} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function CloseDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: SupplierCase }) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const ev = useEvidence();
  const m = useSrMutation(() => srApi.close(c.id, { reason: reason.trim(), review_evidence_uri: ev.uri! }));
  useOnOpen(open, () => { setReason(''); setTouched(false); ev.clear(); m.reset(); });
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Close supplier return" subtitle={c.case_number ?? ''}
      onSubmit={() => { setTouched(true); if (reason.trim() && ev.uri) m.mutate(undefined, { onSuccess: onClose }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Close case" />}>
      <EvidenceUpload label="Purchase reviewer evidence" prompt="Closure review note / checklist" evidence={ev} error={touched && !ev.uri ? 'Required' : null} />
      <TextAreaField label="Closure reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={touched && !reason.trim() ? 'Required' : null} />
      <InlineAlert tone="neutral" title="Closing never changes the PO, GRN, stock ledger or AP entries" />
      <FormErrors error={m.error} />
    </Drawer>
  );
}
