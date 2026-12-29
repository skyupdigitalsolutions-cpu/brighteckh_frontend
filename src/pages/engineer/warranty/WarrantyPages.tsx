// E-W1 · Warranty assessments (BR-09, ENGINEER, mobile; kit build — same treatment as E-R1 Returns).
//   /jobs/warranty                  GET /engineer/support-assessments: returned units of open warranty cases where I am the
//                                   current accepted engineer of the repeat job. Server `sort` order (Sort control, default
//                                   newest first; priority options: the repeat job has a priority).
//   /jobs/warranty/:caseId/:jobId   GET /support-cases/:id + POST /support-cases/:id/technical-assessments
//                                   { repeat_job_id, outcome, findings, root_cause_category?, root_cause? }.
// The assessment drives the claim decision (dates alone never approve a claim). States: loading · error · empty · rows / form.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IconCheck, IconChevronRight, IconLifebuoy } from '@tabler/icons-react';
import { apiErrorMessages, apiStatus } from '../../../api/http';
import { formatDate, formatDateTime, formatDayTime } from '../../../lib/format';
import { ActionBar, Button, Card, cx, EmptyState, ErrorState, FormError, InlineAlert, KV, LoadingList, StatusBadge, TextArea } from '../../../ui/primitives';
import { MobilePage } from '../../../ui/mobile';
import { MissingFields, RequiredLabel, useRequired } from '../../../ui/forms/required';
import { OUTCOMES, supportApi, useEngineerAssessments, useSupportCase, useSupportMutation, type AssessmentRow } from '../../support/api';
import { useSortControl } from '../../../ui/desktop/listSort';

const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const BACK = '/jobs/warranty';

/** Entry card on My jobs: renders nothing unless an assessment is waiting. */
export function WarrantyEntryCard() {
  const q = useEngineerAssessments({ pending: 'true', page_size: 1 });
  const n = q.data?.total ?? 0;
  if (!q.data || n === 0) return null;
  return (
    <Link to={BACK} className="flex items-center gap-3 rounded-[10px] border border-brand-border bg-brand-subtle px-4 py-3 hover:border-line-strong">
      <IconLifebuoy size={24} className="shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-base font-medium leading-6">Warranty assessments · {n}</span>
        <span className="text-sm leading-5 text-fg-2">Returned units waiting for your finding</span>
      </div>
      <IconChevronRight size={24} className="shrink-0 text-fg-muted" />
    </Link>
  );
}

export function WarrantyWorklistPage() {
  const sortC = useSortControl('engineer.warranty', { priority: true });
  const q = useEngineerAssessments({ page_size: 100, sort: sortC.sort });
  return (
    <MobilePage title="Warranty">
      {q.isPending ? <LoadingList /> : q.isError ? (
        <ErrorState title="Couldn't load warranty work" message="Check your connection, then try again." onRetry={() => void q.refetch()} />
      ) : q.data.rows.length === 0 ? (
        <EmptyState icon={<IconLifebuoy size={28} />} title="Nothing waiting for you">
          A returned unit appears here when Purchase links it to a warranty case and you have accepted custody of its job.
        </EmptyState>
      ) : (
        <>
          <div className="flex w-full items-center justify-end">{sortC.control}</div>
          <ul className={cx('flex flex-col gap-3', q.isPlaceholderData && 'opacity-60')}>
            {q.data.rows.map((r) => <li key={`${r.case_id}-${r.repeat_job_id}`}><WorkCard r={r} /></li>)}
          </ul>
        </>
      )}
    </MobilePage>
  );
}

function WorkCard({ r }: { r: AssessmentRow }) {
  return (
    <Link to={`${BACK}/${r.case_id}/${r.repeat_job_id}`} className="flex min-h-[72px] items-center gap-3 rounded-[10px] border border-line bg-surface py-3.5 pl-4 pr-3 hover:border-line-strong">
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[13px] font-medium leading-[18px]">{r.job_number}{r.repeat_ref ? ` · ${r.repeat_ref}` : ''}</span>
          <StatusBadge domain="supportCase" value={r.case_status} />
        </div>
        <p className="text-base font-medium leading-6">{r.assembly_name}{r.serial_number ? ` · S/N ${r.serial_number}` : ''}</p>
        <p className="text-sm leading-5 text-fg-2">{r.case_number} · {r.customer_name}</p>
        <p className="text-sm leading-5 text-fg-2">{r.assessments ? `Assessed: ${nice(r.latest_outcome ?? '')}` : `Waiting since ${formatDayTime(r.linked_at)}`}</p>
      </div>
      <IconChevronRight size={24} className="shrink-0 text-fg-muted" />
    </Link>
  );
}

const HELP: Record<(typeof OUTCOMES)[number], string> = {
  REPEAT_FAULT: 'The same fault as the original repair',
  DIFFERENT_FAULT: 'A new fault, not related to the original repair',
  USER_DAMAGE: 'Damage from use, handling or the site',
  NFF: 'No fault found',
  NOT_REPAIRABLE: 'Cannot be repaired',
  EXTERNAL_EVALUATION: 'Needs an outside / OEM evaluation',
};

export function WarrantyAssessmentPage() {
  const { caseId = '', jobId = '' } = useParams();
  const nav = useNavigate();
  const q = useSupportCase(caseId);
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number] | null>(null);
  const [findings, setFindings] = useState('');
  const [category, setCategory] = useState('');
  const [cause, setCause] = useState('');
  const req = useRequired({
    outcome: { label: 'Outcome', value: outcome, message: 'Pick an outcome' },
    findings: { label: 'Findings', value: findings },
  });
  const m = useSupportMutation(() => supportApi.assess(caseId, {
    repeat_job_id: jobId, outcome: outcome!, findings: findings.trim(),
    ...(category.trim() ? { root_cause_category: category.trim() } : {}), ...(cause.trim() ? { root_cause: cause.trim() } : {}),
  }));

  if (q.isPending) return <MobilePage title="Warranty assessment" back={BACK}><LoadingList count={3} /></MobilePage>;
  if (q.isError) {
    const s = apiStatus(q.error);
    return (
      <MobilePage title="Warranty assessment" back={BACK}>
        <ErrorState title={s === 404 || s === 403 ? 'Not found' : "Couldn't load this case"} message={s === 404 ? 'It may belong to another company.' : undefined}
          onRetry={s === 404 ? undefined : () => void q.refetch()} />
      </MobilePage>
    );
  }
  const c = q.data;
  const rep = c.repeat_jobs.find((r) => r.repeat_job_id === jobId);
  const mine = c.technical_assessments.filter((t) => t.repeat_job_id === jobId);
  const open = c.case_status !== 'CLOSED' && c.case_status !== 'CANCELLED';
  const submit = () => {
    if (!req.ok) { req.showAll(); return; }
    m.mutate(undefined, { onSuccess: () => nav(BACK, { replace: true }) });
  };
  return (
    <MobilePage title={`${rep?.job_number ?? 'Job'} · Assess`} back={BACK}
      actions={rep && open ? (
        <ActionBar>
          <FormError messages={m.error ? apiErrorMessages(m.error) : null} />
          <MissingFields missing={req.missing} />
          <Button block busy={m.isPending} disabled={!req.ok} onClick={submit}>{mine.length ? 'Record another assessment' : 'Record assessment'}</Button>
        </ActionBar>
      ) : undefined}>
      <Card title="Complaint">
        <dl className="flex flex-col gap-2">
          <KV label="Case">{c.case_number}</KV>
          <KV label="Customer">{c.customer_name ?? '—'}</KV>
          <KV label="Type">{nice(c.complaint_type)}</KV>
          <KV label="Original job" mono>{c.original_job?.job_number ?? '—'}</KV>
          <KV label="Delivered">{c.original_pod_date ? formatDate(c.original_pod_date) : '—'}</KV>
        </dl>
        <p className="whitespace-pre-line text-sm leading-5">{c.fault_description}</p>
      </Card>
      {!rep ? (
        <InlineAlert tone="blocked" title="This job is not on the case">Go back to the list.</InlineAlert>
      ) : (
        <>
          {mine.map((t) => (
            <EmptyState key={t.id} icon={<IconCheck size={28} />} title={`Assessed: ${nice(t.outcome)}`}>
              {t.findings}{t.root_cause_category ? ` · ${t.root_cause_category}` : ''} · {formatDateTime(t.assessed_at)}
            </EmptyState>
          ))}
          {open && (
            <>
              <InlineAlert tone="neutral" title="Only you can assess this unit">You must be the engineer who accepted custody of {rep.job_number}. The claim decision is made from your finding.</InlineAlert>
              <fieldset className="flex flex-col gap-2" aria-required>
                <legend className="mb-1 text-base font-medium leading-6"><RequiredLabel required>Outcome</RequiredLabel></legend>
                {OUTCOMES.map((o) => {
                  const on = o === outcome;
                  return (
                    <button key={o} type="button" role="radio" aria-checked={on} onClick={() => setOutcome(o)}
                      className={cx('flex min-h-[56px] items-center gap-3 rounded-[10px] border px-4 py-2 text-left',
                        on ? 'border-brand-border bg-brand-subtle' : 'border-line bg-surface hover:border-line-strong')}>
                      <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2', on ? 'border-accent bg-accent text-fg-on-accent' : 'border-line-strong')}>
                        {on && <IconCheck size={14} stroke={3} />}
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="text-base font-medium leading-6">{nice(o)}</span>
                        <span className="text-sm leading-5 text-fg-2">{HELP[o]}</span>
                      </span>
                    </button>
                  );
                })}
                {req.error('outcome') && <p className="text-sm leading-5 text-st-blocked-fg">{req.error('outcome')}</p>}
              </fieldset>
              <TextArea label="Findings" rows={4} value={findings} onChange={(e) => setFindings(e.target.value)} required error={req.error('findings') ?? undefined}
                onBlur={() => req.touch('findings')} helper="What you found on the returned unit" />
              <TextArea label="Root cause category (optional)" rows={1} value={category} onChange={(e) => setCategory(e.target.value)} helper="e.g. Component ageing" />
              <TextArea label="Root cause (optional)" rows={2} value={cause} onChange={(e) => setCause(e.target.value)} />
            </>
          )}
        </>
      )}
    </MobilePage>
  );
}
