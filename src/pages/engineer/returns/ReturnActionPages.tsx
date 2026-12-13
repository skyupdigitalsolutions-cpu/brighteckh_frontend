// E-R2 · Inspect a returned customer line (BR-12) and E-R3 · Engineer opinion on a supplier warranty-defect line (BR-13).
// Mobile, kit-built (no Figma frames; same treatment as the E-series inspection screens).
// E-R2: GET /return-cases/:caseId → the receipt line (item, received qty, condition, customer reason, receipt photos).
//   POST /return-receipt-lines/:id/inspection { outcome, observed_fault, evidence_uri? } — once per line; the optional photo
//   is uploaded first (POST /uploads). Disposition stays with Purchase.
// E-R3: GET /supplier-returns/:caseId → the case line (item, qty, narrative, defect photos).
//   POST /supplier-return-lines/:id/engineer-opinion { opinion, notes }; an optional test report / photo is then attached as
//   TEST_REPORT evidence on the same line (the opinion API takes no file).
// Each screen: loading · error (incl. not found) · "already done" (empty) · form (success). The server text is shown on refusal.
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { IconCamera, IconCheck, IconPhoto, IconUpload } from '@tabler/icons-react';
import { apiErrorMessages, apiStatus } from '../../../api/http';
import { formatDateTime, formatQty } from '../../../lib/format';
import { AuthedImage } from '../../../ui/desktop/AuthedImage';
import { ActionBar, Button, Card, cx, EmptyState, ErrorState, FormError, InlineAlert, KV, LoadingList, TextArea } from '../../../ui/primitives';
import { MobilePage } from '../../../ui/mobile';
import { MissingFields, RequiredLabel, useRequired } from '../../../ui/forms/required';
import { purchaseApi } from '../../purchase/api';
import { useReturnCase } from '../../returns/api';
import { useSupplierCase } from '../../supplier-returns/api';
import { engReturnsApi, useEngineerMutation, type InspectionOutcome, type Opinion } from './api';

const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const BACK = '/jobs/returns';

const OUTCOMES: { value: InspectionOutcome; help: string }[] = [
  { value: 'NO_FAULT', help: 'Works as specified — can be restocked' },
  { value: 'RETURNABLE', help: 'Resaleable (e.g. cosmetic only) — can be restocked' },
  { value: 'REFURBISH', help: 'Needs refurbishment before resale' },
  { value: 'REPAIR_REQUIRED', help: 'Needs a repair job (BR-02 inward)' },
  { value: 'CUSTOMER_DAMAGE', help: 'Damage caused by the customer' },
  { value: 'UNFIT', help: 'Not fit for resale or repair' },
];
const OPINIONS: { value: Opinion; help: string }[] = [
  { value: 'SUPPLIER_DEFECT', help: 'Manufacturing / supplier defect' },
  { value: 'NO_FAULT_FOUND', help: 'Could not reproduce the fault' },
  { value: 'HANDLING_DAMAGE', help: 'Damaged in handling / installation' },
  { value: 'INCONCLUSIVE', help: 'Needs further testing' },
];

function Choice<V extends string>({ label, options, value, onChange, error, required }: {
  label: string; options: { value: V; help: string }[]; value: V | null; onChange: (v: V) => void; error?: string | null; required?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-2" aria-required={required || undefined}>
      <legend className="mb-1 text-base font-medium leading-6"><RequiredLabel required={required}>{label}</RequiredLabel></legend>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
            className={cx('flex min-h-[56px] items-center gap-3 rounded-[10px] border px-4 py-2 text-left',
              on ? 'border-brand-border bg-brand-subtle' : 'border-line bg-surface hover:border-line-strong')}>
            <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2', on ? 'border-accent bg-accent text-white' : 'border-line-strong')}>
              {on && <IconCheck size={14} stroke={3} />}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-base font-medium leading-6">{nice(o.value)}</span>
              <span className="text-sm leading-5 text-fg-2">{o.help}</span>
            </span>
          </button>
        );
      })}
      {error && <p className="text-sm leading-5 text-st-blocked-fg">{error}</p>}
    </fieldset>
  );
}

/** Optional single file: uploads at once (POST /uploads); returns the file_uri via `uri`. */
function useOneUpload() {
  const [s, setS] = useState<{ name: string; state: 'uploading' | 'uploaded' | 'failed'; uri?: string; preview?: string; error?: string } | null>(null);
  const pick = (f: File) => {
    const preview = f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined;
    setS({ name: f.name, state: 'uploading', preview });
    purchaseApi.upload(f)
      .then((r) => setS({ name: f.name, state: 'uploaded', uri: r.file_uri, preview }))
      .catch((e) => setS({ name: f.name, state: 'failed', preview, error: apiErrorMessages(e).join(' · ') }));
  };
  return { s, pick, clear: () => setS(null), uri: s?.state === 'uploaded' ? s.uri : undefined, busy: s?.state === 'uploading' };
}

function OptionalUpload({ label, accept, up }: { label: string; accept: string; up: ReturnType<typeof useOneUpload> }) {
  const ref = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);
  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) up.pick(f); e.target.value = ''; };
  return (
    <section className="flex flex-col gap-2" aria-label={label}>
      <h2 className="text-base font-medium leading-6">{label} <span className="text-sm font-normal text-fg-2">· optional</span></h2>
      {up.s && (
        <div className={cx('flex items-center gap-3 rounded-[10px] border bg-surface p-2', up.s.state === 'failed' ? 'border-danger' : 'border-line')}>
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-subtle">
            {up.s.preview ? <img src={up.s.preview} alt={up.s.name} className="h-full w-full object-cover" /> : <IconPhoto size={22} className="text-fg-muted" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium leading-5">{up.s.name}</p>
            <p className={cx('text-sm leading-5', up.s.state === 'failed' ? 'text-st-blocked-fg' : 'text-fg-2')}>
              {up.s.state === 'uploading' ? 'Uploading…' : up.s.state === 'failed' ? up.s.error : 'Uploaded'}
            </p>
          </div>
          {up.s.state !== 'uploading' && <Button kind="ghost" size="desktop" onClick={up.clear}>Remove</Button>}
        </div>
      )}
      {!up.s && (
        <div className="flex flex-col gap-2">
          <Button icon={<IconCamera size={20} />} onClick={() => cam.current?.click()}>Take photo</Button>
          <Button kind="secondary" icon={<IconUpload size={20} />} onClick={() => ref.current?.click()}>Choose from gallery</Button>
        </div>
      )}
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={onPick} />
    </section>
  );
}

function Photos({ uris }: { uris: { id: string; file_uri: string; file_name: string | null }[] }) {
  if (uris.length === 0) return <p className="text-sm leading-5 text-fg-2">No photos.</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {uris.map((p) => (
        <li key={p.id} className="h-[72px] w-[72px] overflow-hidden rounded-lg border border-line bg-subtle" title={p.file_name ?? 'photo'}>
          <AuthedImage fileUri={p.file_uri} alt={p.file_name ?? 'photo'}
            fallback={<div className="flex h-full w-full items-center justify-center"><IconPhoto size={24} className="text-fg-muted" /></div>} />
        </li>
      ))}
    </ul>
  );
}

function LoadFailed({ title, error, retry }: { title: string; error: unknown; retry: () => void }) {
  const s = apiStatus(error);
  return (
    <MobilePage title={title} back={BACK}>
      <ErrorState title={s === 404 ? 'Not found' : "Couldn't load this return"} message={s === 404 ? 'It may belong to another company.' : undefined}
        onRetry={s === 404 ? undefined : retry} />
    </MobilePage>
  );
}

// ------------------------------------------------------------------ E-R2 · BR-12 inspection
export function InspectReturnPage() {
  const { caseId = '', lineId = '' } = useParams();
  const nav = useNavigate();
  const q = useReturnCase(caseId);
  const [outcome, setOutcome] = useState<InspectionOutcome | null>(null);
  const [fault, setFault] = useState('');
  const photo = useOneUpload();
  const m = useEngineerMutation(() => engReturnsApi.inspect(lineId, { outcome: outcome!, observed_fault: fault.trim(), ...(photo.uri ? { evidence_uri: photo.uri } : {}) }));
  // Mandatory (API + DB): outcome + observed fault. The photo stays optional.
  const req = useRequired({
    outcome: { label: 'Outcome', value: outcome, message: 'Pick an outcome' },
    fault: { label: 'Observed fault', value: fault },
  });

  if (q.isPending) return <MobilePage title="Inspect return" back={BACK}><LoadingList count={3} /></MobilePage>;
  if (q.isError) return <LoadFailed title="Inspect return" error={q.error} retry={() => void q.refetch()} />;
  const c = q.data;
  const rl = c.receipts.flatMap((r) => r.lines.map((l) => ({ ...l, receipt: r }))).find((l) => l.id === lineId);
  const title = c.rma_number ?? 'Inspect return';
  if (!rl) return <MobilePage title={title} back={BACK}><EmptyState icon={<IconPhoto size={28} />} title="Line not on this return">Go back to the list.</EmptyState></MobilePage>;
  const line = c.lines.find((l) => l.id === rl.return_line_id);
  const photos = rl.evidence.filter((e) => e.evidence_kind === 'RECEIPT_PHOTO');
  const submit = () => {
    if (!req.ok || photo.busy) { req.showAll(); return; }
    m.mutate(undefined, { onSuccess: () => nav(BACK, { replace: true }) });
  };

  return (
    <MobilePage title={`${title} · Inspect`} back={BACK}
      actions={!rl.inspection && rl.status === 'QUARANTINED' ? (
        <ActionBar>
          <FormError messages={m.error ? apiErrorMessages(m.error) : null} />
          <MissingFields missing={req.missing} />
          <Button block busy={m.isPending} disabled={photo.busy || !req.ok} onClick={submit}>Record inspection</Button>
        </ActionBar>
      ) : undefined}>
      <Card title="Returned goods">
        <dl className="flex flex-col gap-2">
          <KV label="Item">{line ? `${line.item_code} · ${line.description}` : '—'}</KV>
          <KV label="Received">{formatQty(rl.received_qty, line?.uom)} · {nice(rl.receipt_condition)}</KV>
          <KV label="Customer">{c.customer_name}</KV>
          <KV label="Reason">{line?.reason ?? '—'}</KV>
          {rl.serial_observed && <KV label="Serial" mono>{rl.serial_observed}</KV>}
          {rl.discrepancy_note && <KV label="Discrepancy">{rl.discrepancy_note}</KV>}
          <KV label="Received at">{formatDateTime(rl.receipt.received_at)}</KV>
        </dl>
        <Photos uris={photos} />
      </Card>
      {rl.inspection ? (
        <EmptyState icon={<IconCheck size={28} />} title="Already inspected">
          {nice(rl.inspection.outcome)} · {rl.inspection.observed_fault} · {formatDateTime(rl.inspection.inspected_at)}
          {c.employee_names[rl.inspection.inspector_id] ? ` · ${c.employee_names[rl.inspection.inspector_id]}` : ''}
        </EmptyState>
      ) : rl.status !== 'QUARANTINED' ? (
        <InlineAlert tone="blocked" title="Not in quarantine yet">Purchase must verify the receipt before it can be inspected.</InlineAlert>
      ) : (
        <>
          <InlineAlert tone="neutral" title="One inspection per line">Purchase decides the disposition (restock, credit, replace …) from your result.</InlineAlert>
          <Choice label="Outcome" options={OUTCOMES} value={outcome} onChange={setOutcome} required error={req.error('outcome')} />
          <TextArea label="Observed fault" rows={4} value={fault} onChange={(e) => setFault(e.target.value)} required error={req.error('fault') ?? undefined}
            onBlur={() => req.touch('fault')}
            helper="What you found — write 'none' if it works" />
          <OptionalUpload label="Inspection photo" accept="image/*" up={photo} />
        </>
      )}
    </MobilePage>
  );
}

// ------------------------------------------------------------------ E-R3 · BR-13 engineer opinion
export function SupplierOpinionPage() {
  const { caseId = '', lineId = '' } = useParams();
  const nav = useNavigate();
  const q = useSupplierCase(caseId);
  const [opinion, setOpinion] = useState<Opinion | null>(null);
  const [notes, setNotes] = useState('');
  const report = useOneUpload();
  // Mandatory (API + DB): opinion + notes. The test report stays optional.
  const req = useRequired({
    opinion: { label: 'Opinion', value: opinion, message: 'Pick an opinion' },
    notes: { label: 'Notes', value: notes },
  });
  const m = useEngineerMutation(async () => {
    const r = await engReturnsApi.opinion(lineId, { opinion: opinion!, notes: notes.trim() });
    if (report.uri) await engReturnsApi.testReport(caseId, lineId, report.uri, report.s?.name ?? 'test-report');
    return r;
  });

  if (q.isPending) return <MobilePage title="Engineer opinion" back={BACK}><LoadingList count={3} /></MobilePage>;
  if (q.isError) return <LoadFailed title="Engineer opinion" error={q.error} retry={() => void q.refetch()} />;
  const c = q.data;
  const l = c.lines.find((x) => x.id === lineId);
  const title = c.case_number ?? 'Supplier return';
  if (!l) return <MobilePage title={title} back={BACK}><EmptyState icon={<IconPhoto size={28} />} title="Line not on this return">Go back to the list.</EmptyState></MobilePage>;
  const last = l.engineer_opinions[l.engineer_opinions.length - 1];
  const open = ['REGISTERED', 'ON_HOLD', 'AUTHORISED'].includes(c.status);
  const submit = () => {
    if (!req.ok || report.busy) { req.showAll(); return; }
    m.mutate(undefined, { onSuccess: () => nav(BACK, { replace: true }) });
  };

  return (
    <MobilePage title={`${title} · Opinion`} back={BACK}
      actions={open && !last ? (
        <ActionBar>
          <FormError messages={m.error ? apiErrorMessages(m.error) : null} />
          <MissingFields missing={req.missing} />
          <Button block busy={m.isPending} disabled={report.busy || !req.ok} onClick={submit}>Record opinion</Button>
        </ActionBar>
      ) : undefined}>
      <Card title="Supplier return line">
        <dl className="flex flex-col gap-2">
          <KV label="Item">{l.item_code} · {l.item_name}</KV>
          <KV label="Quantity">{formatQty(l.qty, l.uom)} · {nice(l.source_location)}</KV>
          <KV label="Supplier">{c.supplier_name_snapshot}</KV>
          <KV label="Reason">{nice(l.reason_code)} · {l.narrative}</KV>
          <KV label="Problem">{c.problem_description}</KV>
          <KV label="Registered">{formatDateTime(c.registered_at)}{c.registered_by_name ? ` · ${c.registered_by_name}` : ''}</KV>
        </dl>
        <Photos uris={l.evidence.filter((e) => e.evidence_kind === 'DEFECT_PHOTO')} />
      </Card>
      {last ? (
        <EmptyState icon={<IconCheck size={28} />} title="Opinion recorded">
          {nice(last.opinion)} · {last.notes} · {formatDateTime(last.recorded_at)}
          {c.employee_names[last.engineer_id] ? ` · ${c.employee_names[last.engineer_id]}` : ''}
        </EmptyState>
      ) : !open ? (
        <InlineAlert tone="blocked" title={`This supplier return is ${nice(c.status).toLowerCase()}`}>No opinion can be added.</InlineAlert>
      ) : (
        <>
          <InlineAlert tone="neutral" title="Needed before Purchase can authorise this warranty-defect return" />
          <Choice label="Opinion" options={OPINIONS} value={opinion} onChange={setOpinion} required error={req.error('opinion')} />
          <TextArea label="Notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} required error={req.error('notes') ?? undefined}
            onBlur={() => req.touch('notes')}
            helper="What you tested and what you found" />
          <OptionalUpload label="Test report" accept="image/*,application/pdf" up={report} />
        </>
      )}
    </MobilePage>
  );
}
