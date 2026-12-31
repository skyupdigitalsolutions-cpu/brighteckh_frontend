// "Send to external vendor" (backend migration 052), placed where the product owner asked (21 Dec 2026):
// - Job page header: <SendToVendorAction> (Purchase, once the job's customer authorisation is AUTHORISED; while a send-out is
//   live it becomes a link to it on the Outsourced pill).
// - Repair & test tab: <JobOutsourcingCard> (the job's send-out with its next steps + the job cost; plan button when allowed).
// - Purchase top-nav pill "Outsourced" (/p/outsourced, next to Dispatch): the register (OutsourcedJobsPage) whose rows open
//   <OutsourcingDetailDrawer> with every step.
// Steps run through <StepDrawer>: plan (vendor, reason, expected return date, agreed cost) -> ship (job-work delivery challan on
// the DC series; job OUTSOURCED) -> vendor started -> received back (job returns to its previous status: the engineer reports,
// tests and hands off as usual) · vendor invoice (any time after ship; replaces the agreed cost) · cancel (before ship only).
import { useState, type ReactNode } from 'react';
import { IconExternalLink, IconPrinter, IconTruckDelivery } from '@tabler/icons-react';
import {
  Badge, Button, ButtonLink, DateField, Drawer, ErrorState, FormErrors, Ic, InlineAlert, LookupPicker, SkeletonRows,
  TextAreaField, TextInput, errorBody, useRequired,
} from '../../../ui/desktop';
import { useMe } from '../../../auth/AuthProvider';
import { formatDate, formatDayTime, formatPaise } from '../../../lib/format';
import { printHref } from '../../../print/href';
import { useJobWorkspace } from '../job/JobWorkspace';
import { Fact, H3, TabCard } from '../jobtabs/ui';
import {
  OUTSOURCE_LABEL, rupeesToPaise, subcontractorSource, todayIso, useJobCost, useJobOutsourcing, useOutsourceAction, useOutsourcing,
  type Outsourcing, type OutsourceAction, type OutsourceStatus,
} from './api';
import { ExternalWorkSection } from './ExternalWork';

export const outsourceTone = (s: OutsourceStatus) =>
  s === 'RECEIVED_BACK' ? 'success' as const : s === 'CANCELLED' ? 'neutral' as const : s === 'PLANNED' ? 'neutral' as const : 'progress' as const;

export function OutsourceBadge({ row }: { row: Pick<Outsourcing, 'status' | 'overdue'> }) {
  return (
    <span className="flex items-center gap-[6px]">
      <Badge tone={outsourceTone(row.status)} label={OUTSOURCE_LABEL[row.status]} />
      {row.overdue && <Badge tone="blocked" label="Overdue" />}
    </span>
  );
}

export type Step = 'plan' | 'ship' | 'in-progress' | 'receive' | 'vendor-invoice' | 'cancel';
const LIVE: OutsourceStatus[] = ['PLANNED', 'SENT', 'IN_PROGRESS'];
export const outsourcedHref = (id: string) => `/p/outsourced?id=${id}`;

/** The next step the register offers on a row (Ship · Received back · Record invoice), or null. */
export function nextStep(r: Outsourcing): { step: Step; label: string } | null {
  if (r.status === 'PLANNED') return { step: 'ship', label: 'Ship to vendor' };
  if (r.status === 'SENT' || r.status === 'IN_PROGRESS') return { step: 'receive', label: 'Received back' };
  if (r.status === 'RECEIVED_BACK' && !r.vendor_invoice_number) return { step: 'vendor-invoice', label: 'Record invoice' };
  return null;
}

/** Job page header action (Purchase): "Send to external vendor" once the job is authorised; a link while a send-out is live. */
export function SendToVendorAction({ jobId, jobNumber }: { jobId: string; jobNumber: string }) {
  const q = useJobOutsourcing(jobId);
  const [open, setOpen] = useState(false);
  if (!q.data) return null;
  const live = q.data.rows.find((r) => LIVE.includes(r.status));
  if (live) {
    return (
      <ButtonLink kind="secondary" to={outsourcedHref(live.id)} icon={<Ic icon={IconTruckDelivery} size={18} />} data-testid="job-outsourced-link">
        External vendor · {OUTSOURCE_LABEL[live.status]}
      </ButtonLink>
    );
  }
  if (!q.data.authorised || q.data.outsource_blocker) return null;
  return (
    <>
      <Button kind="secondary" icon={<Ic icon={IconTruckDelivery} size={18} />} data-testid="job-send-to-vendor" onClick={() => setOpen(true)}>
        Send to external vendor
      </Button>
      <StepDrawer step={open ? 'plan' : null} jobId={jobId} jobNumber={jobNumber} onClose={() => setOpen(false)} />
    </>
  );
}

/** Repair & test tab card: the job's send-out (live, or the latest one) with its steps, the plan button, the job cost. */
export function JobOutsourcingCard() {
  const { job } = useJobWorkspace();
  const purchase = useMe().role === 'PURCHASE';
  const q = useJobOutsourcing(job.id);
  const [step, setStep] = useState<Step | null>(null);
  if (!q.data) return null;
  const { rows, outsource_blocker: blocker, money_visible: money, authorised } = q.data;
  const current = rows.find((r) => r.status !== 'CANCELLED');
  const canPlan = purchase && authorised && !blocker;
  if (!current && !canPlan) return null;
  return (
    <TabCard className="shrink-0">
      {current ? (
        <SendOutView row={current} money={money} purchase={purchase} onStep={setStep} heading />
      ) : (
        <div className="flex w-full items-center gap-[12px]">
          <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
            <H3>External vendor</H3>
            <p className="text-[14px] leading-[20px] text-fg-2">In-house workload exceeded? Send this unit to a service subcontractor. It comes back into the normal repair, test and dispatch flow.</p>
          </div>
          <Button kind="secondary" icon={<Ic icon={IconTruckDelivery} size={18} />} data-testid="repair-send-to-vendor" onClick={() => setStep('plan')}>Send to external vendor</Button>
        </div>
      )}
      {current && canPlan && (
        <Button kind="ghost" className="self-start" onClick={() => setStep('plan')}>Send to an external vendor again</Button>
      )}
      {purchase && current && <JobCostLines jobId={job.id} />}
      <StepDrawer step={step} row={step === 'plan' ? undefined : current} jobId={job.id} jobNumber={job.job_number} onClose={() => setStep(null)} />
    </TabCard>
  );
}

/** Outsourced pill: one send-out with every step, the job cost (Purchase) and links to the job and the challan. */
export function OutsourcingDetailDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useOutsourcing(id ?? '');
  const purchase = useMe().role === 'PURCHASE';
  const [step, setStep] = useState<Step | null>(null);
  const o = q.data;
  return (
    <>
      <Drawer
        open={!!id && !step}
        onClose={onClose}
        width={600}
        bodyGap={16}
        title={o ? o.job_number : 'Send-out'}
        subtitle={o ? [o.customer_name, o.assembly_name, o.serial_number].filter(Boolean).join(' · ') : undefined}
        footer={(
          <>
            {o && <ButtonLink kind="secondary" to={`/p/jobs/${o.job_id}/repair-test`} icon={<Ic icon={IconExternalLink} size={18} />}>Open job</ButtonLink>}
            <Button kind="secondary" onClick={onClose}>Close</Button>
          </>
        )}
      >
        {q.isError ? <ErrorState title="Couldn't load the send-out" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
          : !o ? <SkeletonRows rows={6} widths={[140, 260]} /> : (
            <>
              <SendOutView row={o} money={o.agreed_cost_paise != null} purchase={purchase} onStep={setStep} />
              {purchase && <JobCostLines jobId={o.job_id} />}
            </>
          )}
      </Drawer>
      {o && <StepDrawer step={step} row={o} jobId={o.job_id} jobNumber={o.job_number} onClose={() => setStep(null)} />}
    </>
  );
}

function JobCostLines({ jobId }: { jobId: string }) {
  const cost = useJobCost(jobId);
  if (cost.isError) return <FormErrors error={cost.error} title="Couldn't load the job cost" />;
  if (!cost.data) return null;
  const c = cost.data;
  return (
    <div className="flex w-full flex-col gap-[8px] border-t border-border-default pt-[12px]" data-testid="job-cost">
      <H3>Job cost</H3>
      <Line label="Supplier POs" value={formatPaise(c.supplier_po_cost_paise)} />
      <Line label="External vendor" value={formatPaise(c.external_vendor_cost_paise)} />
      <Line label="Total cost" value={formatPaise(c.total_cost_paise)} strong />
      <Line label={c.margin_basis === 'INVOICED' ? 'Invoiced (before tax)' : 'Authorised (before tax)'} value={formatPaise(c.invoiced_taxable_paise ?? c.authorised_value_paise)} />
      <Line label="Provisional margin" value={formatPaise(c.provisional_margin_paise)} strong />
      <p className="text-[12px] leading-[16px] text-fg-2">{c.formula}</p>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex w-full items-center justify-between gap-[12px] text-[14px] leading-[20px]">
      <span className="text-fg-2">{label}</span>
      <span className={strong ? 'font-mono font-semibold text-fg' : 'font-mono text-fg'}>{value}</span>
    </div>
  );
}

function SendOutView({ row, money, purchase, onStep, heading }: {
  row: Outsourcing; money: boolean; purchase: boolean; onStep: (s: Step) => void; heading?: boolean;
}) {
  const atVendor = row.status === 'SENT' || row.status === 'IN_PROGRESS';
  const shipped = atVendor || row.status === 'RECEIVED_BACK';
  return (
    <div className="flex w-full flex-col items-start gap-[14px]">
      <div className="flex w-full items-center gap-[12px]">
        <H3 className="min-w-0 flex-1 truncate">{heading ? `External vendor · ${row.vendor_name}` : row.vendor_name}</H3>
        <OutsourceBadge row={row} />
      </div>
      {row.status === 'PLANNED' && (
        <InlineAlert tone="progress" title="Ready to ship">Issue the job-work delivery challan when the unit leaves. The job then shows as outsourced{row.external_engineer_id ? ': you keep recording the external engineer\'s steps here.' : ' and no in-house work can start on it.'}</InlineAlert>
      )}
      {atVendor && (
        <InlineAlert tone={row.overdue ? 'blocked' : 'progress'} title={row.overdue ? 'Past the expected return date' : 'At the vendor'}>
          Expected back {formatDate(row.expected_return_date)}. {row.external_engineer_id
            ? 'Record the receipt when the unit returns; with the repair result recorded it is then released for dispatch (no in-house test).'
            : 'Record the receipt when the unit returns: the engineer is then asked to test it.'}
        </InlineAlert>
      )}
      {row.status === 'RECEIVED_BACK' && !row.vendor_invoice_number && !row.external_engineer_id && (
        <InlineAlert tone="progress" title="Back in the normal flow">The engineer reports and tests the unit as usual. Record the vendor invoice to fix the external cost.</InlineAlert>
      )}
      <div className="flex w-full flex-wrap gap-x-[32px] gap-y-[12px]">
        {row.external_engineer_name && <Fact label="External engineer" mono={false}>{row.external_engineer_name}</Fact>}
        <Fact label="Expected back">{formatDate(row.expected_return_date)}</Fact>
        {money && <Fact label="Agreed cost">{formatPaise(row.agreed_cost_paise)}</Fact>}
        {row.challan_number && <Fact label="Challan">{row.challan_number}</Fact>}
        {row.carrier_name && <Fact label="Carrier" mono={false}>{row.carrier_name}{row.carrier_reference ? ` · ${row.carrier_reference}` : ''}</Fact>}
        {row.vendor_invoice_number && <Fact label="Vendor invoice">{row.vendor_invoice_number} · {formatDate(row.vendor_invoice_date)}</Fact>}
        {money && row.vendor_invoice_amount_paise && <Fact label="Invoice amount">{formatPaise(row.vendor_invoice_amount_paise)}</Fact>}
      </div>
      <dl className="grid w-full grid-cols-[130px_1fr] gap-x-[12px] gap-y-[6px] text-[14px] leading-[20px]">
        <dt className="text-fg-2">Reason</dt><dd>{row.reason}</dd>
        <dt className="text-fg-2">Planned</dt><dd>{formatDayTime(row.created_at)}{row.created_by_name ? ` · ${row.created_by_name}` : ''}</dd>
        {row.dispatched_at && <><dt className="text-fg-2">Shipped</dt><dd>{formatDayTime(row.dispatched_at)}{row.dispatched_by_name ? ` · ${row.dispatched_by_name}` : ''}</dd></>}
        {row.in_progress_at && <><dt className="text-fg-2">Vendor started</dt><dd>{formatDayTime(row.in_progress_at)}{row.progress_note ? ` · ${row.progress_note}` : ''}</dd></>}
        {row.received_at && <><dt className="text-fg-2">Received back</dt><dd>{formatDayTime(row.received_at)}{row.received_by_name ? ` · ${row.received_by_name}` : ''} · {row.received_condition}{row.vendor_return_reference ? ` (vendor ref. ${row.vendor_return_reference})` : ''}</dd></>}
        {row.cancelled_at && <><dt className="text-fg-2">Cancelled</dt><dd>{formatDayTime(row.cancelled_at)} · {row.cancel_reason}</dd></>}
      </dl>
      <ExternalWorkSection row={row} purchase={purchase} />
      <div className="flex flex-wrap items-center gap-[8px]">
        {purchase && row.status === 'PLANNED' && <Button kind="primary" data-testid="outsource-ship" onClick={() => onStep('ship')}>Ship to vendor (issue challan)</Button>}
        {purchase && row.status === 'SENT' && <Button kind="secondary" data-testid="outsource-progress" onClick={() => onStep('in-progress')}>Vendor started work</Button>}
        {purchase && atVendor && <Button kind="primary" data-testid="outsource-receive" onClick={() => onStep('receive')}>Received back</Button>}
        {purchase && shipped && !row.vendor_invoice_number && <Button kind="secondary" data-testid="outsource-invoice" onClick={() => onStep('vendor-invoice')}>Record vendor invoice</Button>}
        {row.challan_number && <ButtonLink kind="secondary" to={printHref.vendorChallan(row.id)} icon={<Ic icon={IconPrinter} size={18} />}>Print challan</ButtonLink>}
        {purchase && row.status === 'PLANNED' && <Button kind="ghost" onClick={() => onStep('cancel')}>Cancel send-out</Button>}
      </div>
    </div>
  );
}

const TITLES: Record<Step, [string, string]> = {
  plan: ['Send to external vendor', 'Plan the send-out'],
  ship: ['Ship to vendor', 'Issue challan'],
  'in-progress': ['Vendor started work', 'Save'],
  receive: ['Received back from vendor', 'Record receipt'],
  'vendor-invoice': ['Record vendor invoice', 'Save invoice'],
  cancel: ['Cancel send-out', 'Cancel send-out'],
};

export function StepDrawer({ step, row, jobId, jobNumber, onClose }: {
  step: Step | null; row?: Outsourcing; jobId: string; jobNumber: string; onClose: () => void;
}) {
  const m = useOutsourceAction();
  const [f, setF] = useState<Record<string, string>>({});
  const [vendor, setVendor] = useState<string | null>(null);
  const v = (k: string) => f[k] ?? '';
  const set = (k: string) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const paise = rupeesToPaise(v(step === 'plan' ? 'cost' : 'amount'));
  const req = useRequired({
    vendor: { label: 'External vendor', value: vendor, when: step === 'plan', message: 'Pick a service subcontractor' },
    reason: { label: 'Reason', value: v('reason'), when: step === 'plan' || step === 'cancel', message: 'Say why' },
    date: { label: 'Expected return date', value: v('date'), when: step === 'plan' },
    cost: { label: 'Agreed external cost', value: paise == null ? '' : 'ok', when: step === 'plan', message: 'Enter the agreed amount in ₹' },
    carrier: { label: 'Carrier', value: v('carrier'), when: step === 'ship', message: 'Own vehicle, courier name…' },
    condition: { label: 'Condition on receipt', value: v('condition'), when: step === 'receive' },
    invoice: { label: 'Vendor invoice number', value: v('invoice'), when: step === 'vendor-invoice' },
    invdate: { label: 'Invoice date', value: v('invdate'), when: step === 'vendor-invoice' },
    amount: { label: 'Invoice amount', value: paise == null ? '' : 'ok', when: step === 'vendor-invoice', message: 'Enter the amount in ₹' },
  });
  const close = () => { setF({}); setVendor(null); req.reset(); m.reset(); onClose(); };
  if (!step || (step !== 'plan' && !row)) return null;
  const [title, cta] = TITLES[step];
  const id = row?.id ?? '';
  const action: OutsourceAction | null =
    step === 'plan' ? (vendor && paise != null ? { kind: 'plan', jobId, body: { vendor_id: vendor, reason: v('reason').trim(), expected_return_date: v('date'), agreed_cost_paise: paise } } : null)
      : step === 'ship' ? { kind: 'ship', id, body: { carrier_name: v('carrier').trim(), carrier_reference: v('ref').trim() || undefined } }
        : step === 'in-progress' ? { kind: 'in-progress', id, body: { note: v('note').trim() || undefined } }
          : step === 'receive' ? { kind: 'receive', id, body: { condition: v('condition').trim(), vendor_return_reference: v('ref').trim() || undefined } }
            : step === 'vendor-invoice' ? (paise != null ? { kind: 'vendor-invoice', id, body: { invoice_number: v('invoice').trim(), invoice_date: v('invdate'), amount_paise: paise } } : null)
              : { kind: 'cancel', id, body: { reason: v('reason').trim() } };

  return (
    <Drawer
      open
      onClose={close}
      busy={m.isPending}
      width={520}
      bodyGap={16}
      title={title}
      subtitle={row && step !== 'plan' ? `${jobNumber} · ${row.vendor_name}` : jobNumber}
      missing={req.missing}
      onSubmit={() => {
        if (!req.ok || !action) { req.showAll(); return; }
        m.mutate(action, { onSuccess: close });
      }}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
          <Button kind={step === 'cancel' ? 'danger' : 'primary'} type="submit" busy={m.isPending} disabled={!req.ok} data-testid="outsource-submit">{cta}</Button>
        </>
      )}
    >
      {step === 'plan' && (
        <>
          <LookupPicker label="External vendor" source={subcontractorSource} value={vendor} onChange={(vid) => setVendor(vid)}
            helper="Suppliers marked as service subcontractors (Stock › Suppliers)" {...req.bind('vendor')} />
          <TextAreaField label="Reason" rows={3} maxLength={1000} placeholder="e.g. In-house workload exceeded this week" value={v('reason')} onChange={set('reason')} {...req.bind('reason')} />
          <DateField bound="future" label="Expected return date" min={todayIso()} value={v('date')} onChange={set('date')} {...req.bind('date')} />
          <TextInput label="Agreed external cost (₹, before tax)" inputMode="decimal" placeholder="4,500" value={v('cost')} onChange={set('cost')} {...req.bind('cost')} />
        </>
      )}
      {step === 'ship' && (
        <>
          <InlineAlert tone="progress" title="A job-work delivery challan is issued">It uses the same challan series as customer dispatches. The job shows as outsourced until you record its receipt back.</InlineAlert>
          <TextInput label="Carrier" maxLength={120} placeholder="Own vehicle / courier name" value={v('carrier')} onChange={set('carrier')} {...req.bind('carrier')} />
          <TextInput label="Vehicle no. / AWB / LR" maxLength={120} value={v('ref')} onChange={set('ref')} />
        </>
      )}
      {step === 'in-progress' && (
        <TextAreaField label="Note from the vendor" rows={3} maxLength={1000} placeholder="e.g. Diagnosed, parts on order" value={v('note')} onChange={set('note')} />
      )}
      {step === 'receive' && (
        <>
          <InlineAlert tone="progress" title="The job goes back into the normal flow">It returns to the status it had before it was shipped. The engineer is asked to report and test it.</InlineAlert>
          <TextAreaField label="Condition on receipt" rows={3} maxLength={1000} placeholder="e.g. Repaired, vendor test report enclosed" value={v('condition')} onChange={set('condition')} {...req.bind('condition')} />
          <TextInput label="Vendor's return challan / reference" maxLength={120} value={v('ref')} onChange={set('ref')} />
        </>
      )}
      {step === 'vendor-invoice' && (
        <>
          <TextInput label="Vendor invoice number" maxLength={60} value={v('invoice')} onChange={set('invoice')} {...req.bind('invoice')} />
          <DateField label="Invoice date" max={todayIso()} value={v('invdate')} onChange={set('invdate')} {...req.bind('invdate')} />
          <TextInput label="Invoice amount (₹, before tax)" inputMode="decimal" value={v('amount')} onChange={set('amount')} {...req.bind('amount')}
            helper="Becomes the external cost of the job (replaces the agreed cost). It can be recorded only once." />
        </>
      )}
      {step === 'cancel' && (
        <TextAreaField label="Reason" rows={3} maxLength={1000} value={v('reason')} onChange={set('reason')} {...req.bind('reason')} />
      )}
      <FormErrors error={m.error} title="That wasn't saved" />
    </Drawer>
  );
}
