// Purchase-only drawers (rendered from Purchase screens only; supplier price never reaches a Sales view).
// - Verify order — PO1 240:49300 (drawer 240:49382, 600): check rows (bg-subtle r12 px-14 py-10 gap 10, 16px check, 14/20),
//   evidence choice, neutral "On verify" alert, footer Cancel · Verify & number order (shield-check).
//   API POST /sales-orders/:id/verify {authorisation_event_id, payment_terms?} (a PENDING event). Mandatory upfront (29 Dec 2026):
//   the payment-terms fields are part of Verify (required) unless the order has terms or the company advance policy is NONE. Deviations: the drawn "Evidence decision
//   VERIFIED / REJECTED" and "Note" have no API (verify only) → GapNote; "Customer status is APPROVED" isn't readable → not
//   drawn as a check.
// - Payment terms — PO2 243:47158 (600): Advance chips (4 API values), amount (₹) + %, neutral alert, designer notes G16 / G17,
//   footer Cancel · Save terms. API POST /sales-orders/:id/payment-terms {advance_kind, required_amount_paise (int paise,
//   unless NOT_REQUIRED), required_percent (PERCENTAGE), accepted_terms_evidence_uri *}. "Balance terms" has no field
//   (GapNote); the accepted-terms evidence the API requires is added.
// - Reserve stock — PO2 243:47869 / insufficient 243:48171 (600): KV box, Reserve qty *, helper, shortfall alert; on refusal
//   the blocked alert + "Authorise sourcing for n". API POST /sales-order-lines/:id/reservations {qty} + Idempotency-Key.
//   MAIN STORE allocatable has no read endpoint → GapNote; the server refuses insufficient stock (shown verbatim).
// - Release reservation — PO2 243:49644 (600): neutral "What happens", footer Keep · Release n (danger, x).
//   API POST /sales-reservations/:id/release. The drawn "Reason *" has no API field (GapNote).
// - Authorise sourcing — PO2 243:48480 (L1) / 243:48825 (non-L1 BLOCKED) (600): footer Cancel · Authorise & raise PO (cart).
//   API POST /sales-order-lines/:id/sourcing-authorisations then POST /sales-orders/:id/purchase-orders
//   {sourcing_authorisation_ids:[id]}. The drawn RFQ offer comparison table has no read for a sales line → the chosen offer is
//   entered (supplier, unit price, rank) with offer + comparison evidence. Non-L1 needs MD approver + date + MD evidence
//   (the API accepts them) — blocked with the reason until all three are given.
// - Decide change request — PO3 244:48700 (600): KV box, Decision chips APPROVED / REJECTED, Note, footer Cancel · Save
//   decision. API POST /sales-change-requests/:id/decide {decision, decision_note}. "Raised by" name isn't in the row
//   (requested_by_id only) → the date is shown.
import { supplierPickSource } from '../../billing/sources';
import type { Supplier } from '../../masters/api';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSourcingPlan } from '../sourcing/api';
import { IconCheck, IconShieldCheck, IconShoppingCart, IconStack2, IconX } from '@tabler/icons-react';
import { apiStatus } from '../../../api/http';
import { formatDate, formatDateTime, formatPaise, formatQty } from '../../../lib/format';
import { Button, Drawer, FormErrors, GapNote, Ic, InlineAlert, LookupPicker, TextAreaField, useRequired } from '../../../ui/desktop';
import { employeeSource } from '../../purchase/api';
import {
  ADVANCE_KINDS, newIdempotencyKey, supplyApi, useSalesConfig, useSupplyMutation,
  type AdvanceKind, type Authorisation, type ChangeRequest, type OrderDetail, type OrderLine, type Reservation, type SourcingBody,
} from '../api';
import { lineLabel, num, orderTotalPaise, reservableQty, rupeesToPaise, type Item } from './data';
import { Chips, CompactInput, EvidenceUpload, KVBox, OpenQuestion, Row2 } from './ui';
import { useEvidence } from './evidence';

type Done = (title: string, body: string) => void;
const todayIso = () => new Date().toISOString().slice(0, 10);

function CheckRow({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full items-center gap-[10px] overflow-clip rounded-[12px] bg-subtle px-[14px] py-[10px]">
      <Ic icon={IconCheck} size={16} className="shrink-0 text-fg" />
      <p className="min-w-px flex-1 text-[14px] leading-[20px] text-fg">{children}</p>
    </div>
  );
}

// ------------------------------------------------------------------ payment terms form (shared)
// Used by Verify (mandatory upfront, 29 Dec 2026: the terms ride on the verification when the company advance policy is not
// NONE, so "Record payment terms" can never block a later step) and by the stand-alone Payment terms drawer (orders verified
// before that, or when the policy is NONE and Purchase still records terms).
type TermsBody = NonNullable<Parameters<typeof supplyApi.recordPaymentTerms>[1]>;

function useTermsForm() {
  const [kind, setKind] = useState<AdvanceKind | null>(null);
  const [amount, setAmount] = useState('');
  const [pct, setPct] = useState('');
  const ev = useEvidence();
  const needsAmount = kind !== null && kind !== 'NOT_REQUIRED';
  const paise = rupeesToPaise(amount);
  const p = Number(pct);
  /** useRequired entries (PaymentTermsDto + DB CHECKs): advance kind + accepted-terms evidence; the amount unless NOT REQUIRED;
   *  the % for PERCENTAGE. `when` = the form is part of this submit. */
  const spec = (when: boolean) => ({
    kind: { label: 'Advance', value: kind, when, message: 'Choose the advance the customer accepted.' },
    amount: { label: 'Advance amount', value: paise !== null && paise >= 1 ? paise : null, when: when && needsAmount, message: 'Enter the advance in rupees, e.g. 25000 or 25000.50.' },
    pct: { label: 'Percent of order', value: pct.trim() && p > 0 && p <= 100 ? p : null, when: when && kind === 'PERCENTAGE', message: 'Enter a % between 0 and 100.' },
    ev: { label: 'Accepted terms evidence', value: ev.uri, when, message: ev.busy ? 'Wait for the upload to finish.' : 'Attach the accepted terms (quote acceptance / PO terms).' },
  });
  const body = (): TermsBody => ({
    advance_kind: kind!,
    accepted_terms_evidence_uri: ev.uri!,
    ...(needsAmount ? { required_amount_paise: paise! } : {}),
    ...(kind === 'PERCENTAGE' ? { required_percent: p } : {}),
  });
  const clear = () => { setKind(null); setAmount(''); setPct(''); ev.clear(); };
  return { kind, setKind, amount, setAmount, pct, setPct, ev, needsAmount, spec, body, clear };
}
type TermsForm = ReturnType<typeof useTermsForm>;
type Req = ReturnType<typeof useRequired>;

function TermsFields({ f, req, order }: { f: TermsForm; req: Req; order: OrderDetail }) {
  // Carry-forward: the customer authorisation (PO / confirmation) usually states the terms, so it can be the evidence.
  const authDoc = order.authorisations.find((a) => a.verified_status === 'VERIFIED') ?? order.authorisations.find((a) => a.verified_status === 'PENDING');
  const authLabel = (a: Authorisation) => `${a.source_kind.replace(/_/g, ' ').toLowerCase()}${a.source_reference ? ` ${a.source_reference}` : ''}`;
  return (
    <>
      <KVBox rows={[
        { label: 'Order value (pre-tax)', value: formatPaise(orderTotalPaise(order.lines)), mono: true },
        { label: 'Payment terms on the quote', value: order.payment_terms_snapshot || 'None stated on the quote' },
      ]} />
      <Chips label="Advance" required options={ADVANCE_KINDS} value={f.kind} onChange={f.setKind} error={req.error('kind')} />
      {f.needsAmount && (
        <Row2>
          <CompactInput label="Advance amount (₹)" required inputMode="decimal" mono value={f.amount} onChange={(e) => f.setAmount(e.target.value)} onBlur={() => req.touch('amount')} placeholder="25,000" error={req.error('amount')} />
          {f.kind === 'PERCENTAGE'
            ? <CompactInput label="Percent of order" required inputMode="decimal" mono value={f.pct} onChange={(e) => f.setPct(e.target.value)} onBlur={() => req.touch('pct')} placeholder="30" error={req.error('pct')} helper="Recorded as stated in the terms; not used to compute." />
            : <div />}
        </Row2>
      )}
      <EvidenceUpload label="Accepted terms evidence" required prompt="Attach the accepted terms (image or PDF)" evidence={f.ev} error={req.error('ev')} />
      {!f.ev.uri && authDoc && (
        <Button kind="secondary" data-testid="reuse-po-evidence" icon={<Ic icon={IconCheck} size={18} />} onClick={() => f.ev.reuse(authDoc.evidence_uri, authLabel(authDoc))}>
          Use the customer PO already on this order ({authLabel(authDoc)})
        </Button>
      )}
    </>
  );
}

// ------------------------------------------------------------------ verify
export function VerifyDrawer({ open, onClose, order, subtitle, customer, revisionNo, onDone }: {
  open: boolean; onClose: () => void; order: OrderDetail; subtitle: string; customer: string | null; revisionNo: number | null; onDone: Done;
}) {
  const pending = order.authorisations.filter((a) => a.verified_status === 'PENDING');
  const [pick, setPick] = useState<string | null>(null);
  const chosen = pending.find((a) => a.id === pick) ?? (pending.length === 1 ? pending[0] : null);
  const cfg = useSalesConfig();
  // Same rule as the server (br11 verifyOrder / br11_assert_advance_cleared): terms are needed unless already recorded or the
  // company advance policy is NONE. While the policy loads, ask for them (the server would refuse a verify without them).
  const needsTerms = !order.payment_terms && cfg.data?.policy?.advance_policy !== 'NONE';
  const terms = useTermsForm();
  const req = useRequired({
    ev0: { label: 'Evidence to verify', value: chosen?.id ?? null, message: 'Choose the customer evidence you checked.' },
    ...terms.spec(needsTerms),
  });
  const m = useSupplyMutation((v: { id: string; terms?: TermsBody }) => supplyApi.verifyOrder(order.id, v.id, v.terms));
  const close = () => { setPick(null); terms.clear(); req.reset(); m.reset(); onClose(); };
  const evLabel = (a: Authorisation) => `${a.source_kind.replace(/_/g, ' ')}${a.source_reference ? ` · ${a.source_reference}` : a.customer_email_sender ? ` · ${a.customer_email_sender}` : ''}`;
  const submit = () => {
    if (!req.ok || !chosen) { req.showAll(); return; }
    m.mutate({ id: chosen.id, terms: needsTerms ? terms.body() : undefined }, {
      onSuccess: (o) => {
        const t = o.payment_terms;
        terms.clear(); req.reset(); m.reset();
        onDone(`Order verified · ${o.sales_order_number ?? ''}`, !t ? 'No payment terms are needed (company advance policy NONE). Reservation and sourcing are open.'
          : t.advance_kind === 'NOT_REQUIRED' ? 'Payment terms recorded: no advance. Reservation and sourcing are open.'
            : `Payment terms recorded: advance ${formatPaise(t.required_amount_paise)} sent to Finance for confirmation against a receipt.`);
      },
    });
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={600}
      bodyGap={16}
      title="Verify order"
      subtitle={subtitle}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || terms.ev.busy} icon={<Ic icon={IconShieldCheck} size={18} />}>
            Verify &amp; number order
          </Button>
        </>
      )}
    >
      <p className="w-full text-[14px] font-medium leading-[20px] text-fg">Check the evidence against the order</p>
      <CheckRow>Customer on the PO matches the quote{customer ? ` (${customer})` : ''}</CheckRow>
      <CheckRow>PO items and quantities match the accepted lines ({order.lines.length} {order.lines.length === 1 ? 'line' : 'lines'})</CheckRow>
      <CheckRow>PO prices match the issued revision{revisionNo != null ? ` (r${revisionNo})` : ''}</CheckRow>
      {pending.length > 1 ? (
        <Chips
          label="Evidence to verify"
          required
          options={pending.map((a) => a.id)}
          value={chosen?.id ?? null}
          onChange={setPick}
          error={req.error('ev0')}
          format={(id) => { const a = pending.find((x) => x.id === id)!; return `${evLabel(a)} · ${formatDate(a.received_at)}`; }}
        />
      ) : chosen ? (
        <KVBox rows={[{ label: 'Evidence', value: evLabel(chosen) }, { label: 'Dated', value: formatDate(chosen.received_at) }]} />
      ) : (
        <InlineAlert tone="blocked" title="No pending evidence">Attach the customer PO, order confirmation or authorising email first.</InlineAlert>
      )}
      {needsTerms && (
        <div className="flex w-full flex-col gap-[12px]" data-testid="verify-terms">
          <p className="w-full text-[14px] font-medium leading-[20px] text-fg">Payment terms the customer agreed</p>
          <p className="w-full text-[13px] leading-[18px] text-fg-2">Required to verify: stock can’t be reserved or bought for this order without them.</p>
          <TermsFields f={terms} req={req} order={order} />
        </div>
      )}
      <GapNote code="API">Verify only: the API can’t record a REJECTED evidence decision or a verify note. If the evidence doesn’t match, don’t verify — attach the right evidence instead.</GapNote>
      <InlineAlert tone="neutral" title="On verify">The order gets its SO number and becomes read-only{needsTerms ? '; the payment terms are recorded with it' : ''}.</InlineAlert>
      <FormErrors error={m.error} title="The order wasn't verified" />
    </Drawer>
  );
}

// ------------------------------------------------------------------ payment terms
export function PaymentTermsDrawer({ open, onClose, order, subtitle, onDone }: {
  open: boolean; onClose: () => void; order: OrderDetail; subtitle: string; onDone: Done;
}) {
  const terms = useTermsForm();
  const m = useSupplyMutation((b: TermsBody) => supplyApi.recordPaymentTerms(order.id, b));
  const req = useRequired(terms.spec(true));
  const reset = () => { terms.clear(); req.reset(); m.reset(); };
  const close = () => { reset(); onClose(); };

  const submit = () => {
    if (!req.ok) { req.showAll(); return; }
    m.mutate(terms.body(), {
      onSuccess: (t) => {
        reset();
        onDone('Payment terms recorded', t.advance_kind === 'NOT_REQUIRED'
          ? 'No advance required. Reservation and sourcing are open.'
          : `Advance ${formatPaise(t.required_amount_paise)} sent to Finance for confirmation against a receipt.`);
      },
    });
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={600}
      bodyGap={16}
      title="Payment terms"
      subtitle={subtitle}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || terms.ev.busy} icon={<Ic icon={IconCheck} size={18} />}>Save terms</Button>
        </>
      )}
    >
      <TermsFields f={terms} req={req} order={order} />
      <GapNote code="API">Balance terms (e.g. “30 days from invoice”) have no field in the payment-terms API. The order keeps the quote’s payment terms snapshot.</GapNote>
      <InlineAlert tone="neutral" title="If an advance is required">Finance confirms it against a customer payment receipt.</InlineAlert>
      <AdvancePolicyNote />
      <OpenQuestion>G17 · CLIENT-UNCONFIRMED — whether reservation / sourcing must wait until the advance is CONFIRMED, not just recorded. This screen waits for Finance’s confirmation.</OpenQuestion>
      <FormErrors error={m.error} title="The terms weren't saved" />
    </Drawer>
  );
}

/** G16 answered: the company advance policy is set by System admin (Settings › Policies); show the live value. */
function AdvancePolicyNote() {
  const cfg = useSalesConfig();
  const p = cfg.data?.policy?.advance_policy ?? null;
  if (cfg.isPending) return null;
  return (
    <InlineAlert tone="neutral" title={`Company advance policy: ${p === 'NONE' ? 'NONE' : p === 'PER_ORDER' ? 'PER ORDER' : 'not set'}`}>
      {p === 'NONE'
        ? 'An order with no recorded terms needs no advance; terms you record here still apply.'
        : 'Record the advance terms on each order before reservation / sourcing.'}
      {' '}Set by System admin in Admin › Settings › Policies.
    </InlineAlert>
  );
}

// ------------------------------------------------------------------ reserve
export function ReserveDrawer({ open, onClose, order, line, items, onDone, onSource }: {
  open: boolean; onClose: () => void; order: OrderDetail; line: OrderLine | null; items: Record<string, Item>;
  onDone: Done; onSource: (line: OrderLine, qty: number) => void;
}) {
  // Left to reserve = the server's cap (accepted - requested / confirmed / consumed), not the REQUESTED-only sum.
  const pending = line ? reservableQty(order, line) : 0;
  const [qty, setQty] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  // One Idempotency-Key per user click: a re-click after a network failure (no server answer) reuses it, so the server can't
  // reserve twice; any server answer (success or refusal) ends that attempt.
  const attempt = useRef<{ key: string; qty: number } | null>(null);
  const m = useSupplyMutation((v: { qty: number; key: string }) => supplyApi.reserve(line!.sales_order_line_id!, v.qty, v.key));
  const q = Number(qty || String(pending));
  // Mandatory (ReserveDto): qty > 0 (empty = the line's reservation pending, shown as the placeholder).
  const req = useRequired({ qty: { label: 'Reserve qty', value: q > 0 ? q : null, message: 'Enter a quantity above 0.' } });
  const reset = () => { setQty(''); req.reset(); setFailed(null); attempt.current = null; m.reset(); };
  const close = () => { reset(); onClose(); };
  if (!line) return null;

  const uom = line.uom;
  const err = req.error('qty') ?? (q > pending ? `Max ${formatQty(String(pending), uom)} — left to reserve on this line.` : null);
  const label = lineLabel(line, items);

  const submit = () => {
    if (!req.ok) { req.showAll(); return; }
    if (err) return;
    if (!attempt.current || attempt.current.qty !== q) attempt.current = { key: newIdempotencyKey(), qty: q };
    const key = attempt.current.key;
    setFailed(null);
    m.mutate({ qty: q, key }, {
      onSuccess: (r) => {
        attempt.current = null;
        if (r.state === 'FAILED') { setFailed(r.error_message ?? 'The ledger refused the reservation.'); return; }
        reset();
        onDone('Stock reserved', `${formatQty(r.requested_qty, uom)} of ${label} reserved from MAIN STORE (${r.state}).`);
      },
      onError: (e) => { if (apiStatus(e)) attempt.current = null; },
    });
  };

  const shortfall = Math.max(0, pending - q);
  const refused = failed || (m.error && apiStatus(m.error) ? true : null);
  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={600}
      bodyGap={16}
      title="Reserve stock"
      subtitle={`${order.sales_order_number ?? 'Draft'} · ${label}`}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || q > pending} icon={<Ic icon={IconStack2} size={18} />}>
            Reserve {q > 0 ? formatQty(String(q), uom) : ''}
          </Button>
        </>
      )}
    >
      <KVBox rows={[
        { label: 'Ordered', value: formatQty(line.accepted_qty, uom), mono: true },
        { label: 'Already reserved', value: formatQty(line.reserved_qty ?? '0', uom), mono: true },
        { label: 'Sourcing authorised', value: formatQty(line.sourcing_authorised_qty ?? '0', uom), mono: true },
        { label: 'Left to reserve', value: formatQty(String(pending), uom), mono: true },
      ]} />
      <GapNote code="API">MAIN STORE allocatable stock has no read endpoint here. The server checks the live ledger when you reserve and refuses a shortfall.</GapNote>
      <CompactInput
        label="Reserve qty"
        required
        inputMode="decimal"
        mono
        value={qty}
        placeholder={formatQty(String(pending))}
        onChange={(e) => { setQty(e.target.value.replace(/[^\d.]/g, '')); setFailed(null); }}
        onBlur={() => req.touch('qty')}
        error={err ?? (refused ? 'The ledger has less allocatable in MAIN STORE' : null)}
        helper={`Max ${formatQty(String(pending), uom)} — MAIN STORE only. Other locations are never used.`}
      />
      {!refused && !err && shortfall > 0 && (
        <InlineAlert tone="progress" title={`Shortfall ${formatQty(String(shortfall), uom)}`}>
          After reserving, authorise sourcing for the remaining {formatQty(String(shortfall), uom)} from a supplier offer.
        </InlineAlert>
      )}
      {failed && <InlineAlert tone="blocked" title="Insufficient stock — reservation FAILED">{failed} Nothing was reserved.</InlineAlert>}
      <FormErrors error={m.error} title="Reservation refused — nothing was reserved" />
      {(refused || shortfall > 0) && (
        <Button kind="secondary" block icon={<Ic icon={IconShoppingCart} size={18} />} onClick={() => { const n = refused ? pending : shortfall; reset(); onSource(line, n); }}>
          Authorise sourcing for {formatQty(String(refused ? pending : shortfall))}
        </Button>
      )}
    </Drawer>
  );
}

// ------------------------------------------------------------------ release
export function ReleaseDrawer({ open, onClose, order, line, items, reservations, onDone }: {
  open: boolean; onClose: () => void; order: OrderDetail; line: OrderLine | null; items: Record<string, Item>; reservations: Reservation[]; onDone: Done;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const chosen = reservations.find((r) => r.id === pick) ?? (reservations.length === 1 ? reservations[0] : null);
  const m = useSupplyMutation((id: string) => supplyApi.releaseReservation(id));
  const close = () => { setPick(null); m.reset(); onClose(); };
  if (!line) return null;
  const uom = line.uom;
  const label = lineLabel(line, items);
  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={600}
      bodyGap={16}
      title="Release reservation"
      subtitle={`${order.sales_order_number ?? ''} · ${label}${chosen ? ` · ${formatQty(chosen.requested_qty, uom)} ${chosen.state}` : ''}`}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Keep</Button>
          <Button
            kind="danger"
            busy={m.isPending}
            disabled={!chosen}
            icon={<Ic icon={IconX} size={18} />}
            onClick={() => chosen && m.mutate(chosen.id, { onSuccess: () => { m.reset(); onDone('Reservation released', `${formatQty(chosen.requested_qty, uom)} of ${label} returned to MAIN STORE allocatable.`); } })}
          >
            Release {chosen ? formatQty(chosen.requested_qty, uom) : ''}
          </Button>
        </>
      )}
    >
      {reservations.length > 1 && (
        <Chips
          label="Reservation"
          required
          options={reservations.map((r) => r.id)}
          value={chosen?.id ?? null}
          onChange={setPick}
          format={(id) => { const r = reservations.find((x) => x.id === id)!; return `${formatQty(r.requested_qty, uom)} · ${formatDate(r.confirmed_at ?? r.created_at)}`; }}
        />
      )}
      <InlineAlert tone="neutral" title="What happens">
        {chosen ? formatQty(chosen.requested_qty, uom) : 'The quantity'} returns to MAIN STORE allocatable. The line goes back to reservation pending. A reservation already on an outward line can’t be released.
      </InlineAlert>
      <GapNote code="API">The release API takes no reason — note it on the order if needed.</GapNote>
      <FormErrors error={m.error} title="The reservation wasn't released" />
    </Drawer>
  );
}

// ------------------------------------------------------------------ sourcing
const RANKS = ['1', '2', '3', '4', '5'] as const;

export function SourcingDrawer({ open, onClose, order, line, items, initialQty, onDone }: {
  open: boolean; onClose: () => void; order: OrderDetail; line: OrderLine | null; items: Record<string, Item>; initialQty: number; onDone: Done;
}) {
  const [supplier, setSupplier] = useState('');
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [supplierRow, setSupplierRow] = useState<Supplier | null>(null);
  const [price, setPrice] = useState('');
  const [rank, setRank] = useState<(typeof RANKS)[number]>('1');
  const [qty, setQty] = useState('');
  const [md, setMd] = useState<string | null>(null);
  const [mdAt, setMdAt] = useState(todayIso());
  const offerEv = useEvidence();
  const compEv = useEvidence();
  const mdEv = useEvidence();
  // 053 (B5): the supplier PO waits for the customer's recorded acceptance; the costed quote line pre-fills the supplier.
  const plan = useSourcingPlan(order.id, open);
  const accepted = plan.data?.customer_accepted ?? order.customer_accepted ?? false;
  const planLine = line ? plan.data?.lines.find((l) => l.sales_order_line_id === line.sales_order_line_id) : undefined;
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!open || prefilled || !planLine?.supplier_name) return;
    setSupplier(planLine.supplier_name);
    setSupplierId(planLine.supplier_id ?? null);
    if (planLine.supplier_unit_price) setPrice(String(Number(planLine.supplier_unit_price)));
    const r = String(planLine.price_rank ?? '');
    if ((RANKS as readonly string[]).includes(r)) setRank(r as (typeof RANKS)[number]);
    setPrefilled(true);
  }, [open, prefilled, planLine]);
  const m = useSupplyMutation(async (b: SourcingBody) => {
    const auth = await supplyApi.authoriseSourcing(line!.sales_order_line_id!, b);
    try {
      const po = await supplyApi.raiseSalesOrderPo(order.id, { sourcing_authorisation_ids: [auth.id] });
      return { auth, po, poError: null as unknown };
    } catch (e) {
      return { auth, po: null, poError: e };
    }
  });
  const q = Number(qty || String(initialQty));
  const nonL1 = rank !== '1';
  const unit = Number(price.replace(/,/g, ''));
  const priceOk = !!price.trim() && unit >= 0 && /^\d+(\.\d+)?$/.test(price.replace(/,/g, '').trim());
  // Mandatory (CreateSalesSourcingDto + DB CHECKs): supplier, unit price, rank, qty, supplier offer + comparison evidence;
  // a non-L1 rank also needs the MD approver, date and approval evidence.
  const req = useRequired({
    supplier: { label: 'Supplier', value: supplier, message: 'Enter the supplier.' },
    price: { label: 'Unit price', value: priceOk ? unit : null, message: 'Enter the supplier unit price in ₹.' },
    qty: { label: 'Qty to source', value: q >= 1 ? q : null, message: 'Enter at least 1.' },
    offer: { label: 'Supplier offer', value: offerEv.uri, message: 'Attach the supplier offer.' },
    comp: { label: 'Comparison evidence', value: compEv.uri, message: 'Attach the comparison (L1 / L2 / L3).' },
    md: { label: 'MD approved by', value: md, when: nonL1, message: 'Choose who gave the MD approval.' },
    mdAt: { label: 'MD approved on', value: mdAt, when: nonL1, message: 'Enter the MD approval date.' },
    mdEv: { label: 'MD approval evidence', value: mdEv.uri, when: nonL1, message: 'Attach the MD’s approval.' },
  });
  const reset = () => {
    setSupplier(''); setSupplierId(null); setSupplierRow(null); setPrice(''); setRank('1'); setQty(''); setMd(null); setMdAt(todayIso()); req.reset();
    setPrefilled(false);
    offerEv.clear(); compEv.clear(); mdEv.clear(); m.reset();
  };
  const close = () => { reset(); onClose(); };
  if (!line) return null;

  const uom = line.uom;
  const label = lineLabel(line, items);
  const uploading = offerEv.busy || compEv.busy || mdEv.busy;

  const submit = () => {
    if (!req.ok) { req.showAll(); return; }
    if (uploading) return;
    m.mutate({
      quantity: q,
      supplier_name: supplier.trim(),
      ...(supplierId ? { supplier_id: supplierId } : {}),
      supplier_unit_price: unit,
      supplier_offer_evidence_uri: offerEv.uri!,
      comparison_evidence_uri: compEv.uri!,
      selected_rank: Number(rank),
      ...(nonL1 ? { md_approved_by_id: md!, md_approved_at: `${mdAt}T00:00:00+05:30`, md_approval_evidence_uri: mdEv.uri! } : {}),
    });
  };

  const r = m.data;
  if (r) {
    const finish = () => {
      const ok = !r.poError;
      const body = `${formatQty(r.auth.quantity, uom)} of ${label} from ${r.auth.supplier_name_snapshot}${r.po ? ` · ${r.po.po_number} (SALES ORDER)` : ''}.`;
      reset();
      if (ok) onDone('Sourcing authorised · PO raised', body); else onClose();
    };
    return (
      <Drawer
        open={open}
        onClose={finish}
        width={600}
        bodyGap={16}
        title="Authorise sourcing"
        subtitle={`${order.sales_order_number ?? ''} · ${label}`}
        footer={<Button kind="secondary" onClick={finish}>Close</Button>}
      >
        <InlineAlert tone="success" title="Sourcing authorised">
          {formatQty(r.auth.quantity, uom)} from {r.auth.supplier_name_snapshot} at ₹{r.auth.supplier_unit_price} / unit (L{r.auth.selected_rank}).
        </InlineAlert>
        {r.poError
          ? <FormErrors error={r.poError} title="The supplier PO wasn't raised — raise it from the Sourcing card" />
          : <InlineAlert tone="success" title={`${r.po?.po_number ?? 'PO'} raised`}>SALES ORDER supplier PO, same PO series as repair POs (no job number). Release it from the PO screen.</InlineAlert>}
      </Drawer>
    );
  }

  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={600}
      bodyGap={16}
      title="Authorise sourcing"
      subtitle={`${order.sales_order_number ?? ''} · ${label} · shortfall ${formatQty(String(initialQty), uom)}`}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || uploading || !accepted} icon={<Ic icon={IconShoppingCart} size={18} />}>Authorise &amp; raise PO</Button>
        </>
      )}
    >
      {!accepted && !plan.isPending && (
        <InlineAlert tone="blocked" title="Waiting for the customer to accept the quotation">
          The supplier PO can be raised only after Sales records the customer's acceptance on the quote this order came from.
        </InlineAlert>
      )}
      <p className="w-full text-[14px] font-medium leading-[20px] text-fg">Supplier offer (Purchase only)</p>
      {planLine?.supplier_name ? (
        <InlineAlert tone="neutral" title="Filled from the customer quote's costing">
          {planLine.supplier_name}{planLine.supplier_quote_number ? ` · quote ${planLine.supplier_quote_number}` : ''} · rank L{planLine.price_rank ?? '?'}.
          Attach the supplier offer and the comparison as usual.
        </InlineAlert>
      ) : (
        <GapNote code="API">This line was priced by hand (no supplier quote on the customer quote): enter the chosen offer and attach the supplier offer and the comparison.</GapNote>
      )}
      <LookupPicker
        label="Supplier (master)" placeholder="Search the Supplier Master" value={supplierId} source={supplierPickSource}
        helper="Picking fills the supplier name and links the PO to the master. Not listed? Type the name below."
        onChange={(id, row) => { setSupplierId(id ?? null); setSupplierRow(row ?? null); if (row) setSupplier(row.display_name || row.legal_name); }}
      />
      {supplierRow && (
        <p className="w-full text-[12px] leading-[16px] text-fg-2" data-testid="supplier-context">
          {[supplierRow.supplier_code, supplierRow.contact_person, supplierRow.mobile, supplierRow.email, supplierRow.gstin && `GSTIN ${supplierRow.gstin}`,
            supplierRow.payment_terms && `Terms: ${supplierRow.payment_terms}`].filter(Boolean).join(' · ')}
        </p>
      )}
      <Row2>
        <CompactInput label="Supplier" required value={supplier} maxLength={200} onChange={(e) => { setSupplier(e.target.value); if (supplierId) { setSupplierId(null); setSupplierRow(null); } }} onBlur={() => req.touch('supplier')} placeholder="Supplier name" error={req.error('supplier')} />
        <CompactInput label="Unit price (₹)" required inputMode="decimal" mono value={price} onChange={(e) => setPrice(e.target.value)} onBlur={() => req.touch('price')} placeholder="17,064.00" error={req.error('price')} />
      </Row2>
      <Row2>
        <Chips label="Rank selected" required options={RANKS} value={rank} onChange={setRank} format={(v) => `L${v}`} />
        <CompactInput label="Qty to source" required inputMode="decimal" mono value={qty} placeholder={formatQty(String(initialQty))} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ''))} onBlur={() => req.touch('qty')} error={req.error('qty')} helper={uom ? `In ${uom}` : undefined} />
      </Row2>
      <EvidenceUpload label="Supplier offer" required prompt="Attach the supplier’s offer" evidence={offerEv} error={req.error('offer')} />
      <EvidenceUpload label="Comparison evidence" required prompt="Attach the offer comparison (L1 / L2 / L3)" evidence={compEv} error={req.error('comp')} />
      {nonL1 ? (
        <>
          <InlineAlert tone="blocked" title="Not the L1 offer">Choosing L{rank} needs MD approval evidence.</InlineAlert>
          <LookupPicker label="MD approved by" placeholder="Select the approver" value={md} onChange={(id) => setMd(id)} source={employeeSource()} {...req.bind('md')} />
          <CompactInput label="MD approved on" required type="date" value={mdAt} max={todayIso()} onChange={(e) => setMdAt(e.target.value)} onBlur={() => req.touch('mdAt')} error={req.error('mdAt')} />
          <EvidenceUpload label="MD approval evidence" required prompt="Attach the MD’s approval (email / signed note)" evidence={mdEv} error={req.error('mdEv')} />
          <OpenQuestion>G23 · CLIENT-UNCONFIRMED — how MD evidence for a non-L1 offer is captured (document upload vs MD approval in the app) is not decided. The API takes an approver, a date and an evidence file.</OpenQuestion>
        </>
      ) : (
        <InlineAlert tone="success" title="L1 selected">No MD evidence needed. Next: a SALES ORDER supplier PO is raised (same PO series, no job number).</InlineAlert>
      )}
      <FormErrors error={m.error} title="Sourcing wasn't authorised" />
    </Drawer>
  );
}

// ------------------------------------------------------------------ decide change request
export function DecideChangeDrawer({ open, onClose, order, request, items, onDone }: {
  open: boolean; onClose: () => void; order: OrderDetail; request: ChangeRequest | null; items: Record<string, Item>; onDone: Done;
}) {
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const [note, setNote] = useState('');
  const m = useSupplyMutation((v: { id: string; decision: 'APPROVED' | 'REJECTED'; note: string }) =>
    supplyApi.decideChangeRequest(v.id, { decision: v.decision, ...(v.note ? { decision_note: v.note } : {}) }));
  // Mandatory (DecideChangeRequestDto): the decision. The note stays optional.
  const req = useRequired({ decision: { label: 'Decision', value: decision, message: 'Choose a decision.' } });
  const reset = () => { setDecision(null); setNote(''); req.reset(); m.reset(); };
  const close = () => { reset(); onClose(); };
  if (!request) return null;
  const line = order.lines.find((l) => l.sales_order_line_id === request.sales_order_line_id);
  const lineText = line ? lineLabel(line, items) : 'Whole order';

  const submit = () => {
    if (!req.ok || !decision) { req.showAll(); return; }
    m.mutate({ id: request.id, decision, note: note.trim() }, {
      onSuccess: (r) => {
        reset();
        const cancel = r.change_request.change_kind === 'CANCELLATION';
        onDone(
          `${cancel ? 'Cancellation' : 'Change request'} ${r.change_request.decision}`,
          cancel && r.change_request.decision === 'APPROVED'
            ? `${lineText} cancelled. Order is now ${r.order.status.replace(/_/g, ' ')}.`
            : `${r.change_request.change_kind.replace(/_/g, ' ')} · ${lineText} — decision recorded.`,
        );
      },
    });
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={600}
      bodyGap={16}
      title="Decide change request"
      subtitle={`${order.sales_order_number ?? ''} · ${request.change_kind.replace(/_/g, ' ')} · ${lineText}`}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} icon={<Ic icon={IconCheck} size={18} />}>Save decision</Button>
        </>
      )}
    >
      <KVBox rows={[
        { label: 'Raised', value: formatDateTime(request.created_at) },
        { label: 'Reason', value: request.reason },
        ...(request.financial_impact_description ? [{ label: 'Financial impact', value: request.financial_impact_description }] : []),
      ]} />
      <Chips label="Decision" required options={['APPROVED', 'REJECTED'] as const} value={decision} onChange={setDecision} error={req.error('decision')} />
      <CompactInput label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why — recorded with the decision" />
      <InlineAlert tone="neutral" title="What a decision does">
        Only an APPROVED CANCELLATION changes data (the line / order is cancelled if nothing is shipped, invoiced, reserved or on a PO). Other kinds record the decision; make the agreed change through the normal flow.
      </InlineAlert>
      <FormErrors error={m.error} title="The decision wasn't saved" />
    </Drawer>
  );
}

/** 039 · Short-close a line: the customer will not take the undelivered balance. Purchase only; reason required. */
export function ShortCloseDrawer({ open, onClose, order, line, items, onDone }: {
  open: boolean; onClose: () => void; order: OrderDetail; line: OrderLine | null; items: Record<string, Item>; onDone: Done;
}) {
  const [reason, setReason] = useState('');
  const req = useRequired({ reason: { label: 'Reason', value: reason, message: 'Say why the balance will not be delivered' } });
  const m = useSupplyMutation((id: string) => supplyApi.shortCloseLine(id, reason.trim()));
  const close = () => { setReason(''); req.reset(); m.reset(); onClose(); };
  if (!line) return null;
  const left = Math.max(0, num(line.accepted_qty) - num(line.delivered_qty));
  const label = lineLabel(line, items);
  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      width={560}
      bodyGap={16}
      title="Short-close line"
      subtitle={`${order.sales_order_number ?? ''} · ${label}`}
      missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate(line.sales_order_line_id!, { onSuccess: () => { const t = reason.trim(); setReason(''); m.reset();
          onDone('Line short-closed', `${formatQty(String(left), line.uom)} of ${label} will not be delivered (${t}).`); } });
      }}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Keep open</Button>
          <Button kind="danger" type="submit" busy={m.isPending} disabled={!req.ok} icon={<Ic icon={IconX} size={18} />}>
            Short-close {formatQty(String(left), line.uom)}
          </Button>
        </>
      )}
    >
      <InlineAlert tone="progress" title={`${formatQty(line.delivered_qty, line.uom)} delivered of ${formatQty(line.accepted_qty, line.uom)}`}>
        The undelivered {formatQty(String(left), line.uom)} is closed for good: nothing more can be reserved, sourced or shipped for
        this line, and the order can close once what was delivered is invoiced. Release any reservation for it first.
      </InlineAlert>
      <TextAreaField label="Reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Customer accepted 4 of 6; balance cancelled by email" {...req.bind('reason')} />
      <FormErrors error={m.error} title="The line wasn't short-closed" />
    </Drawer>
  );
}
