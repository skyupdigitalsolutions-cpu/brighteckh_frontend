// Job workspace tab "External vendor" (/p/jobs/:jobId/outsourcing) — backend migration 052 (no Figma frame; kit build).
// When in-house workload is exceeded Purchase sends the unit to an external vendor (a supplier marked as a service
// subcontractor): plan (vendor, reason, expected return date, agreed cost) -> ship (job-work delivery challan on the DC
// series; the job becomes OUTSOURCED) -> vendor started -> received back (the job returns to its previous status: the
// engineer reports, tests and hands off as usual). The vendor invoice can be recorded any time after the ship-out; its amount
// replaces the agreed cost in the job cost. The bell alerts link here; the "Outsourced" sub-tab under Jobs counts the work.
import { useState, type ReactNode } from 'react';
import { IconPrinter, IconTruckDelivery } from '@tabler/icons-react';
import {
  Badge, Button, ButtonLink, DateField, Drawer, EmptyState, ErrorState, FormErrors, Ic, InlineAlert, LookupPicker, StateCard,
  TextAreaField, TextInput, errorBody, useRequired,
} from '../../../ui/desktop';
import { useMe } from '../../../auth/AuthProvider';
import { formatDate, formatDayTime, formatPaise } from '../../../lib/format';
import { printHref } from '../../../print/href';
import { useJobWorkspace } from '../job/JobWorkspace';
import { Fact, H3, TabCard, TabSkeleton } from '../jobtabs/ui';
import {
  OUTSOURCE_LABEL, rupeesToPaise, subcontractorSource, todayIso, useJobCost, useJobOutsourcing, useOutsourceAction,
  type Outsourcing, type OutsourceAction, type OutsourceStatus,
} from './api';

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

type Step = 'plan' | 'ship' | 'in-progress' | 'receive' | 'vendor-invoice' | 'cancel';

export function OutsourcingTab() {
  const { job } = useJobWorkspace();
  const me = useMe();
  const purchase = me.role === 'PURCHASE';
  const q = useJobOutsourcing(job.id);
  const cost = useJobCost(job.id, purchase);
  const [step, setStep] = useState<Step | null>(null);

  if (q.isPending) return <TabSkeleton />;
  if (q.isError) {
    return <StateCard><ErrorState title="Couldn't load the external-vendor record" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard>;
  }
  const { rows, outsource_blocker: blocker, money_visible: money } = q.data;
  const live = rows.find((r) => r.status !== 'CANCELLED' && !(r.status === 'RECEIVED_BACK' && r.vendor_invoice_number));
  const current = live ?? rows[0];
  const history = rows.filter((r) => r !== current);

  return (
    <div className="flex w-full items-start gap-[20px]">
      <div className="flex min-w-0 flex-1 flex-col gap-[20px]">
        {!current ? (
          <TabCard>
            <EmptyState icon={IconTruckDelivery} title="Not sent to an external vendor"
              body={blocker ?? 'When in-house workload is exceeded, send this unit to a service subcontractor. It comes back into the normal repair → test → dispatch flow.'}
              action={purchase && !blocker ? <Button kind="primary" data-testid="outsource-plan" onClick={() => setStep('plan')}>Send to external vendor</Button> : undefined} />
          </TabCard>
        ) : (
          <SendOutCard row={current} money={money} purchase={purchase} onStep={setStep} />
        )}
        {current && !live && purchase && !blocker && (
          <Button kind="secondary" className="self-start" data-testid="outsource-plan" onClick={() => setStep('plan')}>Send to an external vendor again</Button>
        )}
        {history.length > 0 && (
          <TabCard>
            <H3>Earlier send-outs</H3>
            <ul className="flex w-full flex-col gap-[8px]">
              {history.map((h) => (
                <li key={h.id} className="flex items-center gap-[12px] text-[14px] leading-[20px]">
                  <OutsourceBadge row={h} />
                  <span className="min-w-0 flex-1 truncate">{h.vendor_name}{h.challan_number ? ` · ${h.challan_number}` : ''}</span>
                  <span className="text-fg-2">{formatDate(h.created_at)}</span>
                </li>
              ))}
            </ul>
          </TabCard>
        )}
      </div>
      {purchase && (
        <TabCard width={400}>
          <H3>Job cost</H3>
          {cost.isPending ? <p className="text-[14px] text-fg-2">Loading…</p>
            : cost.isError ? <FormErrors error={cost.error} title="Couldn't load the job cost" />
              : (
                <div className="flex w-full flex-col gap-[10px]" data-testid="job-cost">
                  <Line label="Supplier POs" value={formatPaise(cost.data.supplier_po_cost_paise)} />
                  <Line label="External vendor" value={formatPaise(cost.data.external_vendor_cost_paise)} />
                  <Line label="Total cost" value={formatPaise(cost.data.total_cost_paise)} strong />
                  <Line label={cost.data.margin_basis === 'INVOICED' ? 'Invoiced (before tax)' : 'Authorised (before tax)'}
                    value={formatPaise(cost.data.invoiced_taxable_paise ?? cost.data.authorised_value_paise)} />
                  <Line label="Provisional margin" value={formatPaise(cost.data.provisional_margin_paise)} strong />
                  <p className="text-[12px] leading-[16px] text-fg-2">{cost.data.formula}</p>
                </div>
              )}
        </TabCard>
      )}
      <StepDrawer step={step} row={current} jobId={job.id} jobNumber={job.job_number} onClose={() => setStep(null)} />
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

function SendOutCard({ row, money, purchase, onStep }: { row: Outsourcing; money: boolean; purchase: boolean; onStep: (s: Step) => void }) {
  const atVendor = row.status === 'SENT' || row.status === 'IN_PROGRESS';
  const shipped = atVendor || row.status === 'RECEIVED_BACK';
  return (
    <TabCard>
      <div className="flex w-full items-center gap-[12px]">
        <H3 className="flex-1">External vendor · {row.vendor_name}</H3>
        <OutsourceBadge row={row} />
      </div>
      {row.status === 'PLANNED' && (
        <InlineAlert tone="progress" title="Ready to ship">Issue the job-work delivery challan when the unit leaves. The job then shows as outsourced and no in-house work can start on it.</InlineAlert>
      )}
      {atVendor && (
        <InlineAlert tone={row.overdue ? 'blocked' : 'progress'} title={row.overdue ? 'Past the expected return date' : 'At the vendor'}>
          Expected back {formatDate(row.expected_return_date)}. Record the receipt when the unit returns: the engineer is then asked to test it.
        </InlineAlert>
      )}
      {row.status === 'RECEIVED_BACK' && !row.vendor_invoice_number && (
        <InlineAlert tone="progress" title="Back in the normal flow">The engineer reports and tests the unit as usual. Record the vendor invoice to fix the external cost.</InlineAlert>
      )}
      <div className="flex w-full flex-wrap gap-x-[32px] gap-y-[12px]">
        <Fact label="Expected back">{formatDate(row.expected_return_date)}</Fact>
        {money && <Fact label="Agreed cost">{formatPaise(row.agreed_cost_paise)}</Fact>}
        {row.challan_number && <Fact label="Challan">{row.challan_number}</Fact>}
        {row.carrier_name && <Fact label="Carrier" mono={false}>{row.carrier_name}{row.carrier_reference ? ` · ${row.carrier_reference}` : ''}</Fact>}
        {row.vendor_invoice_number && <Fact label="Vendor invoice">{row.vendor_invoice_number} · {formatDate(row.vendor_invoice_date)}</Fact>}
        {money && row.vendor_invoice_amount_paise && <Fact label="Invoice amount">{formatPaise(row.vendor_invoice_amount_paise)}</Fact>}
      </div>
      <dl className="grid w-full grid-cols-[150px_1fr] gap-x-[12px] gap-y-[6px] text-[14px] leading-[20px]">
        <dt className="text-fg-2">Reason</dt><dd>{row.reason}</dd>
        <dt className="text-fg-2">Planned</dt><dd>{formatDayTime(row.created_at)}{row.created_by_name ? ` · ${row.created_by_name}` : ''}</dd>
        {row.dispatched_at && <><dt className="text-fg-2">Shipped</dt><dd>{formatDayTime(row.dispatched_at)}{row.dispatched_by_name ? ` · ${row.dispatched_by_name}` : ''}</dd></>}
        {row.in_progress_at && <><dt className="text-fg-2">Vendor started</dt><dd>{formatDayTime(row.in_progress_at)}{row.progress_note ? ` · ${row.progress_note}` : ''}</dd></>}
        {row.received_at && <><dt className="text-fg-2">Received back</dt><dd>{formatDayTime(row.received_at)}{row.received_by_name ? ` · ${row.received_by_name}` : ''} · {row.received_condition}{row.vendor_return_reference ? ` (vendor ref. ${row.vendor_return_reference})` : ''}</dd></>}
        {row.cancelled_at && <><dt className="text-fg-2">Cancelled</dt><dd>{formatDayTime(row.cancelled_at)} · {row.cancel_reason}</dd></>}
      </dl>
      <div className="flex flex-wrap items-center gap-[8px]">
        {purchase && row.status === 'PLANNED' && <Button kind="primary" data-testid="outsource-ship" onClick={() => onStep('ship')}>Ship to vendor (issue challan)</Button>}
        {purchase && row.status === 'SENT' && <Button kind="secondary" data-testid="outsource-progress" onClick={() => onStep('in-progress')}>Vendor started work</Button>}
        {purchase && atVendor && <Button kind="primary" data-testid="outsource-receive" onClick={() => onStep('receive')}>Received back</Button>}
        {purchase && shipped && !row.vendor_invoice_number && <Button kind="secondary" data-testid="outsource-invoice" onClick={() => onStep('vendor-invoice')}>Record vendor invoice</Button>}
        {row.challan_number && <ButtonLink kind="secondary" to={printHref.vendorChallan(row.id)} icon={<Ic icon={IconPrinter} size={18} />}>Print challan</ButtonLink>}
        {purchase && row.status === 'PLANNED' && <Button kind="ghost" onClick={() => onStep('cancel')}>Cancel send-out</Button>}
      </div>
    </TabCard>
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

function StepDrawer({ step, row, jobId, jobNumber, onClose }: { step: Step | null; row?: Outsourcing; jobId: string; jobNumber: string; onClose: () => void }) {
  const m = useOutsourceAction();
  const [f, setF] = useState<Record<string, string>>({});
  const [vendor, setVendor] = useState<string | null>(null);
  const v = (k: string) => f[k] ?? '';
  const set = (k: string) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const amountKey = step === 'plan' ? 'cost' : 'amount';
  const paise = rupeesToPaise(v(amountKey));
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
  if (!step) return null;
  const [title, cta] = TITLES[step];

  const action = (): OutsourceAction | null => {
    const id = row?.id ?? '';
    switch (step) {
      case 'plan': return { kind: 'plan', jobId, body: { vendor_id: vendor!, reason: v('reason').trim(), expected_return_date: v('date'), agreed_cost_paise: paise! } };
      case 'ship': return { kind: 'ship', id, body: { carrier_name: v('carrier').trim(), carrier_reference: v('ref').trim() || undefined } };
      case 'in-progress': return { kind: 'in-progress', id, body: { note: v('note').trim() || undefined } };
      case 'receive': return { kind: 'receive', id, body: { condition: v('condition').trim(), vendor_return_reference: v('ref').trim() || undefined } };
      case 'vendor-invoice': return { kind: 'vendor-invoice', id, body: { invoice_number: v('invoice').trim(), invoice_date: v('invdate'), amount_paise: paise! } };
      case 'cancel': return { kind: 'cancel', id, body: { reason: v('reason').trim() } };
      default: return null;
    }
  };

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
        const a = action();
        if (!req.ok || !a) { req.showAll(); return; }
        m.mutate(a, { onSuccess: close });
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
          <LookupPicker label="External vendor" source={subcontractorSource} value={vendor} onChange={(id) => setVendor(id)}
            helper="Suppliers marked as service subcontractors (Stock › Suppliers)" {...req.bind('vendor')} />
          <TextAreaField label="Reason" rows={3} maxLength={1000} placeholder="e.g. In-house workload exceeded this week" value={v('reason')} onChange={set('reason')} {...req.bind('reason')} />
          <DateField label="Expected return date" min={todayIso()} value={v('date')} onChange={set('date')} {...req.bind('date')} />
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
