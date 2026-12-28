// Warranty / support case detail (BR-09; kit build). /s/warranty/:caseId, /p/warranty/:caseId, /f/warranty/:caseId.
// Data: GET /support-cases/:id (+ GET /support-config for the configured approvers). Every action is shown only to the role the
// server accepts; decision / goodwill / refund-replacement review only to the CONFIGURED approver role (unset = a lock strip,
// never a button). Server refusals are shown as plain text.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMe } from '../../auth/AuthProvider';
import { formatDate, formatDateTime, formatPaise } from '../../lib/format';
import { humanizeServerText } from '../../lib/serverText';
import { Button, ButtonLink, InlineAlert, errorBody, PageContent, PageHeader, PriorityChip, StatusPill, useToast } from '../../ui/desktop';
import { Card, H2, MiniHead, MiniRow, Muted, Td, Th, TId, TText } from '../supply/order/ui';
import { Blocked, Facts, ReasonDrawer } from '../returns/ui';
import { who } from '../returns/helpers';
import { DetailFrame } from '../billing/ui';
import { approverFor, caseBase, RESOLUTIONS, supportApi, useSupportCase, useSupportConfig, useSupportMutation, type CaseDetail, type DecisionKind } from './api';
import { nice } from '../billing/api';
import { CommunicationDrawer, EvidenceDrawer, FeedbackDrawer, LinkRepeatDrawer, MatchJobDrawer } from './SupportDrawers';
import { EvidenceLink, EvidenceThumb } from '../../ui/desktop/Evidence';
import { NextStepCard } from '../../ui/desktop/NextStepCard';

export function SupportDetailPage() {
  const { caseId = '' } = useParams();
  const me = useMe();
  const q = useSupportCase(caseId);
  return (
    <DetailFrame title="Warranty case" q={q} backTo={caseBase(me.role)} backLabel="Back to warranty cases">
      {() => <Detail c={q.data!} />}
    </DetailFrame>
  );
}

type Open = null | 'match' | 'repeat' | 'comm' | 'evidence' | 'feedback' | 'hold' | 'cancel' | 'close' | 'decide' | 'goodwill' | 'review' | 'decline';

function Detail({ c }: { c: CaseDetail }) {
  const me = useMe();
  const toast = useToast();
  const cfg = useSupportConfig().data;
  const [open, setOpen] = useState<Open>(null);
  const [declineId, setDeclineId] = useState<string | null>(null);
  const role = me.role;
  const names = c.employee_names ?? {};
  const terminal = c.case_status === 'CLOSED' || c.case_status === 'CANCELLED';
  const current = c.decisions.find((d) => d.is_current) ?? null;
  const purchase = role === 'PURCHASE';
  const sales = role === 'SALES';
  const finance = role === 'FINANCE';
  const noDecision = c.decisions.length === 0 && c.credit_note_requests.length === 0;
  const canHold = purchase && (c.case_status === 'REGISTERED' || c.case_status === 'UNDER_REVIEW') && noDecision;

  // configured approvers
  const claimRole = approverFor(cfg, 'CLAIM_DECISION');
  const goodwillRole = approverFor(cfg, 'GOODWILL_APPROVAL');
  const reviewKind: DecisionKind = current?.resolution === 'REPLACEMENT' && approverFor(cfg, 'REPLACEMENT_APPROVAL') ? 'REPLACEMENT_APPROVAL' : 'REFUND_REPLACEMENT_REVIEW';
  const reviewRole = approverFor(cfg, reviewKind);
  const goodwillDone = !!current && c.goodwill_approvals.some((g) => g.decision_id === current.id);
  const reviewsForCurrent = current ? c.refund_replacement_reviews.filter((r) => r.decision_id === current.id) : [];
  const needsReview = current?.resolution === 'REPLACEMENT' || current?.resolution === 'REFUND_REVIEW';
  const decidable = !terminal && c.case_status !== 'ON_HOLD' && (c.case_status === 'UNDER_REVIEW' || c.case_status === 'DECIDED');

  const run = useSupportMutation((f: () => Promise<unknown>) => f());
  const act = (f: () => Promise<unknown>, done: string) => run.mutateAsync(f).then(() => toast({ title: done }));

  const actions = (
    <div className="flex flex-wrap items-center gap-[8px]">
      {purchase && c.case_status === 'REGISTERED' && <Button kind="secondary" busy={run.isPending} onClick={() => void act(() => supportApi.startReview(c.id), 'Review started').catch(() => undefined)}>Start review</Button>}
      {purchase && c.case_status === 'ON_HOLD' && <Button kind="secondary" busy={run.isPending} onClick={() => void act(() => supportApi.resume(c.id), 'Case resumed').catch(() => undefined)}>Resume</Button>}
      {canHold && <Button kind="ghost" onClick={() => setOpen('hold')}>Put on hold</Button>}
      {purchase && (canHold || c.case_status === 'ON_HOLD') && noDecision && <Button kind="ghost" onClick={() => setOpen('cancel')}>Cancel case</Button>}
      {purchase && !terminal && c.case_status !== 'ON_HOLD' && <Button disabled={!!c.closure_blocker} onClick={() => setOpen('close')}>Close case</Button>}
    </div>
  );

  return (
    <>
      <PageHeader title={c.case_number} meta={`${c.customer_name ?? ''} · ${nice(c.complaint_type)} · registered ${formatDateTime(c.registered_at)}`} action={actions} />
      <PageContent>
        {/* Guided workflow (§4z): whose step it is on this case; own steps open their drawer / run here */}
        <NextStepCard kind="SUPPORT_CASE" id={c.id} actions={{
          ...(purchase ? {
            START_REVIEW: () => void act(() => supportApi.startReview(c.id), 'Review started').catch(() => undefined),
            RESUME_CASE: () => void act(() => supportApi.resume(c.id), 'Case resumed').catch(() => undefined),
            MATCH_ORIGINAL_JOB: () => setOpen('match'), LINK_REPEAT_JOB: () => setOpen('repeat'), CLOSE_CASE: () => setOpen('close'),
          } : {}),
          ...(sales ? { ACKNOWLEDGE_CASE: () => setOpen('comm'), SEND_RESOLUTION: () => setOpen('comm') } : {}),
          ...(claimRole === role && decidable ? { DECIDE_CLAIM: () => setOpen('decide') } : {}),
          ...(goodwillRole === role && !terminal ? { APPROVE_GOODWILL: () => setOpen('goodwill') } : {}),
          ...(reviewRole === role && !terminal ? { REVIEW_REFUND_REPLACEMENT: () => setOpen('review') } : {}),
        }} />
        {run.isError && !open && <InlineAlert tone="blocked" title="Not saved">{errorBody(run.error)}</InlineAlert>}
        {c.case_status === 'ON_HOLD' && <InlineAlert tone="blocked" title="On hold">{c.hold_reason} · {who(names, c.held_by_id, me.id)}</InlineAlert>}
        {c.case_status === 'CANCELLED' && <InlineAlert tone="blocked" title="Cancelled">{c.cancel_reason}</InlineAlert>}
        {c.case_status === 'CLOSED' && <InlineAlert tone="success" title="Closed">{c.closure_reason}</InlineAlert>}
        {!terminal && c.closure_blocker && <Blocked title="Before this case can close">{humanizeServerText(c.closure_blocker)}</Blocked>}

        <Card>
          <H2 right={<><StatusPill domain="supportCase" value={c.case_status} />{c.priority !== 'NORMAL' && <PriorityChip priority={c.priority} />}</>}>Complaint</H2>
          <Facts items={[
            { label: 'Customer', value: c.customer_name ?? '—' },
            { label: 'Contact', value: `${c.contact_name} · ${c.contact_detail}` },
            { label: 'Channel', value: nice(c.channel) },
            { label: 'Reference', value: c.customer_reference ?? '—' },
            { label: 'Registered by', value: who(names, c.registered_by_id, me.id) },
            { label: 'Reviewer', value: c.assigned_to_id ? who(names, c.assigned_to_id, me.id) : '—' },
          ]} />
          <p className="whitespace-pre-line text-[14px] leading-[20px] text-fg">{c.fault_description}</p>
        </Card>

        <Card>
          <H2 right={purchase && !c.original_job_id && !terminal ? <Button kind="secondary" onClick={() => setOpen('match')}>Find original job</Button> : <StatusPill domain="warranty" value={c.warranty_status} />}>Original repair</H2>
          {!c.original_job ? <Muted>Not matched yet. Purchase links the original repair job; the warranty is worked out from its delivery date.</Muted> : (
            <Facts items={[
              { label: 'Job', value: purchase ? <Link className="underline" to={`/p/jobs/${c.original_job.id}`}>{c.original_job.job_number}</Link> : c.original_job.job_number },
              { label: 'Equipment', value: [c.original_job.assembly_name, c.original_job.serial_number && `S/N ${c.original_job.serial_number}`].filter(Boolean).join(' · ') || '—' },
              { label: 'Challan', value: c.original_job.challan_number ?? '—' },
              { label: 'Delivered', value: c.original_pod_date ? formatDate(c.original_pod_date) : '—' },
              { label: 'Warranty ends', value: c.warranty_end_date ? formatDate(c.warranty_end_date) : '—' },
              { label: 'Invoice', value: c.original_invoice ? (finance ? <Link className="underline" to={`/f/repair-invoices/${c.original_invoice.id}`}>{c.original_invoice.invoice_number}</Link> : c.original_invoice.invoice_number) + ` · ${nice(c.original_invoice.invoice_status)} · ${formatPaise(c.original_invoice.total_paise)}` : '—' },
            ]} />
          )}
          <p className="text-[12px] leading-[16px] text-fg-2">The warranty status is a guide only: the claim decision is based on the engineer's assessment.</p>
        </Card>

        <Card>
          <H2 right={purchase && c.original_job_id && !terminal ? <Button kind="secondary" onClick={() => setOpen('repeat')}>Link returned unit</Button> : undefined}>Returned units</H2>
          {c.repeat_jobs.length === 0 ? <Muted>None. If the customer sends the unit back, Purchase registers it through normal inward (new JIN and job) and links it here.</Muted> : (
            <>
              <MiniHead size="draft"><Th w={150}>Job</Th><Th w={80}>Repeat</Th><Th w={140}>Job status</Th><Th grow>Assessment</Th></MiniHead>
              {c.repeat_jobs.map((r) => {
                const a = [...c.technical_assessments].reverse().find((t) => t.repeat_job_id === r.repeat_job_id);
                return (
                  <MiniRow key={r.id} size="draft">
                    <Td w={150}>{purchase ? <Link to={`/p/jobs/${r.repeat_job_id}`} className="hover:underline"><TId>{r.job_number}</TId></Link> : <TId>{r.job_number}</TId>}</Td>
                    <Td w={80}><TText>{r.repeat_ref}</TText></Td>
                    <Td w={140}><StatusPill domain="job" value={r.job_status} /></Td>
                    <Td grow><TText>{a ? `${nice(a.outcome)} · ${a.findings} · ${who(names, a.assessed_by_id, me.id)}` : 'Waiting for the engineer'}</TText></Td>
                  </MiniRow>
                );
              })}
            </>
          )}
        </Card>

        <Card>
          <H2 right={decidable && claimRole === role && (!current || canReplace(c, current.id)) ? <Button onClick={() => setOpen('decide')}>{current ? 'Replace decision' : 'Record decision'}</Button> : undefined}>Decision</H2>
          {!claimRole && !terminal && <Blocked title="Claim decision is not set up yet">A System Admin must choose who decides warranty claims (Settings).</Blocked>}
          {current ? (
            <Facts items={[
              { label: 'Resolution', value: nice(current.resolution) },
              { label: 'Reason', value: current.decision_reason },
              { label: 'Decided', value: `${formatDateTime(current.decided_at)} · ${who(names, current.decided_by_id, me.id)}` },
              { label: 'Warranty at decision', value: nice(current.warranty_status_at_decision) },
            ]} />
          ) : <Muted>{c.case_status === 'UNDER_REVIEW' ? 'No decision yet. Repair outcomes (warranty repair, goodwill, replacement, refund) need an engineer assessment first.' : 'Decided after Purchase starts the review.'}</Muted>}
          {current?.resolution === 'GOODWILL' && (
            goodwillDone ? <Muted>Goodwill {nice(c.goodwill_approvals.find((g) => g.decision_id === current.id)!.outcome)} · {c.goodwill_approvals.find((g) => g.decision_id === current.id)!.note}</Muted>
              : !goodwillRole ? <Blocked title="Goodwill approval is not set up yet">A System Admin must choose who approves goodwill.</Blocked>
                : goodwillRole === role && !terminal ? <Button kind="secondary" onClick={() => setOpen('goodwill')}>Approve or reject goodwill</Button>
                  : <Muted>Waiting for goodwill approval ({nice(goodwillRole)}).</Muted>
          )}
          {needsReview && (
            reviewsForCurrent.some((r) => r.outcome === 'APPROVED') ? <Muted>{current!.resolution === 'REPLACEMENT' ? 'Replacement' : 'Refund'} review approved.</Muted>
              : reviewsForCurrent.some((r) => r.outcome === 'REJECTED') ? <Muted>Review rejected: the decision can be replaced.</Muted>
                : !reviewRole ? <Blocked title="Refund / replacement review is not set up yet">A System Admin must choose who reviews refunds and replacements.</Blocked>
                  : reviewRole === role && !terminal ? <Button kind="secondary" onClick={() => setOpen('review')}>Review {current!.resolution === 'REPLACEMENT' ? 'replacement' : 'refund'}</Button>
                    : <Muted>Waiting for the {current!.resolution === 'REPLACEMENT' ? 'replacement' : 'refund'} review ({nice(reviewRole)}).</Muted>
          )}
        </Card>

        {c.credit_note_requests.length > 0 && (
          <Card anchor="FULFIL_CREDIT_NOTE">
            <H2>Credit-note requests</H2>
            <MiniHead size="draft"><Th w={140}>Status</Th><Th w={200}>Requested</Th><Th grow>Outcome</Th><Th w={220}>{' '}</Th></MiniHead>
            {c.credit_note_requests.map((r) => (
              <MiniRow key={r.id} size="draft">
                <Td w={140}><StatusPill domain="cnRequest" value={r.request_status} /></Td>
                <Td w={200}><TText>{formatDateTime(r.requested_at)}</TText></Td>
                <Td grow><TText>{r.request_status === 'DECLINED' ? r.decline_reason : r.br08_credit_note_id ? 'Credit note issued' : 'With Finance'}</TText></Td>
                <Td w={220} right>
                  {finance && r.request_status === 'REQUESTED' ? (
                    <div className="flex gap-[8px]">
                      <Button kind="secondary" onClick={() => { setDeclineId(r.id); setOpen('decline'); }}>Decline</Button>
                      <Button busy={run.isPending} onClick={() => void act(() => supportApi.fulfil(r.id), 'Credit note issued').catch(() => undefined)}>Issue credit note</Button>
                    </div>
                  ) : finance && r.br08_credit_note_id ? <ButtonLink kind="ghost" to={`/f/credit-notes/${r.br08_credit_note_id}`}>Open credit note</ButtonLink> : null}
                </Td>
              </MiniRow>
            ))}
            {finance && <p className="text-[12px] leading-[16px] text-fg-2">Issuing cancels the original invoice in full (warranty failure, within the warranty window) and reverses any payment to the customer's receipts.</p>}
          </Card>
        )}

        <div className="flex w-full items-start gap-[20px]">
          <Card className="min-w-px flex-1">
            <H2 right={sales && !terminal ? <Button kind="secondary" onClick={() => setOpen('comm')}>Record message</Button> : undefined}>Customer communication</H2>
            {c.communications.length === 0 ? <Muted>No messages recorded. Closing needs a resolution message after the decision.</Muted> : c.communications.map((m) => (
              <MiniRow key={m.id} size="side"><Td grow><TText>{formatDateTime(m.sent_at)} · {nice(m.comm_type)} · {nice(m.channel)} · {m.summary}</TText></Td></MiniRow>
            ))}
            {sales && (c.case_status === 'CLOSED' || c.case_status === 'DECIDED') && !c.feedback && <Button kind="ghost" onClick={() => setOpen('feedback')}>Record customer feedback</Button>}
            {c.feedback && <Muted>Feedback: {c.feedback.rating ? `${c.feedback.rating} / 5` : 'no rating'}{c.feedback.comment ? ` · ${c.feedback.comment}` : ''}</Muted>}
          </Card>
          <Card className="w-[460px] shrink-0">
            <H2 right={(sales || purchase) && !terminal ? <Button kind="secondary" onClick={() => setOpen('evidence')}>Add evidence</Button> : undefined}>Evidence</H2>
            {c.evidence.length === 0 ? <Muted>No files yet.</Muted> : c.evidence.map((e) => (
              <MiniRow key={e.id} size="side">
                <Td grow><span className="flex min-w-0 items-center gap-[8px]"><EvidenceThumb fileUri={e.file_uri} name={e.file_name} size={36} /><EvidenceLink fileUri={e.file_uri} className="truncate text-[14px] leading-[20px] text-fg">{nice(e.evidence_type)} · {e.file_name}</EvidenceLink></span></Td>
              </MiniRow>
            ))}
          </Card>
        </div>
      </PageContent>

      <MatchJobDrawer open={open === 'match'} onClose={() => setOpen(null)} c={c} />
      <LinkRepeatDrawer open={open === 'repeat'} onClose={() => setOpen(null)} c={c} />
      <CommunicationDrawer open={open === 'comm'} onClose={() => setOpen(null)} c={c} />
      <EvidenceDrawer open={open === 'evidence'} onClose={() => setOpen(null)} c={c} decisionId={current?.id ?? null} />
      <FeedbackDrawer open={open === 'feedback'} onClose={() => setOpen(null)} c={c} />
      <ReasonDrawer open={open === 'hold'} onClose={() => setOpen(null)} title="Put case on hold" subtitle={c.case_number} submitLabel="Put on hold"
        busy={run.isPending} error={run.error} run={(r) => act(() => supportApi.hold(c.id, r), 'Case on hold')} />
      <ReasonDrawer open={open === 'cancel'} onClose={() => setOpen(null)} title="Cancel case" subtitle={c.case_number} submitLabel="Cancel case" danger
        busy={run.isPending} error={run.error} run={(r) => act(() => supportApi.cancel(c.id, r), 'Case cancelled')}>
        <InlineAlert tone="blocked" title="Cancelling is final">Use it for a duplicate or a complaint withdrawn before any decision.</InlineAlert>
      </ReasonDrawer>
      <ReasonDrawer open={open === 'close'} onClose={() => setOpen(null)} title="Close case" subtitle={c.case_number} label="Closure reason" submitLabel="Close case"
        busy={run.isPending} error={run.error} run={(r) => act(() => supportApi.close(c.id, r), 'Case closed')}>
        <InlineAlert tone="neutral" title="Closing the case does not close any job">Jobs close through billing (paid invoice or a no-charge waiver).</InlineAlert>
      </ReasonDrawer>
      <ReasonDrawer open={open === 'decide'} onClose={() => setOpen(null)} title={current ? 'Replace decision' : 'Record decision'} subtitle={c.case_number}
        choices={RESOLUTIONS.map((r) => ({ value: r, label: nice(r) }))} choiceLabel="Resolution" submitLabel="Record decision"
        busy={run.isPending} error={run.error} run={(r, choice) => act(() => supportApi.decide(c.id, { resolution: choice!, decision_reason: r }), 'Decision recorded')}>
        <InlineAlert tone="neutral" title="What happens next">Goodwill needs a goodwill approval; replacement and refund need a review; an approved refund sends a credit-note request to Finance.</InlineAlert>
      </ReasonDrawer>
      <ReasonDrawer open={open === 'goodwill'} onClose={() => setOpen(null)} title="Goodwill approval" subtitle={c.case_number} label="Note"
        choices={[{ value: 'APPROVED' as const, label: 'Approve' }, { value: 'REJECTED' as const, label: 'Reject' }]} submitLabel="Save"
        busy={run.isPending} error={run.error} run={(r, choice) => act(() => supportApi.goodwill(c.id, { outcome: choice!, note: r }), 'Goodwill recorded')} />
      <ReasonDrawer open={open === 'review'} onClose={() => setOpen(null)} title={current?.resolution === 'REPLACEMENT' ? 'Replacement review' : 'Refund review'} subtitle={c.case_number} label="Note"
        choices={[{ value: 'APPROVED' as const, label: 'Approve' }, { value: 'REJECTED' as const, label: 'Reject' }]} submitLabel="Save"
        busy={run.isPending} error={run.error} run={(r, choice) => act(() => supportApi.rrReview(c.id, { outcome: choice!, note: r }), 'Review recorded')} />
      <ReasonDrawer open={open === 'decline'} onClose={() => { setOpen(null); setDeclineId(null); }} title="Decline credit-note request" subtitle={c.case_number} submitLabel="Decline" danger
        busy={run.isPending} error={run.error} run={(r) => act(() => supportApi.decline(declineId!, r), 'Request declined')} />
    </>
  );
}

/** A decision can be replaced only after its goodwill was REJECTED, its review REJECTED, or its credit-note request DECLINED. */
function canReplace(c: CaseDetail, decisionId: string) {
  return c.goodwill_approvals.some((g) => g.decision_id === decisionId && g.outcome === 'REJECTED')
    || c.refund_replacement_reviews.some((r) => r.decision_id === decisionId && r.outcome === 'REJECTED')
    || c.credit_note_requests.some((r) => r.decision_id === decisionId && r.request_status === 'DECLINED');
}
