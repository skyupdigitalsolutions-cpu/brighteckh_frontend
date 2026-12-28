// BR-12 · Return case detail (kit build, BR-11 order-page layout: header card + body cards r24).
// Mounted at /s/returns/:id (Sales), /p/returns/:id (Purchase), /f/returns/:id (Finance). Data: GET /return-cases/:id (+ the
// sales-return credit note for Finance refunds). Actions are HIDDEN for roles that can never do them; a step the server
// will refuse for config / maker-checker reasons is shown as a Blocked strip with the reason:
//   Authorisation — configured customer_return_authority_role (unset = BLOCKED); the registrant never decides (031).
//   Cross-company receipt — cross_company_custody_authority_role (unset = BLOCKED; this UI receives into own company only).
//   Advance replacement — br09 REPLACEMENT_APPROVAL (unset = BLOCKED); never the requester.
//   SLA — not activated (PENDING_CONFIG): no due dates are shown.
// Engineer inspection is ENGINEER only and has no screen in this build: lines show "awaiting engineer inspection".
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconCheck, IconFileOff, IconPlus, IconTruck } from '@tabler/icons-react';
import { apiStatus } from '../../api/http';
import type { Role } from '../../api/types';
import { useMe } from '../../auth/AuthProvider';
import { formatDate, formatDateTime, formatPaise, formatQty, paiseOr0 } from '../../lib/format';
import {
  Badge, Button, EmptyState, ErrorState, Ic, InlineAlert, PageContent, PageHeader, StateCard, StatusPill, errorBody,
} from '../../ui/desktop';
import { Bar, Card, H2, H3, KVBox, MiniHead, MiniRow, Muted, Td, Th, TId, TNum, TStrong, TText } from '../supply/order/ui';
import {
  num, returnsApi, useCreditNote, useReturnCase, useReturnMutation, type Disposition, type Receipt, type ReceiptLine,
  type ReplacementOutward, type ReturnCase, type ReturnLine,
} from './api';
import {
  AdvanceDrawer, CommunicationDrawer, CreateOutwardDrawer, DeliveryDrawer, DispatchOutwardDrawer, DispositionDrawer, EvidenceDrawer,
  LinkRepairDrawer, ReceiptDrawer, RefundDrawer, UploadButton,
} from './ReturnDrawers';
import { caseBase, who } from './helpers';
import { Blocked, Facts, ReasonDrawer, ReturnsTabs } from './ui';
import { humanizeServerText } from '../../lib/serverText';
import { EvidenceLink, EvidenceThumb } from '../../ui/desktop/Evidence';
import { NextStepCard } from '../../ui/desktop/NextStepCard';

type DrawerState =
  | { k: 'decide' } | { k: 'cancel' } | { k: 'close' } | { k: 'receipt' } | { k: 'comm' } | { k: 'evidence' }
  | { k: 'disposition'; line: ReceiptLine } | { k: 'remainder'; line: ReturnLine } | { k: 'advance'; line: ReturnLine }
  | { k: 'decideAdvance'; id: string } | { k: 'outward'; requestId: string; label: string } | { k: 'dispatch'; o: ReplacementOutward }
  | { k: 'deliver'; o: ReplacementOutward } | { k: 'repair'; linkId: string } | { k: 'issueCn'; requestId: string } | { k: 'refund'; cnId: string }
  | null;

const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

export function ReturnDetailPage({ role }: { role: Role }) {
  const { id = '' } = useParams();
  const q = useReturnCase(id);
  if (q.isPending) return <DetailSkeleton role={role} />;
  if (q.isError) {
    const notFound = apiStatus(q.error) === 404;
    return (
      <>
        <PageHeader title="Return case" />
        <PageContent>
          {role === 'PURCHASE' && <ReturnsTabs />}
          <StateCard>
            {notFound
              ? <EmptyState icon={IconFileOff} title="Return case not found" body={<>It may belong to another company. <Link className="underline" to={caseBase(role)}>Back to returns</Link></>} />
              : <ErrorState title="Couldn't load the return case" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />}
          </StateCard>
        </PageContent>
      </>
    );
  }
  return <CaseView c={q.data} role={role} />;
}

function DetailSkeleton({ role }: { role: Role }) {
  return (
    <>
      <PageHeader title="Return case" meta="Loading…" />
      <PageContent>
        {role === 'PURCHASE' && <ReturnsTabs />}
        <Card pad={18} className="w-full" ><Bar w={320} /><Bar w={560} /></Card>
        <Card pad={20} className="w-full min-h-[320px]"><Bar w={200} /><Bar w="100%" /><Bar w="100%" /><Bar w="80%" /></Card>
      </PageContent>
    </>
  );
}

function CaseView({ c, role }: { c: ReturnCase; role: Role }) {
  const me = useMe();
  const [d, setD] = useState<DrawerState>(null);
  const close = () => setD(null);
  const purchase = role === 'PURCHASE';
  const sales = role === 'SALES';
  const finance = role === 'FINANCE';
  const undecided = c.status === 'REGISTERED' || c.status === 'ON_HOLD';
  const authorised = c.status === 'AUTHORISED';
  const open = authorised || c.status === 'REJECTED';

  const decide = useReturnMutation((v: { reason: string; decision: 'APPROVED' | 'REJECTED' | 'HOLD' }) => returnsApi.decide(c.id, v));
  const cancel = useReturnMutation((reason: string) => returnsApi.cancel(c.id, reason));
  const closeCase = useReturnMutation((reason: string) => returnsApi.close(c.id, reason));
  const remainder = useReturnMutation((v: { id: string; reason: string }) => returnsApi.closeRemainder(v.id, v.reason));
  const decideAdv = useReturnMutation((v: { id: string; reason: string; decision: 'APPROVED' | 'REJECTED' }) => returnsApi.decideAdvance(v.id, v));
  const issueCn = useReturnMutation((v: { id: string; reason: string }) => returnsApi.issueCreditNote(v.id, v.reason || undefined));
  const verify = useReturnMutation((receiptId: string) => returnsApi.verifyReceipt(receiptId));
  const addPhoto = useReturnMutation((v: { lineId: string; uri: string; name: string }) =>
    returnsApi.evidence(c.id, { evidence_kind: 'RECEIPT_PHOTO', receipt_line_id: v.lineId, file_uri: v.uri, file_name: v.name }));

  const rmaRole = c.config.rma_authority_role;
  const iRegistered = c.registered_by_id === me.id;
  const decidePanel = (() => {
    if (!undecided) return null;
    if (!rmaRole) return <Blocked title="RMA authorisation is BLOCKED">No customer_return_authority_role is configured for this company (CLIENT-UNCONFIRMED). A System admin sets it in Settings → Authorisers.</Blocked>;
    if (role !== rmaRole) return <Muted small>Awaiting the {nice(rmaRole)} authoriser.</Muted>;
    if (iRegistered) return <Blocked title="You registered this return">Maker-checker: another {nice(rmaRole)} employee must authorise, reject or hold it.</Blocked>;
    return <Button onClick={() => setD({ k: 'decide' })}>Authorise / reject / hold</Button>;
  })();

  const recvLines = c.receipts.flatMap((r) => r.lines);
  const title = c.rma_number ?? 'Return request';
  const meta = `${c.customer_name}  |  ${c.sales_order_number}  |  registered ${formatDateTime(c.registered_at)}`;

  return (
    <>
      <PageHeader title={title} meta={meta} action={<StatusPill domain="returnCase" value={c.status} />} />
      <PageContent>
        {purchase && <ReturnsTabs />}
        {/* Guided workflow (§4z): whose step it is; own steps open their drawer here, others scroll to the card */}
        <NextStepCard kind="RETURN_CASE" id={c.id} actions={{
          ...(rmaRole === role ? { DECIDE_RETURN: () => setD({ k: 'decide' }) } : {}),
          ...(purchase ? { RECEIVE_RETURN: () => setD({ k: 'receipt' }), CLOSE_RETURN: () => setD({ k: 'close' }) } : {}),
          ...(sales ? { SEND_RETURN_OUTCOME: () => setD({ k: 'comm' }) } : {}),
        }} />

        {/* ---- summary */}
        <Card pad={24} className="w-full">
          <Facts items={[
            { label: 'Customer', value: c.customer_name },
            { label: 'Original sales order', value: <span className="font-mono text-[13px]">{c.sales_order_number}</span> },
            { label: 'Type', value: nice(c.case_type) },
            { label: 'Received via', value: nice(c.source_channel) },
            { label: 'Registered by', value: who(c.employee_names, c.registered_by_id, me.id) },
            { label: 'Return window', value: c.return_window_days != null ? `${c.return_window_days} days · ${c.policy_outcome ?? '—'}` : 'Checked at authorisation' },
            { label: 'Last delivery', value: formatDate(c.last_delivered_at) },
            { label: 'Freight payer', value: c.freight_payer ? nice(c.freight_payer) : '—' },
          ]} />
          <Muted>{c.complaint_summary}</Muted>
          {c.closure_blocker && (c.status === 'AUTHORISED' || c.status === 'REJECTED') && (
            <InlineAlert tone="progress" title="Not ready to close">{humanizeServerText(c.closure_blocker)}</InlineAlert>
          )}
          <InlineAlert tone="neutral" title="RMA SLA not activated">{humanizeServerText(c.sla.reason)}</InlineAlert>
        </Card>

        {/* ---- lines */}
        <Card pad={20} className="w-full">
          <H2>Lines</H2>
          <MiniHead size="draft">
            <Th w={40}>#</Th><Th grow>Item</Th><Th w={100} right>Delivered</Th><Th w={100} right>Requested</Th><Th w={100} right>Authorised</Th>
            <Th w={100} right>Received</Th><Th w={90} right>Open</Th><Th w={110} right>Unit price</Th><Th w={110}>Status</Th><Th w={180}> </Th>
          </MiniHead>
          {c.lines.map((l) => (
            <MiniRow key={l.id} size="draft">
              <Td w={40}><TNum>{l.line_no}</TNum></Td>
              <Td grow>
                <div className="flex min-w-0 flex-col">
                  <TStrong>{l.item_code} · {l.description}</TStrong>
                  <span className="truncate text-[12px] leading-[16px] text-fg-2">{l.reason}{l.customer_serial_snapshot ? ` · S/N ${l.customer_serial_snapshot}` : ''}{num(l.closed_short_qty) > 0 ? ` · ${formatQty(l.closed_short_qty)} closed short: ${l.closed_short_reason}` : ''}</span>
                </div>
              </Td>
              <Td w={100} right><TNum>{formatQty(l.delivered_qty)}</TNum></Td>
              <Td w={100} right><TNum>{formatQty(l.requested_qty)}</TNum></Td>
              <Td w={100} right><TNum>{formatQty(l.authorised_qty)}</TNum></Td>
              <Td w={100} right><TNum>{formatQty(l.received_qty)}</TNum></Td>
              <Td w={90} right><TNum strong>{formatQty(l.open_qty)}</TNum></Td>
              <Td w={110} right><TNum>{formatPaise(l.unit_price_paise)}</TNum></Td>
              <Td w={110}><StatusPill domain="returnLine" value={l.status} /></Td>
              <Td w={180} right>
                <div className="flex items-center gap-[6px]">
                  {purchase && l.status === 'AUTHORISED' && num(l.open_qty) > 0 && authorised && (
                    <Button kind="ghost" onClick={() => setD({ k: 'remainder', line: l })}>Close short</Button>
                  )}
                  {(sales || purchase) && l.status === 'AUTHORISED' && authorised && (
                    <Button kind="ghost" onClick={() => setD({ k: 'advance', line: l })}>Advance</Button>
                  )}
                </div>
              </Td>
            </MiniRow>
          ))}
        </Card>

        <div className="flex w-full items-start gap-[16px]">
          <div className="flex min-w-px flex-1 flex-col gap-[16px]">
            {/* ---- receipts + inspection + dispositions */}
            {(authorised || c.receipts.length > 0) && (
              <Card pad={20} className="w-full" anchor="VERIFY_RETURN_RECEIPT ADD_RECEIPT_PHOTO DECIDE_DISPOSITION ISSUE_RETURN_CREDIT_NOTE POST_RETURN_REFUND CREATE_REPLACEMENT_OUTWARD DISPATCH_REPLACEMENT RECORD_REPLACEMENT_DELIVERY LINK_REPAIR_JOB DECIDE_CUSTODY_EXCEPTION">
                <H3 right={purchase && authorised && c.lines.some((l) => l.status === 'AUTHORISED' && num(l.open_qty) > 0)
                  ? <Button kind="secondary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setD({ k: 'receipt' })}>Record receipt</Button> : undefined}>
                  Receipts · inspection · disposition
                </H3>
                {!c.config.custody_authority_role && (
                  <Blocked title="Cross-company receipt is BLOCKED">No cross_company_custody_authority_role is configured (CLIENT-UNCONFIRMED). Goods can only be received into this company.</Blocked>
                )}
                {c.receipts.length === 0 ? <Muted>No goods received yet.</Muted> : c.receipts.map((r) => (
                  <ReceiptBlock key={r.id} r={r} c={c} role={role}
                    onVerify={() => verify.mutate(r.id)} verifying={verify.isPending && verify.variables === r.id} verifyError={verify.variables === r.id ? verify.error : null}
                    onPhoto={(lineId, uri, name) => addPhoto.mutateAsync({ lineId, uri, name })}
                    onDispose={(line) => setD({ k: 'disposition', line })}
                    open={setD}
                  />
                ))}
              </Card>
            )}

            {/* ---- advance replacements */}
            {c.advance_replacements.length > 0 && (
              <Card pad={20} className="w-full" anchor="DECIDE_ADVANCE_REPLACEMENT">
                <H3>Advance replacements</H3>
                {!c.config.advance_replacement_role && <Blocked title="Advance replacement approval is BLOCKED">No REPLACEMENT_APPROVAL role is configured (CLIENT-UNCONFIRMED).</Blocked>}
                {c.advance_replacements.map((a) => {
                  const canDecide = a.status === 'PENDING' && c.config.advance_replacement_role === role;
                  return (
                    <div key={a.id} className="flex w-full flex-col gap-[8px] rounded-[16px] bg-subtle px-[16px] py-[12px]">
                      <div className="flex w-full items-center gap-[10px]">
                        <TStrong>{formatQty(a.qty)} · requested {formatDateTime(a.requested_at)} by {who(c.employee_names, a.requested_by_id, me.id)}</TStrong>
                        <span className="flex-1" />
                        <StatusPill domain="approval" value={a.status} />
                      </div>
                      <Muted small>{a.explanation} · risk ref {a.commercial_risk_reference}</Muted>
                      {canDecide && (a.requested_by_id === me.id
                        ? <Blocked title="You requested this advance replacement">Another approver must decide it.</Blocked>
                        : <Button kind="secondary" onClick={() => setD({ k: 'decideAdvance', id: a.id })}>Decide</Button>)}
                      {a.replacement_request && <OutwardBlock outward={a.replacement_outward} requestId={a.replacement_request.id} label="advance replacement" purchase={purchase} open={setD} />}
                    </div>
                  );
                })}
              </Card>
            )}
          </div>

          {/* ---- side */}
          <div className="flex w-[420px] shrink-0 flex-col gap-[16px]">
            <Card pad={18} className="w-full">
              <H3>Authorisation</H3>
              {c.authorisation_events.length === 0 ? <Muted small>No decision yet.</Muted> : c.authorisation_events.map((e) => (
                <KVBox key={e.id} rows={[
                  { label: <>{nice(e.decision)} by {who(c.employee_names, e.decided_by_id, me.id)} ({nice(e.role_code)})</>, value: formatDateTime(e.decided_at) },
                  { label: e.reason, value: '' },
                ]} />
              ))}
              {decidePanel}
              {undecided && (sales || purchase) && <Button kind="ghost" onClick={() => setD({ k: 'cancel' })}>Cancel request</Button>}
            </Card>

            <Card pad={18} className="w-full">
              <H3 right={sales && c.status !== 'CLOSED' && c.status !== 'CANCELLED' ? <Button kind="secondary" onClick={() => setD({ k: 'comm' })}>Record</Button> : undefined}>Customer communications</H3>
              {c.communications.length === 0 ? <Muted small>None recorded.</Muted> : c.communications.map((m) => (
                <div key={m.id} className="flex w-full flex-col gap-[2px] border-b border-line pb-[8px]">
                  <div className="flex w-full items-center gap-[8px]"><Badge tone="neutral" label={nice(m.kind).toUpperCase()} /><TText>{nice(m.channel)} · {m.recipient} · by {who(c.employee_names, m.sent_by_id, me.id)}</TText></div>
                  <Muted small>{m.summary} · {formatDateTime(m.sent_at)}</Muted>
                </div>
              ))}
            </Card>

            <Card pad={18} className="w-full">
              <H3 right={(sales || purchase) && c.status !== 'CLOSED' && c.status !== 'CANCELLED' ? <Button kind="secondary" onClick={() => setD({ k: 'evidence' })}>Add</Button> : undefined}>Case evidence</H3>
              {c.evidence.length === 0 ? <Muted small>None.</Muted> : c.evidence.map((e) => (
                <div key={e.id} className="flex w-full items-center gap-[8px]">
                  <Badge tone="neutral" label={nice(e.evidence_kind).toUpperCase()} />
                  <EvidenceThumb fileUri={e.file_uri} name={e.file_name ?? 'file'} size={40} />
                  <EvidenceLink fileUri={e.file_uri} className="min-w-px flex-1 truncate text-[14px] leading-[20px] text-fg">{e.file_name ?? 'file'}</EvidenceLink>
                </div>
              ))}
            </Card>

            {purchase && open && (
              <Card pad={18} className="w-full">
                <H3>Closure</H3>
                {c.closure_blocker
                  ? <Blocked title="Can't close yet">{humanizeServerText(c.closure_blocker)}</Blocked>
                  : <Button icon={<Ic icon={IconCheck} size={18} />} onClick={() => setD({ k: 'close' })}>Close return case</Button>}
                <Muted small>Closing never changes the sales order or BR-08 documents.</Muted>
              </Card>
            )}
            {c.status === 'CLOSED' && (
              <Card pad={18} className="w-full"><H3>Closed</H3><Muted small>{formatDateTime(c.closed_at)} by {who(c.employee_names, c.closed_by_id, me.id)} · {c.closure_reason}</Muted></Card>
            )}
            {finance && !recvLines.some((l) => l.dispositions.some((x) => x.credit_request)) && (
              <Card pad={18} className="w-full"><H3>Finance</H3><Muted small>Nothing for Finance yet: a CREDIT or REFUND disposition raises a credit-note request here.</Muted></Card>
            )}
          </div>
        </div>
      </PageContent>

      {/* ---- drawers */}
      <ReasonDrawer
        open={d?.k === 'decide'} onClose={close} title="Decide return request" subtitle={`${c.customer_name} · ${c.sales_order_number}`}
        choices={[{ value: 'APPROVED', label: 'Authorise' }, { value: 'REJECTED', label: 'Reject' }, ...(c.status === 'REGISTERED' ? [{ value: 'HOLD' as const, label: 'Hold' }] : [])]}
        submitLabel={(ch) => (ch === 'APPROVED' ? 'Authorise · assign RMA' : ch === 'REJECTED' ? 'Reject' : ch === 'HOLD' ? 'Put on hold' : 'Decide')}
        run={(reason, decision) => decide.mutateAsync({ reason, decision: decision! })} busy={decide.isPending} error={decide.error}
      >
        <InlineAlert tone="neutral" title="Authorising checks the return window and the cumulative quantity">
          The server re-checks every line against what was delivered less returns already authorised, under a lock.
        </InlineAlert>
      </ReasonDrawer>
      <ReasonDrawer open={d?.k === 'cancel'} onClose={close} title="Cancel return request" submitLabel="Cancel request" danger
        run={(r) => cancel.mutateAsync(r)} busy={cancel.isPending} error={cancel.error} />
      <ReasonDrawer open={d?.k === 'close'} onClose={close} title="Close return case" subtitle={title} submitLabel="Close case"
        run={(r) => closeCase.mutateAsync(r)} busy={closeCase.isPending} error={closeCase.error} />
      <ReasonDrawer open={d?.k === 'remainder'} onClose={close} title="Close unreceived remainder"
        subtitle={d?.k === 'remainder' ? `${d.line.item_code} · ${formatQty(d.line.open_qty, d.line.uom)} not coming back` : ''} submitLabel="Close remainder"
        run={(r) => remainder.mutateAsync({ id: (d as { line: ReturnLine }).line.id, reason: r })} busy={remainder.isPending} error={remainder.error} />
      <ReasonDrawer open={d?.k === 'decideAdvance'} onClose={close} title="Decide advance replacement"
        choices={[{ value: 'APPROVED', label: 'Approve' }, { value: 'REJECTED', label: 'Reject' }]} submitLabel="Record decision"
        run={(r, ch) => decideAdv.mutateAsync({ id: (d as { id: string }).id, reason: r, decision: ch! })} busy={decideAdv.isPending} error={decideAdv.error} />
      <ReasonDrawer open={d?.k === 'issueCn'} onClose={close} title="Issue sales-return credit note" optional label="Note (optional)"
        subtitle="BR-08 SALES_RETURN credit note: returned qty × the invoiced unit price, tax at the invoiced rates" submitLabel="Issue credit note"
        run={(r) => issueCn.mutateAsync({ id: (d as { requestId: string }).requestId, reason: r })} busy={issueCn.isPending} error={issueCn.error} />
      <ReceiptDrawer open={d?.k === 'receipt'} onClose={close} c={c} />
      <DispositionDrawer open={d?.k === 'disposition'} onClose={close} c={c} line={d?.k === 'disposition' ? d.line : null} />
      <AdvanceDrawer open={d?.k === 'advance'} onClose={close} line={d?.k === 'advance' ? d.line : null} />
      <CommunicationDrawer open={d?.k === 'comm'} onClose={close} c={c} />
      <EvidenceDrawer open={d?.k === 'evidence'} onClose={close} c={c} />
      <CreateOutwardDrawer open={d?.k === 'outward'} onClose={close} requestId={d?.k === 'outward' ? d.requestId : null} subtitle={d?.k === 'outward' ? d.label : ''} />
      <DispatchOutwardDrawer open={d?.k === 'dispatch'} onClose={close} outward={d?.k === 'dispatch' ? d.o : null} />
      <DeliveryDrawer open={d?.k === 'deliver'} onClose={close} outward={d?.k === 'deliver' ? d.o : null} />
      <LinkRepairDrawer open={d?.k === 'repair'} onClose={close} linkId={d?.k === 'repair' ? d.linkId : null} customer={c.customer_name} />
      {finance && <RefundFor cnId={d?.k === 'refund' ? d.cnId : null} onClose={close} />}
    </>
  );
}

function RefundFor({ cnId, onClose }: { cnId: string | null; onClose: () => void }) {
  const cn = useCreditNote(cnId);
  return <RefundDrawer open={!!cnId} onClose={onClose} cn={cn.data ?? null} loading={cn.isPending && !cn.isError} />;
}

// ------------------------------------------------------------------ receipt block
function ReceiptBlock({ r, c, role, onVerify, verifying, verifyError, onPhoto, onDispose, open }: {
  r: Receipt; c: ReturnCase; role: Role; onVerify: () => void; verifying: boolean; verifyError: unknown;
  onPhoto: (lineId: string, uri: string, name: string) => Promise<unknown>; onDispose: (l: ReceiptLine) => void; open: (d: DrawerState) => void;
}) {
  const purchase = role === 'PURCHASE';
  const missing = r.lines.filter((l) => !l.evidence.some((e) => e.evidence_kind === 'RECEIPT_PHOTO')).length;
  return (
    <div className="flex w-full flex-col gap-[10px] rounded-[16px] border border-line px-[16px] py-[12px]">
      <div className="flex w-full items-center gap-[10px]">
        <TId>{r.receipt_number}</TId>
        <TText>received {formatDateTime(r.received_at)} by {who(c.employee_names, r.received_by_id)}{r.verified_by_id ? ` · verified by ${who(c.employee_names, r.verified_by_id)}` : ''}</TText>
        <span className="flex-1" />
        <StatusPill domain="returnReceipt" value={r.status} />
      </div>
      {r.lines.map((l) => {
        const rl = c.lines.find((x) => x.id === l.return_line_id);
        const photos = l.evidence.filter((e) => e.evidence_kind === 'RECEIPT_PHOTO');
        const disposed = l.dispositions.reduce((a, x) => a + num(x.qty), 0);
        const left = num(l.received_qty) - disposed;
        return (
          <div key={l.id} className="flex w-full flex-col gap-[8px] rounded-[16px] bg-subtle px-[14px] py-[10px]">
            <div className="flex w-full items-center gap-[10px]">
              <TStrong>{rl ? `${rl.line_no}. ${rl.item_code}` : 'Line'} · {formatQty(l.received_qty, rl?.uom)}</TStrong>
              <TText>{nice(l.receipt_condition)}{l.serial_observed ? ` · S/N ${l.serial_observed}` : ''}{l.discrepancy_note ? ` · ${l.discrepancy_note}` : ''}</TText>
              <span className="flex-1" />
              <StatusPill domain="returnReceiptLine" value={l.status} />
            </div>
            <div className="flex w-full flex-wrap items-center gap-[8px]">
              <TText>{photos.length} photo{photos.length === 1 ? '' : 's'}</TText>
              {photos.map((p) => <EvidenceThumb key={p.id} fileUri={p.file_uri} name={p.file_name ?? 'photo'} size={48} />)}
              {purchase && c.status === 'AUTHORISED' && <UploadButton kind="ghost" label="Add photo" onUploaded={(uri, name) => onPhoto(l.id, uri, name)} />}
            </div>
            {l.status === 'QUARANTINED' && (l.inspection
              ? <Muted small>Inspection: <b>{nice(l.inspection.outcome)}</b> · {l.inspection.observed_fault} · {who(c.employee_names, l.inspection.inspector_id)} · {formatDateTime(l.inspection.inspected_at)}</Muted>
              : <Muted small>In quarantine · awaiting engineer inspection (Engineer role).</Muted>)}
            {l.dispositions.map((x) => <DispositionRow key={x.id} x={x} c={c} role={role} open={open} />)}
            {purchase && c.status === 'AUTHORISED' && l.status === 'QUARANTINED' && l.inspection && left > 0 && (
              <Button kind="secondary" className="self-start" onClick={() => onDispose(l)}>Decide disposition · {formatQty(left)} left</Button>
            )}
          </div>
        );
      })}
      {r.status === 'RECEIVED' && purchase && (
        missing > 0
          ? <Blocked title={`Add a condition photo to ${missing} line${missing === 1 ? '' : 's'} before verifying`}>One photo per physical return line (12B-03).</Blocked>
          : <Button onClick={onVerify} busy={verifying} className="self-start">Verify · post to quarantine</Button>
      )}
      {verifyError ? <InlineAlert tone="blocked" title="The server rejected this">{errorBody(verifyError)}</InlineAlert> : null}
    </div>
  );
}

function DispositionRow({ x, c, role, open }: { x: Disposition; c: ReturnCase; role: Role; open: (d: DrawerState) => void }) {
  const purchase = role === 'PURCHASE';
  const finance = role === 'FINANCE';
  let handoff: ReactNode = null;
  if (x.disposition === 'REPLACE' && x.replacement_request) {
    handoff = <OutwardBlock outward={x.replacement_outward} requestId={x.replacement_request.id} label={`${formatQty(x.qty)} replacement`} purchase={purchase} open={open} />;
  } else if ((x.disposition === 'CREDIT' || x.disposition === 'REFUND') && x.credit_request) {
    const cr = x.credit_request;
    handoff = cr.br08_credit_note_id ? (
      <div className="flex w-full flex-wrap items-center gap-[8px]">
        <TText>Credit note</TText><TId>{cr.credit_note_number}</TId><TNum>{formatPaise(cr.credit_note_total_paise)}</TNum>
        <TText>· refunded {formatPaise(cr.refunded_paise)}</TText>
        {finance && x.disposition === 'REFUND' && paiseOr0(cr.refunded_paise) < paiseOr0(cr.credit_note_total_paise) && (
          <Button kind="secondary" onClick={() => open({ k: 'refund', cnId: cr.br08_credit_note_id! })}>Post refund</Button>
        )}
      </div>
    ) : (
      <div className="flex w-full flex-wrap items-center gap-[8px]">
        <TText>Credit-note request on invoice</TText><TId>{cr.invoice_number}</TId><TText>· {formatQty(cr.qty)} · awaiting Finance</TText>
        {finance && <Button kind="secondary" onClick={() => open({ k: 'issueCn', requestId: cr.id })}>Issue credit note</Button>}
      </div>
    );
  } else if (x.disposition === 'REPAIR_INWARD' && x.repair_link) {
    handoff = x.repair_link.service_job_id
      ? <TText>Linked to repair job · {formatDateTime(x.repair_link.linked_at)}</TText>
      : purchase && c.status === 'AUTHORISED'
        ? <Button kind="secondary" className="self-start" onClick={() => open({ k: 'repair', linkId: x.repair_link!.id })}>Link the new BR-02 job</Button>
        : <TText>Awaiting the new BR-02 job link (Purchase)</TText>;
  } else if (x.disposition === 'REJECT') {
    handoff = <TText>Returned to customer · ref {x.return_to_customer_ref}</TText>;
  }
  return (
    <div className="flex w-full flex-col gap-[6px] border-t border-line pt-[8px]">
      <div className="flex w-full items-center gap-[8px]">
        <Badge tone="neutral" label={x.disposition.replace(/_/g, ' ')} />
        <TNum>{formatQty(x.qty)}</TNum>
        <TText>{x.reason} · {who(c.employee_names, x.decided_by_id)}</TText>
        <span className="flex-1" />
        <Badge tone={x.done ? 'success' : 'progress'} label={x.done ? 'HANDOFF VERIFIED' : 'HANDOFF PENDING'} />
      </div>
      {handoff}
    </div>
  );
}

function OutwardBlock({ outward, requestId, label, purchase, open }: {
  outward: ReplacementOutward | null | undefined; requestId: string; label: string; purchase: boolean; open: (d: DrawerState) => void;
}) {
  if (!outward) {
    return purchase
      ? <Button kind="secondary" className="self-start" icon={<Ic icon={IconTruck} size={18} />} onClick={() => open({ k: 'outward', requestId, label })}>Create replacement outward</Button>
      : <TText>Replacement outward not created yet (Purchase)</TText>;
  }
  return (
    <div className="flex w-full flex-wrap items-center gap-[8px]">
      <TText>Replacement</TText><TId>{outward.outward_number ?? 'Draft'}</TId><StatusPill domain="replacementOutward" value={outward.status} />
      <TText>{formatQty(outward.qty, outward.uom)} → {outward.recipient_name}{outward.tracking_reference ? ` · ${outward.tracking_reference}` : ''}</TText>
      {purchase && outward.status === 'DRAFT' && <Button kind="secondary" onClick={() => open({ k: 'dispatch', o: outward })}>Dispatch</Button>}
      {purchase && outward.status === 'DISPATCHED' && <Button kind="secondary" onClick={() => open({ k: 'deliver', o: outward })}>Record delivery</Button>}
    </div>
  );
}
