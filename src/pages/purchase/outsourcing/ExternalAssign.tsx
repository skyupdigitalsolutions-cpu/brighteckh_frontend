// C1 (client demo 23 Dec 2026): the Purchase assign / reassign drawers show exactly two tabs, "Internal engineers" (ENGINEER employees,
// POST /jobs/:id/assign) and "External engineers" (the Purchase-managed external engineer list). Choosing an external engineer sends the
// job to that engineer's vendor: POST /jobs/:id/outsourcing { external_engineer_id, reason, expected_return_date, agreed_cost_paise },
// then the normal job-work challan / receive-back flow on the Outsourced tab (052).
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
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

  // 31 Dec 2026 (live bug): this sits inside the drawer's scrolling body, so nothing in it may shrink (a flex-1 / min-h-0 picker
  // collapsed to zero height and hid the picker + date / cost fields). The picker comes first; only its option list scrolls.
  const node = (
    <div className="flex w-full shrink-0 flex-col items-stretch gap-[16px]" data-testid="external-assign">
      {blocker && <InlineAlert tone="blocked" title="Can't send this job out">{blocker}</InlineAlert>}
      <LookupRadioList
        title="External engineer"
        value={eng?.id ?? null}
        onChange={(_id, row) => setEng(row)}
        source={externalEngineerSource}
        searchable
        searchPlaceholder="Search by name, code or mobile"
        emptyText={(
          <span data-testid="external-engineers-empty">
            No active external engineers yet.{' '}
            <Link to="/p/stock/external-engineers" className="font-medium text-accent underline">Add one in Stock › External engineers</Link>, then come back here.
          </span>
        )}
        error={req.error('eng')}
        className="!gap-[12px]"
        listClassName={listClassName ?? 'max-h-[240px] overflow-y-auto !gap-[8px] pr-[2px]'}
      />
      <TextInput label="Reason" placeholder="In-house engineers fully booked" value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
      <div className="flex w-full flex-wrap gap-[12px] [&>*]:min-w-[180px] [&>*]:flex-1">
        <DateField bound="future" label="Expected return date" value={due} min={todayIso()} onChange={(e) => setDue(e.target.value)} {...req.bind('due')} />
        <TextInput label="Agreed cost (₹)" inputMode="decimal" placeholder="4,500.00" value={cost} onChange={(e) => setCost(e.target.value)} {...req.bind('cost')} />
      </div>
      <InlineAlert tone="neutral" title="How it works">
        They become the job&apos;s engineer (no parts now) and have no login: you record their inspection, parts, repair result and
        returns on the Repair &amp; test tab. The unit goes to them on a job-work challan and, once back, straight to dispatch (no in-house test).
      </InlineAlert>
      <FormErrors error={act.error} title="The job wasn't sent out" />
    </div>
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
