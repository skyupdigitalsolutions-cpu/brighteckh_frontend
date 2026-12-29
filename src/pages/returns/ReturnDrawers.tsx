// BR-12 action drawers (kit Drawer, P1 520 / 640 wide). Each one posts to its BR-12 / adapter endpoint and shows the
// server's refusal verbatim; rules (qty caps, photo gate, window, ledger, refund caps) stay server-side.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IconCamera, IconUpload } from '@tabler/icons-react';
import { apiErrorText } from '../../api/http';
import { formatPaise, formatQty, paiseOrNull, formatDate } from '../../lib/format';
import { minuteInputToIso } from '../../lib/datetime';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  Button, ChoiceChips, DateField, Drawer, FormErrors, Ic, InlineAlert, RequiredLabel, SearchField, SkeletonRows, TextAreaField, TextInput,
  useRequired, useToast,
} from '../../ui/desktop';
import { purchaseApi } from '../purchase/api';
import { useEvidence, useEvidenceMap } from '../supply/order/evidence';
import { CompactInput, EvidenceUpload, MiniHead, MiniRow, Td, Th, TId, TStrong, TText } from '../supply/order/ui';
import {
  num, returnsApi, useJobSearch, useReturnMutation, type ReceiptLine, type ReplacementOutward, type ReturnCase, type ReturnLine,
  type SalesReturnCreditNote,
} from './api';
import { newKey, paiseToRupeesInput, parseQty, rupeesToPaise, todayIst } from './helpers';

const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const opts = <V extends string>(vs: readonly V[]) => vs.map((value) => ({ value, label: nice(value) }));

/** `disabled`: mandatory fields still empty (useRequired().ok false) — the submit can't be pressed until they are filled. */
function Footer({ onClose, busy, label, danger, disabled }: { onClose: () => void; busy: boolean; label: string; danger?: boolean; disabled?: boolean }) {
  return <>
    <Button kind="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
    <Button kind={danger ? 'danger' : 'primary'} type="submit" busy={busy} disabled={disabled}>{label}</Button>
  </>;
}
/** A mandatory label for a non-kit field (CompactInput / EvidenceUpload / section heading). */
const Req = ({ children }: { children: ReactNode }) => <RequiredLabel required>{children}</RequiredLabel>;

/** Upload one file (POST /uploads) then hand the file_uri to `onUploaded` (a write). Used for per-line photos. */
export function UploadButton({ label, onUploaded, accept = 'image/jpeg,image/png,image/webp,image/heic,image/heif', kind = 'secondary' }: {
  label: string; onUploaded: (uri: string, name: string) => Promise<unknown>; accept?: string; kind?: 'secondary' | 'ghost';
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const pick = (f: File) => {
    setBusy(true);
    purchaseApi.upload(f)
      .then((r) => onUploaded(r.file_uri, f.name))
      .catch((e) => toast({ tone: 'blocked', title: 'Upload not saved', body: apiErrorText(e) }))
      .finally(() => setBusy(false));
  };
  const cam = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" accept={accept} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
    <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
    <Button kind={kind} busy={busy} icon={<Ic icon={IconUpload} size={18} />} onClick={() => input.current?.click()}>{label}</Button>
    {accept.startsWith('image/') && (
      <Button kind={kind} disabled={busy} icon={<Ic icon={IconCamera} size={18} />} onClick={() => cam.current?.click()} aria-label={`${label}: take photo`}>Take photo</Button>
    )}
  </>;
}

// ------------------------------------------------------------------ receipt (PURCHASE)
const CONDITIONS = ['SEALED', 'GOOD', 'DAMAGED', 'INCOMPLETE', 'UNKNOWN'] as const;
type RLine = { qty: string; condition: (typeof CONDITIONS)[number]; serial: string; discrepancy: string };
const EMPTY_R: RLine = { qty: '', condition: 'UNKNOWN', serial: '', discrepancy: '' };

export function ReceiptDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: ReturnCase }) {
  const open_ = c.lines.filter((l) => l.status === 'AUTHORISED' && num(l.open_qty) > 0);
  const [rows, setRows] = useState<Record<string, RLine>>({});
  const [notes, setNotes] = useState('');
  const doc = useEvidence();
  // Mandatory upfront (29 Dec 2026): one condition photo per received line is sent WITH the receipt (verification refuses a line
  // without one, 12B-03), so "add photo, then verify" never blocks later.
  const photos = useEvidenceMap();
  const m = useReturnMutation(() => returnsApi.receipt(c.id, {
    lines: open_.filter((l) => rows[l.id]?.qty.trim()).map((l) => {
      const r = rows[l.id];
      return { return_line_id: l.id, qty: parseQty(r.qty)!, condition: r.condition, ...(r.serial.trim() ? { serial: r.serial.trim() } : {}), ...(r.discrepancy.trim() ? { discrepancy: r.discrepancy.trim() } : {}),
        photos: [{ file_uri: photos.uriOf(l.id)!, file_name: photos.nameOf(l.id) }] };
    }),
    ...(doc.uri ? { source_document_uri: doc.uri } : {}),
    ...(notes.trim() ? { notes: notes.trim() } : {}),
  }));
  useEffect(() => { if (open) { setRows({}); setNotes(''); req.reset(); doc.clear(); photos.clearAll(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (id: string, p: Partial<RLine>) => setRows((s) => ({ ...s, [id]: { ...EMPTY_R, ...s[id], ...p } }));
  const err = (l: ReturnLine) => {
    const r = rows[l.id];
    if (!r?.qty.trim()) return null;
    const q = parseQty(r.qty);
    return q == null ? 'Enter a quantity > 0' : q > num(l.open_qty) ? `Max ${formatQty(l.open_qty)} still expected` : null;
  };
  const picked = open_.filter((l) => rows[l.id]?.qty.trim());
  // Mandatory (API + DB): at least one line with a received quantity > 0; condition always has a value (default UNKNOWN).
  const noPhoto = picked.filter((l) => !photos.uriOf(l.id));
  const req = useRequired({
    lines: { label: 'Received quantity', value: picked.length ? picked : null, when: open_.length > 0, message: 'Enter a received quantity on at least one line' },
    photos: { label: 'Condition photo', value: noPhoto.length ? null : 'ok', when: picked.length > 0,
      message: `Add the condition photo for line ${noPhoto.map((l) => l.line_no).join(', ')}` },
  });
  const ok = req.ok && picked.every((l) => !err(l)) && doc.ev?.state !== 'uploading' && !photos.anyBusy;
  return (
    <Drawer open={open} onClose={onClose} width={640} busy={m.isPending} title="Record return receipt" subtitle={`${c.rma_number} · partial receipts allowed`}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record receipt" disabled={!ok} />}>
      <InlineAlert tone="neutral" title="Each received line needs its condition photo">
        The photo is saved with the receipt, so it can be verified straight away; verification posts the goods into QUARANTINE through
        the stock ledger. Received into this company only — a cross-company receipt needs an approved custody exception.
      </InlineAlert>
      {open_.length === 0 ? <InlineAlert tone="blocked" title="Nothing left to receive">Every authorised line is received or closed short.</InlineAlert> : open_.map((l) => {
        const r = rows[l.id] ?? EMPTY_R;
        const e = err(l);
        return (
          <div key={l.id} className="flex w-full flex-col gap-[8px] rounded-[16px] bg-subtle px-[16px] py-[12px]">
            <div className="flex w-full items-center gap-[10px]">
              <span className="min-w-px flex-1 truncate text-[14px] font-medium leading-[20px] text-fg">{l.line_no}. {l.item_code} · {l.description}</span>
              <TText>{formatQty(l.open_qty, l.uom)} expected</TText>
            </div>
            <div className="flex w-full flex-wrap items-start gap-[10px]">
              <CompactInput label={<Req>Received</Req>} aria-required mono inputMode="decimal" className="w-[110px] shrink-0" value={r.qty} onChange={(ev) => set(l.id, { qty: ev.target.value })} onBlur={() => req.touch('lines')} error={e} />
              <CompactInput label="Serial seen" className="w-[150px] shrink-0" value={r.serial} onChange={(ev) => set(l.id, { serial: ev.target.value })} />
              <CompactInput label="Discrepancy" className="min-w-[160px] flex-1" value={r.discrepancy} onChange={(ev) => set(l.id, { discrepancy: ev.target.value })} />
            </div>
            <ChoiceChips label="Condition" required value={r.condition} options={opts(CONDITIONS)} onChange={(v) => set(l.id, { condition: v })} />
            {r.qty.trim() && (
              <div data-testid={`receipt-photo-${l.line_no}`} className="w-full">
                <EvidenceUpload label="Condition photo" required prompt="Photo of the goods as received" evidence={photos.slot(l.id)}
                  error={req.error('photos') && !photos.uriOf(l.id) ? 'Required: verification needs a condition photo of this line' : undefined} />
              </div>
            )}
          </div>
        );
      })}
      {req.error('lines') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{req.error('lines')}.</p>}
      <EvidenceUpload label="Source document (optional)" prompt="Courier slip / delivery note" evidence={doc} />
      <TextAreaField label="Notes (optional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ disposition (PURCHASE)
const DISPOSITIONS = ['RESTOCK', 'QUARANTINE', 'REFURBISH', 'REPLACE', 'CREDIT', 'REFUND', 'REJECT', 'REPAIR_INWARD'] as const;
const DISPOSITION_HELP: Record<(typeof DISPOSITIONS)[number], string> = {
  RESTOCK: 'Back to MAIN_STORE through the ledger — inspection must be NO FAULT or RETURNABLE.',
  QUARANTINE: 'Stays in quarantine (terminal for this RMA).',
  REFURBISH: 'Stays in quarantine for refurbishment (terminal for this RMA).',
  REPLACE: 'A replacement ships on a BR-11 replacement outward.',
  CREDIT: 'Finance issues a BR-08 sales-return credit note.',
  REFUND: 'Finance issues the credit note, then refunds the customer.',
  REJECT: 'Goods go back to the customer (ledger issue out of quarantine) — reference required.',
  REPAIR_INWARD: 'Inspection REPAIR REQUIRED: link the NEW BR-02 job made by the normal inward.',
};

export function DispositionDrawer({ open, onClose, c, line }: { open: boolean; onClose: () => void; c: ReturnCase; line: ReceiptLine | null }) {
  const [kind, setKind] = useState<(typeof DISPOSITIONS)[number] | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [ref, setRef] = useState('');
  const [advance, setAdvance] = useState('');
  const m = useReturnMutation(() => returnsApi.disposition(line!.id, {
    disposition: kind!, qty: parseQty(qty)!, reason: reason.trim(),
    ...(kind === 'REJECT' ? { return_to_customer_ref: ref.trim() } : {}),
    ...(kind === 'REPLACE' && advance ? { replacement_request_id: advance } : {}),
  }));
  const q = parseQty(qty);
  // Mandatory (API + DB): disposition, quantity > 0, reason; REJECT also needs the return-to-customer reference.
  const req = useRequired({
    kind: { label: 'Disposition', value: kind, message: 'Pick one' },
    qty: { label: 'Quantity', value: q, message: 'Enter a quantity > 0' },
    reason: { label: 'Reason', value: reason },
    ref: { label: 'Return-to-customer reference', value: ref, when: kind === 'REJECT', message: 'Required for a reject' },
  });
  useEffect(() => { if (open) { setKind(null); setQty(''); setReason(''); setRef(''); setAdvance(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!line) return null;
  const done = line.dispositions.reduce((a, d) => a + num(d.qty), 0);
  const left = num(line.received_qty) - done;
  const rl = c.lines.find((l) => l.id === line.return_line_id);
  const advances = c.advance_replacements.filter((a) => a.return_line_id === line.return_line_id && a.replacement_request);
  const overQty = q != null && q > left ? `Max ${formatQty(left)} left to dispose` : null;
  const ok = req.ok && !overQty;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Decide disposition"
      subtitle={`${rl ? `${rl.item_code} · ` : ''}${formatQty(left)} of ${formatQty(line.received_qty)} received still to dispose`}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record disposition" disabled={!ok} />}>
      {line.inspection && <InlineAlert tone="neutral" title={`Inspection: ${nice(line.inspection.outcome)}`}>{line.inspection.observed_fault}</InlineAlert>}
      <ChoiceChips label="Disposition" value={kind} options={opts(DISPOSITIONS)} onChange={setKind} required error={req.error('kind')}
        helper={kind ? DISPOSITION_HELP[kind] : undefined} />
      <TextInput label="Quantity" mono inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} {...req.bind('qty')} error={req.error('qty') ?? overQty} />
      {kind === 'REJECT' && <TextInput label="Return-to-customer reference" value={ref} onChange={(e) => setRef(e.target.value)} {...req.bind('ref')} helper="Courier / DC reference of the goods going back" />}
      {kind === 'REPLACE' && advances.length > 0 && (
        <ChoiceChips label="Settle an advance replacement (optional)" value={advance || null}
          options={advances.map((a) => ({ value: a.replacement_request!.id, label: `Advance · ${formatQty(a.qty)}` }))} onChange={setAdvance} />
      )}
      <TextAreaField label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ replacement outward (BR-11 adapter, PURCHASE)
const MODES = ['COURIER', 'CUSTOMER_PICKUP', 'OWN_TRANSPORT', 'OTHER'] as const;

export function CreateOutwardDrawer({ open, onClose, requestId, subtitle }: { open: boolean; onClose: () => void; requestId: string | null; subtitle: string }) {
  const [mode, setMode] = useState<(typeof MODES)[number] | null>(null);
  const [recipient, setRecipient] = useState('');
  const [address, setAddress] = useState('');
  const [carrier, setCarrier] = useState('');
  // Mandatory (API + DB): dispatch mode, recipient, destination address; COURIER also needs the carrier name.
  const req = useRequired({
    mode: { label: 'Dispatch mode', value: mode, message: 'Pick one' },
    recipient: { label: 'Recipient', value: recipient },
    address: { label: 'Destination address', value: address },
    carrier: { label: 'Carrier', value: carrier, when: mode === 'COURIER', message: 'Carrier is required for a courier dispatch' },
  });
  const m = useReturnMutation(() => returnsApi.createOutward({
    replacement_request_id: requestId!, dispatch_mode: mode!, recipient_name: recipient.trim(), destination_address: address.trim(),
    ...(carrier.trim() ? { carrier_name: carrier.trim() } : {}),
  }));
  useEffect(() => { if (open) { setMode(null); setRecipient(''); setAddress(''); setCarrier(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Create replacement outward" subtitle={subtitle}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Create draft outward" disabled={!ok} />}>
      <InlineAlert tone="neutral" title="Same item, quantity and customer as the original sale">
        A replacement ships at no charge on its own ROUT number — the original order line is never re-billed.
      </InlineAlert>
      <ChoiceChips label="Dispatch mode" value={mode} options={opts(MODES)} onChange={setMode} required error={req.error('mode')} />
      <TextInput label="Recipient" value={recipient} onChange={(e) => setRecipient(e.target.value)} {...req.bind('recipient')} />
      <TextAreaField label="Destination address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} {...req.bind('address')} />
      <TextInput label={mode === 'COURIER' ? 'Carrier' : 'Carrier (optional)'} value={carrier} onChange={(e) => setCarrier(e.target.value)} {...req.bind('carrier')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function DispatchOutwardDrawer({ open, onClose, outward }: { open: boolean; onClose: () => void; outward: ReplacementOutward | null }) {
  const pack = useEvidence();
  const custody = useEvidence();
  const [tracking, setTracking] = useState('');
  // Mandatory (API + DB): packing photo + custody handover evidence.
  const req = useRequired({
    pack: { label: 'Packing photo', value: pack.uri },
    custody: { label: 'Custody handover evidence', value: custody.uri },
  });
  const m = useReturnMutation(() => returnsApi.dispatchOutward(outward!.id, {
    packing_photo_uri: pack.uri!, custody_handover_evidence_uri: custody.uri!, ...(tracking.trim() ? { tracking_reference: tracking.trim() } : {}),
  }));
  useEffect(() => { if (open) { pack.clear(); custody.clear(); setTracking(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Dispatch replacement"
      subtitle={`${formatQty(outward?.qty, outward?.uom)} · ${outward?.recipient_name ?? ''}`}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Dispatch" disabled={!ok} />}>
      <InlineAlert tone="neutral" title="Dispatch reserves confirmed stock and issues it out of MAIN_STORE">
        If the ledger has no confirmed stock the server refuses with INSUFFICIENT_STOCK — nothing ships.
      </InlineAlert>
      <EvidenceUpload label={<Req>Packing photo</Req>} prompt="Photo of the packed replacement" evidence={pack} error={req.error('pack')} />
      <EvidenceUpload label={<Req>Custody handover evidence</Req>} prompt="Signed handover / courier receipt" evidence={custody} error={req.error('custody')} />
      <TextInput label="Tracking reference (optional)" value={tracking} onChange={(e) => setTracking(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function DeliveryDrawer({ open, onClose, outward }: { open: boolean; onClose: () => void; outward: ReplacementOutward | null }) {
  const pod = useEvidence();
  const [at, setAt] = useState('');
  const [by, setBy] = useState('');
  // Mandatory (API + DB, "POD: received-by + date"): delivered at, received by, proof of delivery.
  const req = useRequired({
    at: { label: 'Delivered at', value: at },
    by: { label: 'Received by', value: by },
    pod: { label: 'Proof of delivery', value: pod.uri },
  });
  const m = useReturnMutation(() => returnsApi.deliverOutward(outward!.id, { delivered_at: minuteInputToIso(at)!, received_by_name: by.trim(), pod_uri: pod.uri! }));
  useEffect(() => { if (open) { pod.clear(); setAt(''); setBy(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record replacement delivery" subtitle={outward?.outward_number ?? ''}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record delivery" disabled={!ok} />}>
      <DateField withTime label="Delivered at" value={at} onChange={(e) => setAt(e.target.value)} {...req.bind('at')} helper="After dispatch, not in the future" />
      <TextInput label="Received by" value={by} onChange={(e) => setBy(e.target.value)} {...req.bind('by')} />
      <EvidenceUpload label={<Req>Proof of delivery</Req>} prompt="Signed POD" evidence={pod} error={req.error('pod')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ repair inward link (PURCHASE)
export function LinkRepairDrawer({ open, onClose, linkId, customer }: { open: boolean; onClose: () => void; linkId: string | null; customer: string }) {
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search.trim(), 300);
  const [job, setJob] = useState<string | null>(null);
  const jobs = useJobSearch(term || customer, open);
  const m = useReturnMutation(() => returnsApi.linkRepair(linkId!, job!));
  useEffect(() => { if (open) { setSearch(''); setJob(null); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} width={600} busy={m.isPending} title="Link repair job"
      subtitle="The NEW BR-02 job created by the normal inward — same customer, created after the return was received"
      onSubmit={() => { if (job) m.mutate(undefined, { onSuccess: onClose }); }} missing={job ? [] : ['Repair job']}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Link job" disabled={!job} />}>
      <SearchField value={search} onChange={setSearch} width="full" placeholder={`Search jobs (default: ${customer})`} />
      {jobs.isPending ? <SkeletonRows rows={4} widths={[110, 200, 90]} /> : jobs.isError ? <FormErrors error={jobs.error} title="Couldn't load jobs" /> : (
        <div className="flex w-full flex-col">
          <MiniHead size="draft"><Th w={140}>Job</Th><Th grow>Customer · equipment</Th><Th w={110}>Created</Th></MiniHead>
          {jobs.data.rows.length === 0 ? <p className="px-[16px] py-[12px] text-[14px] leading-[20px] text-fg-2">No jobs match.</p> : jobs.data.rows.map((j) => (
            <MiniRow key={j.id} size="draft" onClick={() => setJob(j.id)} selected={job === j.id}>
              <Td w={140}><TId>{j.job_number}</TId></Td>
              <Td grow><TStrong>{j.customer_name} · {j.assembly_name ?? j.observed_model ?? ''}</TStrong></Td>
              <Td w={110}><TText>{formatDate(j.created_at)}</TText></Td>
            </MiniRow>
          ))}
        </div>
      )}
      {!job && <p className="text-[12px] leading-[16px] text-fg-2">Select the job to link.</p>}
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ communications (SALES)
const COMM_KINDS = ['ACKNOWLEDGEMENT', 'RETURN_INSTRUCTIONS', 'REJECTION', 'OUTCOME', 'REFUND_STATUS', 'REPLACEMENT_TRACKING', 'CLOSURE', 'OTHER'] as const;
const COMM_CHANNELS = ['EMAIL', 'WHATSAPP', 'PHONE', 'WEB', 'OTHER'] as const;

export function CommunicationDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: ReturnCase }) {
  const [kind, setKind] = useState<(typeof COMM_KINDS)[number] | null>(null);
  const [channel, setChannel] = useState<(typeof COMM_CHANNELS)[number] | null>(null);
  const [recipient, setRecipient] = useState('');
  const [summary, setSummary] = useState('');
  const ev = useEvidence();
  // Mandatory (API + DB): kind, channel, recipient, summary.
  const req = useRequired({
    kind: { label: 'Kind', value: kind, message: 'Pick one' },
    channel: { label: 'Channel', value: channel, message: 'Pick one' },
    recipient: { label: 'Recipient', value: recipient },
    summary: { label: 'Summary', value: summary },
  });
  const m = useReturnMutation(() => returnsApi.communication(c.id, {
    kind: kind!, channel: channel!, recipient: recipient.trim(), summary: summary.trim(), ...(ev.uri ? { evidence_uri: ev.uri } : {}),
  }));
  useEffect(() => { if (open) { setKind(null); setChannel(null); setRecipient(''); setSummary(''); req.reset(); ev.clear(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok && ev.ev?.state !== 'uploading';
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record customer communication" subtitle={`${c.rma_number ?? 'Return request'} · ${c.customer_name}`}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record" disabled={!ok} />}>
      <InlineAlert tone="neutral" title="Closure needs an outcome communication">
        A rejected return needs a REJECTION / OUTCOME / CLOSURE message after the decision; an authorised one needs an OUTCOME / CLOSURE message after the last disposition.
      </InlineAlert>
      <ChoiceChips label="Kind" value={kind} options={opts(COMM_KINDS)} onChange={setKind} required error={req.error('kind')} />
      <ChoiceChips label="Channel" value={channel} options={opts(COMM_CHANNELS)} onChange={setChannel} required error={req.error('channel')} />
      <TextInput label="Recipient" value={recipient} onChange={(e) => setRecipient(e.target.value)} {...req.bind('recipient')} />
      <TextAreaField label="Summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} {...req.bind('summary')} />
      <EvidenceUpload label="Evidence (optional)" prompt="Sent email / chat screenshot" evidence={ev} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ case evidence (SALES / PURCHASE)
const CASE_EVIDENCE = ['CUSTOMER_PHOTO', 'PART_LABEL', 'DELIVERY_POD', 'INVOICE', 'TEST_REPORT', 'OTHER'] as const;

export function EvidenceDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: ReturnCase }) {
  const [kind, setKind] = useState<(typeof CASE_EVIDENCE)[number] | null>(null);
  const ev = useEvidence();
  // Mandatory (API + DB): kind + the uploaded file.
  const req = useRequired({ kind: { label: 'Kind', value: kind, message: 'Pick one' }, file: { label: 'File', value: ev.uri } });
  const m = useReturnMutation(() => returnsApi.evidence(c.id, { evidence_kind: kind!, file_uri: ev.uri!, ...(ev.ev?.name ? { file_name: ev.ev.name } : {}) }));
  useEffect(() => { if (open) { setKind(null); req.reset(); ev.clear(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Add case evidence" subtitle={c.rma_number ?? 'Return request'}
      onSubmit={() => { if (req.ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Add evidence" disabled={!req.ok} />}>
      <ChoiceChips label="Kind" value={kind} options={opts(CASE_EVIDENCE)} onChange={setKind} required error={req.error('kind')} />
      <EvidenceUpload label={<Req>File</Req>} prompt="Photo, PDF or video" evidence={ev} error={req.error('file')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ advance replacement (SALES / PURCHASE request)
export function AdvanceDrawer({ open, onClose, line }: { open: boolean; onClose: () => void; line: ReturnLine | null }) {
  const [qty, setQty] = useState('');
  const [why, setWhy] = useState('');
  const [risk, setRisk] = useState('');
  const consent = useEvidence();
  const q = parseQty(qty);
  // Mandatory (API + DB): quantity > 0, explanation, commercial risk reference, customer consent.
  const req = useRequired({
    qty: { label: 'Quantity', value: q, message: 'Enter a quantity > 0' },
    why: { label: 'Why ship before the return arrives', value: why },
    risk: { label: 'Commercial risk reference', value: risk },
    consent: { label: 'Customer consent', value: consent.uri },
  });
  const m = useReturnMutation(() => returnsApi.advance(line!.id, { qty: parseQty(qty)!, explanation: why.trim(), customer_consent_uri: consent.uri!, commercial_risk_reference: risk.trim() }));
  useEffect(() => { if (open) { setQty(''); setWhy(''); setRisk(''); req.reset(); consent.clear(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Request advance replacement"
      subtitle={line ? `${line.item_code} · ships before the return arrives` : ''}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={req.missing}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Request" disabled={!ok} />}>
      <InlineAlert tone="neutral" title="Decided by the configured REPLACEMENT_APPROVAL role — never the requester" />
      <TextInput label="Quantity" mono inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} {...req.bind('qty')} />
      <TextAreaField label="Why ship before the return arrives" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} {...req.bind('why')} />
      <TextInput label="Commercial risk reference" value={risk} onChange={(e) => setRisk(e.target.value)} {...req.bind('risk')} helper="e.g. the approval mail / credit limit check" />
      <EvidenceUpload label={<Req>Customer consent</Req>} prompt="Customer's written consent" evidence={consent} error={req.error('consent')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ customer refund (FINANCE, BR-08 adapter)
// Refundable now = min(credit-note remaining, invoice paid − already refunded on that invoice) — the server's
// refundable_paise, the same two caps br08_guard_customer_refund enforces. The amount is typed in rupees, prefilled with
// that maximum, clamped to it as you type, and "Post refund" is disabled while nothing is refundable.
export function RefundDrawer({ open, onClose, cn, loading }: { open: boolean; onClose: () => void; cn: SalesReturnCreditNote | null; loading?: boolean }) {
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('');
  const [ref, setRef] = useState('');
  const [on, setOn] = useState(todayIst());
  const key = useRef(newKey());
  // Never a raw BigInt() on API money: a stale API or a half-loaded read leaves these undefined. Missing = the refund
  // facts are unavailable, and the drawer renders a disabled state instead of guessing (or crashing).
  const maxOrNull = paiseOrNull(cn?.refundable_paise);
  const paidOrNull = paiseOrNull(cn?.invoice_paid_paise);
  const refundedOrNull = paiseOrNull(cn?.invoice_refunded_paise);
  const available = !!cn && maxOrNull != null && paidOrNull != null && refundedOrNull != null;
  const max = maxOrNull ?? 0n;
  const m = useReturnMutation(() => returnsApi.refund(cn!.id, {
    customer_id: cn!.customer_id, amount_paise: rupeesToPaise(amount)!, payment_mode: mode.trim(), payment_reference: ref.trim(), refunded_on: on,
  }, key.current));
  useEffect(() => {
    if (open) { setAmount(max > 0n ? paiseToRupeesInput(max) : ''); setMode(''); setRef(''); setOn(todayIst()); req.reset(); key.current = newKey(); m.reset(); }
  }, [open, cn?.id, available]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Clamp: an amount above what can be refunded now snaps to that maximum. */
  const onAmount = (v: string) => {
    const p = rupeesToPaise(v);
    setAmount(p != null && BigInt(p) > max ? paiseToRupeesInput(max) : v);
  };
  const paise = rupeesToPaise(amount);
  const nothing = available && max <= 0n;
  const locked = !available || nothing;
  const paidLeft = (paidOrNull ?? 0n) - (refundedOrNull ?? 0n);
  // Mandatory (API + DB): amount > 0, payment mode, bank / UTR reference, refund date.
  const req = useRequired({
    amount: { label: 'Amount (₹)', value: paise != null && paise > 0 ? paise : null, message: 'Enter an amount in ₹' },
    mode: { label: 'Payment mode', value: mode },
    ref: { label: 'Bank / UTR reference', value: ref, message: 'Required — the bank / UTR reference of money actually paid out' },
    on: { label: 'Refunded on', value: on },
  });
  const amountErr = !available ? 'Refund info unavailable' : nothing ? 'Nothing refundable now'
    : paise != null && BigInt(paise) > max ? `Max ${formatPaise(max)} refundable now` : null;
  const ok = !locked && req.ok && !amountErr;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Post customer refund"
      subtitle={cn ? `${cn.credit_note_number ?? 'Credit note'}${available ? ` · ${formatPaise(max)} refundable now` : ''}` : ''}
      onSubmit={() => { if (ok) m.mutate(undefined, { onSuccess: onClose }); else req.showAll(); }} missing={locked ? undefined : req.missing}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button kind="primary" type="submit" busy={m.isPending} disabled={!ok}>Post refund</Button>
      </>}>
      {!available ? (
        <InlineAlert tone="blocked" title={loading ? 'Loading refund info…' : 'Refund info unavailable'}>
          {loading
            ? 'Fetching the credit note’s refundable amount from the server.'
            : 'The server did not return the credit note’s refundable amount (credit-note remaining, received on the invoice, refunds already posted), so a refund can’t be posted from here. Close this, reload the page and try again; if it persists, the API may be out of date.'}
        </InlineAlert>
      ) : (
        <>
          <div className="flex w-full flex-col gap-[6px] rounded-[14px] bg-subtle px-[12px] py-[10px] text-[13px] leading-[18px]">
            <RefundFact label="Credit note remaining">{formatPaise(cn.credit_note_remaining_paise)}</RefundFact>
            <RefundFact label="Received on the invoice, less refunds already posted">
              {`${formatPaise(paidOrNull)} − ${formatPaise(refundedOrNull)} = ${formatPaise(paidLeft < 0n ? 0n : paidLeft)}`}
            </RefundFact>
            <RefundFact label="Refundable now (the lower of the two)" strong>{formatPaise(max)}</RefundFact>
          </div>
          {nothing ? (
            <InlineAlert tone="blocked" title="Nothing can be refunded now">
              {paidLeft <= 0n
                ? 'Everything the customer paid on this invoice is already refunded (or nothing was paid yet). Record their payment in Finance first.'
                : 'This credit note is fully refunded.'}
            </InlineAlert>
          ) : (
            <InlineAlert tone="neutral" title="Capped by the credit note AND by what the customer actually paid">
              The amount can&apos;t go above {formatPaise(max)}; the server checks the same caps.
            </InlineAlert>
          )}
        </>
      )}
      <TextInput label="Amount (₹)" mono="number" inputMode="decimal" value={amount} disabled={locked} onChange={(e) => onAmount(e.target.value)}
        {...req.bind('amount')} error={locked ? null : (req.error('amount') ?? amountErr)} helper={locked ? undefined : `Up to ${formatPaise(max)}`} />
      <TextInput label="Payment mode" value={mode} disabled={!available} placeholder="NEFT / RTGS / UPI / cheque" onChange={(e) => setMode(e.target.value)} {...req.bind('mode')} />
      <TextInput label="Bank / UTR reference" value={ref} disabled={!available} onChange={(e) => setRef(e.target.value)} {...req.bind('ref')} />
      <DateField label="Refunded on" value={on} disabled={!available} onChange={(e) => setOn(e.target.value)} {...req.bind('on')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

function RefundFact({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className="flex w-full items-start gap-[12px]">
      <span className="max-w-[60%] shrink-0 text-fg-2">{label}</span>
      <span className={`min-w-0 flex-1 text-right font-mono [overflow-wrap:anywhere] ${strong ? 'font-semibold text-fg' : 'text-fg'}`}>{children}</span>
    </div>
  );
}
