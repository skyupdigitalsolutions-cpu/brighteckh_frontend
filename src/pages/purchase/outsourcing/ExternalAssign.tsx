// C1 (client demo 23 Dec 2026): the Purchase assign / reassign drawers show exactly two tabs, "Internal engineers" (ENGINEER employees,
// POST /jobs/:id/assign) and "External engineers" (the Purchase-managed external engineer list). Choosing an external engineer sends the
// job to that engineer's vendor: POST /jobs/:id/outsourcing { external_engineer_id, reason, expected_return_date, agreed_cost_paise },
// then the normal job-work challan / receive-back flow on the Outsourced tab (052).
import { useEffect, useState, type ReactNode } from 'react';
import { DateField, FormErrors, InlineAlert, LookupRadioList, TextInput, cx, useRequired } from '../../../ui/desktop';
import { externalEngineerSource, rupeesToPaise, todayIso, useJobOutsourcing, useOutsourceAction, type ExternalEngineer } from './api';

export type EngineerKind = 'internal' | 'external';

export function EngineerKindTabs({ value, onChange, disabled }: { value: EngineerKind; onChange: (k: EngineerKind) => void; disabled?: boolean }) {
  const tab = (k: EngineerKind, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={value === k}
      disabled={disabled}
      onClick={() => onChange(k)}
      className={cx('flex-1 rounded-[12px] px-[12px] py-[8px] text-[14px] font-medium leading-[20px]',
        value === k ? 'bg-surface text-fg shadow-glass' : 'text-fg-2 hover:text-fg')}
    >
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Engineer type" className="flex w-full shrink-0 items-center gap-[4px] rounded-[16px] bg-subtle p-[4px]">
      {tab('internal', 'Internal engineers')}
      {tab('external', 'External engineers')}
    </div>
  );
}

/** State + body for the "External engineers" tab. `node` is rendered by the drawer; `submit` sends the job out. */
export function useExternalAssign(jobId: string, open: boolean, listClassName?: string): {
  node: ReactNode; ok: boolean; missing: string[]; pending: boolean; label: string; showAll: () => void;
  submit: (onDone: (name: string) => void) => void;
} {
  const job = useJobOutsourcing(open ? jobId : '');
  const act = useOutsourceAction();
  const [eng, setEng] = useState<ExternalEngineer | null>(null);
  const [reason, setReason] = useState('');
  const [due, setDue] = useState('');
  const [cost, setCost] = useState('');
  const costPaise = rupeesToPaise(cost);
  const live = (job.data?.rows ?? []).find((r) => ['PLANNED', 'SENT', 'IN_PROGRESS'].includes(r.status));
  const blocker = live ? `This job already has an external-vendor send-out (${live.vendor_name}).` : job.data?.outsource_blocker ?? null;
  const req = useRequired({
    eng: { label: 'External engineer', value: eng?.id, message: 'Choose an external engineer.' },
    reason: { label: 'Reason', value: reason, message: 'Say why the job goes to an external engineer.' },
    due: { label: 'Expected return date', value: due && due >= todayIso() ? due : null, message: 'Enter a date from today on.' },
    cost: { label: 'Agreed cost', value: costPaise != null ? costPaise : null, message: 'Enter the agreed cost in ₹ (0 if none).' },
  });
  useEffect(() => {
    if (open) { setEng(null); setReason(''); setDue(''); setCost(''); req.reset(); act.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const node = (
    <>
      {blocker && <InlineAlert tone="blocked" title="Can't send this job out">{blocker}</InlineAlert>}
      <InlineAlert tone="neutral" title="How it works">
        The external engineer becomes the job&apos;s engineer (no parts at this step). They have no login: on the job&apos;s Repair &amp; test
        tab you record their inspection and the parts they need (sourced and quoted as usual), hand them the parts once the customer
        accepts, then record their repair result. The unit goes to them on a job-work challan (ship, then receive back) and, once back,
        goes straight to dispatch: no in-house test.
      </InlineAlert>
      <LookupRadioList
        value={eng?.id ?? null}
        onChange={(_id, row) => setEng(row)}
        source={externalEngineerSource}
        searchPlaceholder="Search external engineers"
        emptyText="No active external engineers. Purchase adds them in Stock › External engineers."
        error={req.error('eng')}
        className="min-h-0 flex-1 !gap-[12px]"
        listClassName={listClassName ?? 'max-h-[260px] overflow-y-auto !gap-[8px] pr-[2px]'}
      />
      <TextInput label="Reason" placeholder="In-house engineers fully booked" value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
      <div className="flex w-full gap-[12px] [&>*]:min-w-px [&>*]:flex-1">
        <DateField bound="future" label="Expected return" value={due} min={todayIso()} onChange={(e) => setDue(e.target.value)} {...req.bind('due')} />
        <TextInput label="Agreed cost (₹)" inputMode="decimal" placeholder="4,500.00" value={cost} onChange={(e) => setCost(e.target.value)} {...req.bind('cost')} />
      </div>
      <FormErrors error={act.error} title="The job wasn't sent out" />
    </>
  );
  return {
    node,
    ok: req.ok && !blocker,
    missing: req.missing,
    pending: act.isPending,
    label: eng ? `Send to ${eng.full_name}` : 'Send to external engineer',
    showAll: req.showAll,
    submit: (onDone) => {
      if (!req.ok || !eng || blocker || costPaise == null) { req.showAll(); return; }
      act.mutate(
        { kind: 'plan', jobId, body: { external_engineer_id: eng.id, reason: reason.trim(), expected_return_date: due, agreed_cost_paise: costPaise } },
        { onSuccess: () => onDone(eng.full_name) },
      );
    },
  };
}
