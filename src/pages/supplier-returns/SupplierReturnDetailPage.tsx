// BR-13 · Supplier return case detail (kit build, BR-11 order-page layout). /p/returns/supplier/:id (Purchase, every step)
// and /f/supplier-ap/returns/:id (Finance: read, register the original supplier invoice, post AP). Data: GET /supplier-returns/:id
// (+ /supplier-invoices?po_id). Hidden-not-disabled per role; config / maker-checker refusals shown as Blocked strips:
//   Authorisation  supplier_return_authority_role (unset = BLOCKED); never the registrant.
//   Formal claim   canonical Supplier Master gate (formal_claim_blocker from the server, verbatim).
//   Settlement     supplier_writeoff_authority_role (unset = BLOCKED); never the recorder.
//   AP             supplier_refund_authority_role = AP officer (unset = BLOCKED).
//   SLA            OFF (PENDING_CONFIG). Replacement GRN = Stores; engineer opinion = Engineer (no screens here: status only).
// Supplier cost (PO unit price) is shown to PURCHASE only.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconCheck, IconFileOff, IconPlus } from '@tabler/icons-react';
import { apiStatus } from '../../api/http';
import type { Role } from '../../api/types';
import { useMe } from '../../auth/AuthProvider';
import { formatDate, formatDateTime, formatINR, formatPaise, formatQty, paiseOr0 } from '../../lib/format';
import {
  Badge, Button, EmptyState, ErrorState, Ic, InlineAlert, PageContent, PageHeader, StateCard, StatusPill, errorBody,
} from '../../ui/desktop';
import { Bar, Card, H2, H3, MiniHead, MiniRow, Muted, Td, Th, TId, TNum, TStrong, TText } from '../supply/order/ui';
import { UploadButton } from '../returns/ReturnDrawers';
import { srBase, who } from '../returns/helpers';
import { Blocked, Facts, FinanceApTabs, ReasonDrawer, ReturnsTabs } from '../returns/ui';
import {
  num, srApi, unshipped, useSrMutation, useSupplierCase, useSupplierInvoices, type SLine, type SOutward, type SOutwardLine,
  type SRemedy, type SupplierCase,
} from './api';
import {
  AckDrawer, ApPostDrawer, ApRequestDrawer, CloseDrawer, CommunicationDrawer, CreateOutwardDrawer, FormalClaimDrawer, HandoverDrawer,
  PackDrawer, RemedyDrawer, SupplierInvoiceDrawer, type ApTarget,
} from './SupplierDrawers';
import { humanizeServerText } from '../../lib/serverText';
import { EvidenceThumb } from '../../ui/desktop/Evidence';
import { NextStepCard } from '../../ui/desktop/NextStepCard';

type D =
  | { k: 'decide' } | { k: 'cancel' } | { k: 'claim' } | { k: 'outward' } | { k: 'pack'; line: SOutwardLine; code: string }
  | { k: 'handover'; o: SOutward } | { k: 'cancelOutward'; o: SOutward } | { k: 'ack'; line: SOutwardLine; label: string } | { k: 'dispute' }
  | { k: 'resolve'; id: string } | { k: 'remedy'; line: SLine; cap: number } | { k: 'apRequest'; remedy: SRemedy } | { k: 'apPost'; req: ApTarget }
  | { k: 'invoice' } | { k: 'comm' } | { k: 'close' } | null;

const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
const Tabs = ({ role }: { role: Role }) => (role === 'FINANCE' ? <FinanceApTabs /> : <ReturnsTabs />);

export function SupplierReturnDetailPage({ role }: { role: Role }) {
  const { id = '' } = useParams();
  const q = useSupplierCase(id);
  if (q.isPending) {
    return (
      <>
        <PageHeader title="Supplier return" meta="Loading…" />
        <PageContent>
          <Tabs role={role} />
          <Card pad={18} className="w-full"><Bar w={320} /><Bar w={560} /></Card>
          <Card pad={20} className="min-h-[320px] w-full"><Bar w={200} /><Bar w="100%" /><Bar w="100%" /><Bar w="80%" /></Card>
        </PageContent>
      </>
    );
  }
  if (q.isError) {
    return (
      <>
        <PageHeader title="Supplier return" />
        <PageContent>
          <Tabs role={role} />
          <StateCard>
            {apiStatus(q.error) === 404
              ? <EmptyState icon={IconFileOff} title="Supplier return not found" body={<>It may belong to another company. <Link className="underline" to={srBase(role)}>Back to the list</Link></>} />
              : <ErrorState title="Couldn't load the supplier return" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />}
          </StateCard>
        </PageContent>
      </>
    );
  }
  return <CaseView c={q.data} role={role} />;
}

function CaseView({ c, role }: { c: SupplierCase; role: Role }) {
  const me = useMe();
  const [d, setD] = useState<D>(null);
  const close = () => setD(null);
  const purchase = role === 'PURCHASE';
  const finance = role === 'FINANCE';
  const authorised = c.status === 'AUTHORISED';
  const undecided = c.status === 'REGISTERED' || c.status === 'ON_HOLD';
  const cfg = c.config;
  const isAp = !!cfg.ap_authority_role && role === cfg.ap_authority_role;
  const invoices = useSupplierInvoices(c.po_id, purchase || finance);

  const decide = useSrMutation((v: { reason: string; decision: 'APPROVED' | 'REJECTED' | 'HOLD' }) => srApi.decide(c.id, v));
  const cancel = useSrMutation((r: string) => srApi.cancel(c.id, r));
  const cancelOutward = useSrMutation((v: { id: string; r: string }) => srApi.cancelOutward(v.id, v.r));
  const dispute = useSrMutation((r: string) => srApi.dispute(c.id, r));
  const resolve = useSrMutation((v: { id: string; r: string }) => srApi.resolve(v.id, v.r));
  const settle = useSrMutation((remedyId: string) => srApi.approveSettlement(remedyId));
  const photo = useSrMutation((v: { kind: 'DEFECT_PHOTO' | 'PACKING_PHOTO'; caseLine?: string; outwardLine?: string; uri: string; name: string }) =>
    srApi.evidence(c.id, { evidence_kind: v.kind, file_uri: v.uri, file_name: v.name, ...(v.caseLine ? { case_line_id: v.caseLine } : {}), ...(v.outwardLine ? { outward_line_id: v.outwardLine } : {}) }));

  const decidePanel = (() => {
    if (!undecided) return null;
    if (!cfg.return_authority_role) return <Blocked title="Authorisation is BLOCKED">No supplier_return_authority_role is configured (CLIENT-UNCONFIRMED).</Blocked>;
    if (role !== cfg.return_authority_role) return <Muted small>Awaiting the {nice(cfg.return_authority_role)} authoriser.</Muted>;
    if (c.registered_by_id === me.id) return <Blocked title="You registered this return">Maker-checker: another {nice(cfg.return_authority_role)} employee must decide it.</Blocked>;
    return <Button onClick={() => setD({ k: 'decide' })}>Authorise / reject / hold</Button>;
  })();
  const lineByReturnId = (rid: string) => c.lines.find((l) => l.return_line_id === rid);
  const canOutward = purchase && authorised && c.lines.some((l) => l.source_location !== 'NOT_RECEIVED' && l.status === 'AUTHORISED' && unshipped(c, l) > 0);

  return (
    <>
      <PageHeader title={c.case_number ?? 'Supplier return (draft)'}
        meta={`${c.supplier_name_snapshot}  |  ${c.po_number} · ${c.grn_number}  |  registered ${formatDateTime(c.registered_at)}`}
        action={<StatusPill domain="supplierReturn" value={c.status} />} />
      <PageContent>
        <Tabs role={role} />
        {/* Guided workflow (§4z): whose step it is; own steps open their drawer here, others scroll to the card */}
        <NextStepCard kind="SUPPLIER_RETURN" id={c.id} actions={{
          ...(purchase ? {
            DECIDE_SUPPLIER_RETURN: () => setD({ k: 'decide' }), CREATE_SUPPLIER_OUTWARD: () => setD({ k: 'outward' }),
            RECORD_SUPPLIER_COMM: () => setD({ k: 'comm' }), CLOSE_SUPPLIER_RETURN: () => setD({ k: 'close' }), RAISE_FORMAL_CLAIM: () => setD({ k: 'claim' }),
          } : {}),
          ...(finance && isAp ? { REGISTER_SUPPLIER_INVOICE: () => setD({ k: 'invoice' }) } : {}),
        }} />

        <Card pad={24} className="w-full">
          <Facts items={[
            { label: 'Supplier', value: c.supplier_name_snapshot },
            { label: 'Purchase order', value: <span className="font-mono text-[13px]">{c.po_number}</span> },
            { label: 'Original GRN', value: <span className="font-mono text-[13px]">{c.grn_number}</span> },
            { label: 'Registered by', value: who(c.employee_names, c.registered_by_id, me.id) },
            { label: 'Supplier acknowledgement', value: <StatusPill domain="supplierAck" value={c.supplier_ack_status} /> },
            ...(c.linked_from_case_id ? [{ label: 'Linked from', value: <Link className="underline" to={`${srBase(role)}/${c.linked_from_case_id}`}>earlier return (wrong replacement)</Link> }] : []),
          ]} />
          <Muted>{c.problem_description}</Muted>
          {c.status === 'ON_HOLD' && c.hold_reason && <InlineAlert tone="blocked" title="On hold">{c.hold_reason}</InlineAlert>}
          {authorised && c.closure_blocker && <InlineAlert tone="progress" title="Not ready to close">{humanizeServerText(c.closure_blocker)}</InlineAlert>}
          <InlineAlert tone="neutral" title="Supplier-return SLA is off">{humanizeServerText(c.sla.reason)}</InlineAlert>
        </Card>

        {/* ---- lines */}
        <Card pad={20} className="w-full" anchor="ADD_DEFECT_PHOTO">
          <H2>Lines</H2>
          <MiniHead size="draft">
            <Th w={36}>#</Th><Th grow>Item · reason</Th><Th w={120}>Source</Th><Th w={80} right>Qty</Th>
            {purchase && <Th w={100} right>PO rate</Th>}
            <Th w={90} right>Handed</Th><Th w={160}>Supplier ack</Th><Th w={90} right>Remedied</Th><Th w={110}>Status</Th>
          </MiniHead>
          {c.lines.map((l) => (
            <MiniRow key={l.id} size="draft">
              <Td w={36}><TNum>{l.line_no}</TNum></Td>
              <Td grow>
                <div className="flex min-w-0 flex-col">
                  <TStrong>{l.item_code} · {l.item_name}</TStrong>
                  <span className="truncate text-[12px] leading-[16px] text-fg-2">{nice(l.reason_code)} · {l.narrative}</span>
                </div>
              </Td>
              <Td w={120}><TText>{nice(l.source_location)}</TText></Td>
              <Td w={80} right><TNum>{formatQty(l.qty)}</TNum></Td>
              {purchase && <Td w={100} right><TNum>{formatINR(l.po_unit_price)}</TNum></Td>}
              <Td w={90} right><TNum>{l.source_location === 'NOT_RECEIVED' ? '—' : formatQty(l.handed_over_qty)}</TNum></Td>
              <Td w={160}>
                {l.source_location === 'NOT_RECEIVED' ? <TText>—</TText> : (
                  <div className="flex items-center gap-[6px]"><StatusPill domain="supplierAck" value={l.ack_status} />
                    {num(l.supplier_disputed_qty) > 0 && <TText>{formatQty(l.supplier_disputed_qty)} disputed</TText>}</div>
                )}
              </Td>
              <Td w={90} right><TNum>{formatQty(l.remedied_qty)}</TNum></Td>
              <Td w={110}><StatusPill domain="supplierReturnLine" value={l.status} /></Td>
            </MiniRow>
          ))}
          {/* evidence + opinion per line */}
          {c.lines.map((l) => {
            const photos = l.evidence.filter((e) => e.evidence_kind === 'DEFECT_PHOTO');
            const needsOpinion = l.reason_code === 'WARRANTY_DEFECT';
            if (l.source_location === 'NOT_RECEIVED' && !needsOpinion) return null;
            return (
              <div key={`ev-${l.id}`} className="flex w-full flex-wrap items-center gap-[8px] px-[16px]">
                <TText>Line {l.line_no}:</TText>
                {l.source_location !== 'NOT_RECEIVED' && <>
                  <Badge tone={photos.length ? 'success' : 'blocked'} label={`${photos.length} DEFECT PHOTO${photos.length === 1 ? '' : 'S'}`} />
                  {photos.map((p) => <EvidenceThumb key={p.id} fileUri={p.file_uri} name={p.file_name ?? 'photo'} size={48} />)}
                  {purchase && (undecided || authorised) && <UploadButton kind="ghost" label="Add defect photo" onUploaded={(uri, name) => photo.mutateAsync({ kind: 'DEFECT_PHOTO', caseLine: l.id, uri, name })} />}
                </>}
                {needsOpinion && (l.engineer_opinions.length
                  ? <TText>· Engineer: {nice(l.engineer_opinions[l.engineer_opinions.length - 1].opinion)}</TText>
                  : <Badge tone="blocked" label="ENGINEER OPINION NEEDED" />)}
              </div>
            );
          })}
        </Card>

        <div className="flex w-full items-start gap-[16px]">
          <div className="flex min-w-px flex-1 flex-col gap-[16px]">
            {/* ---- outwards */}
            {(authorised || c.outwards.length > 0) && (
              <Card pad={20} className="w-full" anchor="HAND_OVER_OUTWARD RECORD_SUPPLIER_ACK">
                <H3 right={canOutward ? <Button kind="secondary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setD({ k: 'outward' })}>Create outward</Button> : undefined}>
                  Supplier outwards
                </H3>
                {c.outwards.length === 0 ? <Muted>Nothing has left yet.</Muted> : c.outwards.map((o) => (
                  <OutwardBlock key={o.id} o={o} c={c} purchase={purchase} lineOf={lineByReturnId} setD={setD}
                    onPhoto={(lineId, uri, name) => photo.mutateAsync({ kind: 'PACKING_PHOTO', outwardLine: lineId, uri, name })} />
                ))}
              </Card>
            )}

            {/* ---- remedies + replacements + AP */}
            {authorised || c.status === 'CLOSED' ? (
              <Card pad={20} className="w-full" anchor="RECORD_SUPPLIER_REMEDY REQUEST_SUPPLIER_AP APPROVE_SETTLEMENT POST_SUPPLIER_AP RECEIVE_SUPPLIER_REPLACEMENT">
                <H3>Remedies · replacement · AP recovery</H3>
                {!cfg.writeoff_authority_role && <Blocked title="Partial settlement / write-off is BLOCKED">No supplier_writeoff_authority_role is configured (CLIENT-UNCONFIRMED).</Blocked>}
                {c.lines.map((l) => {
                  const cap = (l.source_location === 'NOT_RECEIVED' ? num(l.qty) : num(l.handed_over_qty)) - num(l.remedied_qty);
                  return (
                    <div key={l.id} className="flex w-full flex-col gap-[8px] rounded-[16px] bg-subtle px-[16px] py-[12px]">
                      <div className="flex w-full items-center gap-[10px]">
                        <TStrong>{l.line_no}. {l.item_code} · {formatQty(l.remedied_qty)} of {formatQty(l.qty)} remedied</TStrong>
                        <span className="flex-1" />
                        {purchase && authorised && cap > 0 && <Button kind="secondary" onClick={() => setD({ k: 'remedy', line: l, cap })}>Record remedy</Button>}
                      </div>
                      {purchase && authorised && cap <= 0 && num(l.remedied_qty) < num(l.qty) && l.source_location !== 'NOT_RECEIVED' && (
                        <Muted small>Hand the goods over first — remedies are capped by what the supplier has.</Muted>
                      )}
                      {l.remedies.map((m) => (
                        <RemedyRow key={m.id} m={m} c={c} role={role} meId={me.id} isAp={isAp} setD={setD}
                          onSettle={() => settle.mutate(m.id)} settling={settle.isPending && settle.variables === m.id} settleError={settle.variables === m.id ? settle.error : null} />
                      ))}
                      {l.replacement_grns.map((g) => (
                        <div key={g.grn_line_id} className="flex w-full flex-wrap items-center gap-[8px]">
                          <TText>Replacement GRN</TText><TId>{g.grn_number}</TId>
                          <TText>{formatQty(g.received_quantity)} received · {formatQty(g.accepted_quantity)} accepted</TText>
                          <Badge tone={g.available ? 'success' : 'progress'} label={g.available ? 'IN MAIN STORE' : 'AWAITING STORES POST / QC'} />
                        </div>
                      ))}
                      {l.remedies.some((m) => ['REPLACEMENT', 'ALTERNATE_PRODUCT', 'SUPPLIER_REPAIR'].includes(m.remedy_kind)) && l.replacement_grns.length === 0 && (
                        <Muted small>Stores receives the replacement as a NEW GRN on the original PO line (Stores role).</Muted>
                      )}
                    </div>
                  );
                })}
              </Card>
            ) : null}
          </div>

          {/* ---- side */}
          <div className="flex w-[420px] shrink-0 flex-col gap-[16px]">
            <Card pad={18} className="w-full">
              <H3>Authorisation</H3>
              {c.authorisation_events.length === 0 ? <Muted small>No decision yet.</Muted> : c.authorisation_events.map((e) => (
                <div key={e.id} className="flex w-full flex-col gap-[2px] border-b border-line pb-[8px]">
                  <TStrong>{nice(e.decision)} · {who(c.employee_names, e.decided_by_id, me.id)} ({nice(e.role_code)})</TStrong>
                  <Muted small>{e.reason} · {formatDateTime(e.decided_at)}</Muted>
                </div>
              ))}
              {purchase && decidePanel}
              {!purchase && undecided && <Muted small>Awaiting authorisation.</Muted>}
              {purchase && undecided && <Button kind="ghost" onClick={() => setD({ k: 'cancel' })}>Cancel return</Button>}
            </Card>

            <Card pad={18} className="w-full">
              <H3>Formal claim</H3>
              {c.formal_claim ? (
                <Muted small>Raised {formatDateTime(c.formal_claim.raised_at)} by {who(c.employee_names, c.formal_claim.raised_by_id, me.id)}{c.formal_claim.claim_reference ? ` · supplier ref ${c.formal_claim.claim_reference}` : ''}</Muted>
              ) : c.formal_claim_blocker ? (
                <Blocked title="Formal claim is BLOCKED">{humanizeServerText(c.formal_claim_blocker)}</Blocked>
              ) : authorised && purchase ? (
                <Button kind="secondary" onClick={() => setD({ k: 'claim' })}>Raise formal claim</Button>
              ) : <Muted small>{authorised ? 'Not raised yet (Purchase).' : 'Available once authorised.'}</Muted>}
              <Muted small>Every AP request needs the formal claim.</Muted>
            </Card>

            {(purchase || finance) && (
              <Card pad={18} className="w-full">
                <H3 right={finance && isAp ? <Button kind="secondary" onClick={() => setD({ k: 'invoice' })}>Register</Button> : undefined}>Original supplier invoices · {c.po_number}</H3>
                {!cfg.ap_authority_role && <Blocked title="AP is BLOCKED">No supplier_refund_authority_role (AP officer) is configured (CLIENT-UNCONFIRMED).</Blocked>}
                {invoices.isPending ? <Bar w="100%" /> : invoices.isError ? <Muted small>{errorBody(invoices.error)}</Muted> :
                  invoices.data.length === 0 ? <Muted small>None registered{finance ? '' : ' — Finance registers it'}.</Muted> : invoices.data.map((i) => (
                    <div key={i.id} className="flex w-full flex-col gap-[2px] border-b border-line pb-[8px]">
                      <div className="flex w-full items-center gap-[8px]"><TId>{i.supplier_invoice_number}</TId><TText>{formatDate(i.invoice_date)}</TText></div>
                      <Muted small>Total {formatPaise(i.total_paise)} · paid {formatPaise(i.paid_paise)} · credited {formatPaise(i.credited_paise)} · refunded {formatPaise(i.refunded_paise)}</Muted>
                    </div>
                  ))}
              </Card>
            )}

            <Card pad={18} className="w-full" anchor="RESOLVE_SUPPLIER_DISPUTE">
              <H3 right={purchase && authorised ? <Button kind="secondary" onClick={() => setD({ k: 'dispute' })}>Raise</Button> : undefined}>Disputes</H3>
              {c.disputes.length === 0 ? <Muted small>None.</Muted> : c.disputes.map((x) => (
                <div key={x.id} className="flex w-full flex-col gap-[4px] border-b border-line pb-[8px]">
                  <div className="flex w-full items-center gap-[8px]"><StatusPill domain="supplierDispute" value={x.status} />{x.qty && <TNum>{formatQty(x.qty)}</TNum>}</div>
                  <Muted small>{x.description}{x.resolution ? ` → ${x.resolution}` : ''}</Muted>
                  {purchase && x.status === 'OPEN' && <Button kind="ghost" className="self-start" onClick={() => setD({ k: 'resolve', id: x.id })}>Resolve</Button>}
                </div>
              ))}
            </Card>

            <Card pad={18} className="w-full">
              <H3 right={purchase && c.status !== 'CLOSED' && c.status !== 'CANCELLED' ? <Button kind="secondary" onClick={() => setD({ k: 'comm' })}>Record</Button> : undefined}>Supplier communications</H3>
              {c.communications.length === 0 ? <Muted small>None recorded — closure needs at least one.</Muted> : c.communications.map((m) => (
                <div key={m.id} className="flex w-full flex-col gap-[2px] border-b border-line pb-[8px]">
                  <div className="flex w-full items-center gap-[8px]"><Badge tone="neutral" label={m.comm_kind.replace(/_/g, ' ')} /><TText>{nice(m.channel)} · {formatDateTime(m.sent_at)} · {who(c.employee_names, m.recorded_by_id, me.id)}</TText></div>
                  <Muted small>{m.summary}</Muted>
                </div>
              ))}
            </Card>

            {purchase && authorised && (
              <Card pad={18} className="w-full">
                <H3>Closure</H3>
                {c.closure_blocker ? <Blocked title="Can't close yet">{humanizeServerText(c.closure_blocker)}</Blocked>
                  : <Button icon={<Ic icon={IconCheck} size={18} />} onClick={() => setD({ k: 'close' })}>Close supplier return</Button>}
              </Card>
            )}
            {c.status === 'CLOSED' && <Card pad={18} className="w-full"><H3>Closed</H3><Muted small>{formatDateTime(c.closed_at)} by {who(c.employee_names, c.closed_by_id, me.id)} · {c.closure_reason}</Muted></Card>}
          </div>
        </div>
      </PageContent>

      <ReasonDrawer open={d?.k === 'decide'} onClose={close} title="Decide supplier return" subtitle={`${c.supplier_name_snapshot} · ${c.po_number}`}
        choices={[{ value: 'APPROVED', label: 'Authorise' }, { value: 'REJECTED', label: 'Reject' }, ...(c.status === 'REGISTERED' ? [{ value: 'HOLD' as const, label: 'Hold' }] : [])]}
        submitLabel={(ch) => (ch === 'APPROVED' ? 'Authorise · assign SRN' : ch === 'REJECTED' ? 'Reject' : ch === 'HOLD' ? 'Put on hold' : 'Decide')}
        run={(r, ch) => decide.mutateAsync({ reason: r, decision: ch! })} busy={decide.isPending} error={decide.error}>
        <InlineAlert tone="neutral" title="Authorising re-checks the eligible quantity and the stock ledger under a lock">
          If issued or reserved stock leaves too little in the main store / quarantine, the case goes ON HOLD instead. Main-store stock is then reserved for the return.
        </InlineAlert>
      </ReasonDrawer>
      <ReasonDrawer open={d?.k === 'cancel'} onClose={close} title="Cancel supplier return" submitLabel="Cancel return" danger run={(r) => cancel.mutateAsync(r)} busy={cancel.isPending} error={cancel.error} />
      <ReasonDrawer open={d?.k === 'cancelOutward'} onClose={close} title="Cancel draft outward" submitLabel="Cancel outward" danger
        run={(r) => cancelOutward.mutateAsync({ id: (d as { o: SOutward }).o.id, r })} busy={cancelOutward.isPending} error={cancelOutward.error} />
      <ReasonDrawer open={d?.k === 'dispute'} onClose={close} title="Raise supplier dispute" label="Description" submitLabel="Raise dispute" run={(r) => dispute.mutateAsync(r)} busy={dispute.isPending} error={dispute.error} />
      <ReasonDrawer open={d?.k === 'resolve'} onClose={close} title="Resolve dispute" label="Resolution" submitLabel="Resolve"
        run={(r) => resolve.mutateAsync({ id: (d as { id: string }).id, r })} busy={resolve.isPending} error={resolve.error} />
      <FormalClaimDrawer open={d?.k === 'claim'} onClose={close} c={c} />
      <CreateOutwardDrawer open={d?.k === 'outward'} onClose={close} c={c} />
      <PackDrawer open={d?.k === 'pack'} onClose={close} line={d?.k === 'pack' ? d.line : null} itemCode={d?.k === 'pack' ? d.code : ''} />
      <HandoverDrawer open={d?.k === 'handover'} onClose={close} outwardId={d?.k === 'handover' ? d.o.id : null} tracking={d?.k === 'handover' ? d.o.tracking_reference ?? null : null} courier={d?.k === 'handover' && d.o.dispatch_mode === 'COURIER'} />
      <AckDrawer open={d?.k === 'ack'} onClose={close} line={d?.k === 'ack' ? d.line : null} label={d?.k === 'ack' ? d.label : ''} />
      <RemedyDrawer open={d?.k === 'remedy'} onClose={close} line={d?.k === 'remedy' ? d.line : null} cap={d?.k === 'remedy' ? d.cap : 0} writeoffRole={cfg.writeoff_authority_role} />
      <ApRequestDrawer open={d?.k === 'apRequest'} onClose={close} c={c} remedy={d?.k === 'apRequest' ? d.remedy : null} />
      <ApPostDrawer open={d?.k === 'apPost'} onClose={close} req={d?.k === 'apPost' ? d.req : null} />
      <SupplierInvoiceDrawer open={d?.k === 'invoice'} onClose={close} poId={c.po_id} poNumber={c.po_number} currency={c.currency_code} supplier={c.supplier_name_snapshot} />
      <CommunicationDrawer open={d?.k === 'comm'} onClose={close} c={c} />
      <CloseDrawer open={d?.k === 'close'} onClose={close} c={c} />
    </>
  );
}

function OutwardBlock({ o, c, purchase, lineOf, setD, onPhoto }: {
  o: SOutward; c: SupplierCase; purchase: boolean; lineOf: (rid: string) => SLine | undefined; setD: (d: D) => void;
  onPhoto: (outwardLineId: string, uri: string, name: string) => Promise<unknown>;
}) {
  const draft = o.status === 'DRAFT';
  const notReady = o.lines.filter((l) => !l.packed_at || l.packing_photos.length === 0).length;
  return (
    <div className="flex w-full flex-col gap-[10px] rounded-[16px] border border-line px-[16px] py-[12px]">
      <div className="flex w-full flex-wrap items-center gap-[10px]">
        <TId>{o.outward_number}</TId>
        <TText>{nice(o.dispatch_mode)}{o.carrier ? ` · ${o.carrier}` : ''}{o.tracking_reference ? ` · ${o.tracking_reference}` : ''}</TText>
        <span className="flex-1" />
        <StatusPill domain="supplierOutward" value={o.status} />
      </div>
      {o.status === 'HANDED_OVER' && <Muted small>Collected by {o.collected_by_name} · {formatDateTime(o.handed_over_at)} · handed over by {who(c.employee_names, o.handed_over_by_id)}</Muted>}
      {o.lines.map((ol) => {
        const l = lineOf(ol.br06_return_line_id);
        const acked = ol.acknowledgements.reduce((a, x) => a + num(x.accepted_qty) + num(x.rejected_qty) + num(x.disputed_qty), 0);
        return (
          <div key={ol.id} className="flex w-full flex-col gap-[6px] rounded-[16px] bg-subtle px-[14px] py-[10px]">
            <div className="flex w-full flex-wrap items-center gap-[8px]">
              <TStrong>{l ? `${l.line_no}. ${l.item_code}` : 'Line'} · {formatQty(ol.qty, l?.uom)}</TStrong>
              <TText>{l ? nice(l.source_location) : ''}</TText>
              <span className="flex-1" />
              {ol.packed_at ? <Badge tone="success" label={`PACKED${ol.packed_serial ? ` · ${ol.packed_serial}` : ''}`} /> : <Badge tone="neutral" label="NOT PACKED" />}
              <Badge tone={ol.packing_photos.length ? 'success' : 'blocked'} label={`${ol.packing_photos.length} PACKING PHOTO${ol.packing_photos.length === 1 ? '' : 'S'}`} />
            </div>
            {draft && purchase && (
              <div className="flex w-full flex-wrap items-center gap-[8px]">
                {!ol.packed_at && <Button kind="secondary" onClick={() => setD({ k: 'pack', line: ol, code: l?.item_code ?? '' })}>Pack check</Button>}
                <UploadButton kind="ghost" label="Add packing photo" onUploaded={(uri, name) => onPhoto(ol.id, uri, name)} />
              </div>
            )}
            {ol.ledger_posting && <Muted small>Ledger: {formatQty(ol.ledger_posting.qty)} out of {nice(ol.ledger_posting.from_location_role)} → supplier return · acknowledged (journal {ol.ledger_posting.ledger_journal_id.slice(0, 8)}…)</Muted>}
            {ol.custody_release && <Muted small>Custody release only (never stocked — no ledger movement) · {ol.custody_release.collected_by_name}</Muted>}
            {o.status === 'HANDED_OVER' && (
              <div className="flex w-full flex-wrap items-center gap-[8px]">
                <TText>Supplier ack {formatQty(acked)} / {formatQty(ol.qty)}</TText>
                {ol.acknowledgements.map((a) => (
                  <TText key={a.id}>· {formatDate(a.acknowledged_on)}: {formatQty(a.accepted_qty)} acc / {formatQty(a.rejected_qty)} rej / {formatQty(a.disputed_qty)} disp</TText>
                ))}
                {purchase && acked < num(ol.qty) && c.status === 'AUTHORISED' && (
                  <Button kind="secondary" onClick={() => setD({ k: 'ack', line: ol, label: `${o.outward_number} · ${l?.item_code ?? ''}` })}>Record ack</Button>
                )}
              </div>
            )}
          </div>
        );
      })}
      {draft && purchase && (
        <div className="flex w-full items-center gap-[8px]">
          {notReady > 0
            ? <Blocked title={`${notReady} line${notReady === 1 ? '' : 's'} not packed with a photo`} className="min-w-px flex-1">Every outward line needs the pack check and a packing photo before handover.</Blocked>
            : <Button onClick={() => setD({ k: 'handover', o })}>Hand over to supplier</Button>}
          <Button kind="ghost" onClick={() => setD({ k: 'cancelOutward', o })}>Cancel draft</Button>
        </div>
      )}
    </div>
  );
}

function RemedyRow({ m, c, role, meId, isAp, setD, onSettle, settling, settleError }: {
  m: SRemedy; c: SupplierCase; role: Role; meId: string; isAp: boolean; setD: (d: D) => void; onSettle: () => void; settling: boolean; settleError: unknown;
}) {
  const purchase = role === 'PURCHASE';
  const money = ['VENDOR_CREDIT', 'SUPPLIER_REFUND', 'PARTIAL_SETTLEMENT'].includes(m.remedy_kind);
  const requested = (m.ap_requests ?? []).reduce((a, r) => a + paiseOr0(r.amount_paise), 0n);
  const amount = paiseOr0(m.amount_paise);
  const settlementPending = m.remedy_kind === 'PARTIAL_SETTLEMENT' && !m.settlement_approved_by_id;
  const writeoff = c.config.writeoff_authority_role;
  return (
    <div className="flex w-full flex-col gap-[6px] border-t border-line pt-[8px]">
      <div className="flex w-full flex-wrap items-center gap-[8px]">
        <Badge tone="neutral" label={m.remedy_kind.replace(/_/g, ' ')} />
        <TNum>{formatQty(m.qty)}</TNum>
        {money && <TNum strong>{formatPaise(m.amount_paise)}</TNum>}
        <TText>{m.reason} · {who(c.employee_names, m.decided_by_id)}</TText>
        <span className="flex-1" />
        <Badge tone={m.done ? 'success' : 'progress'} label={m.done ? 'VERIFIED' : 'PENDING'} />
      </div>
      {settlementPending && (
        !writeoff ? <Blocked title="Settlement approval is BLOCKED">No write-off authority is configured.</Blocked>
          : role !== writeoff ? <Muted small>Awaiting the {nice(writeoff)} write-off approver.</Muted>
            : m.decided_by_id === meId ? <Blocked title="You recorded this settlement">Maker-checker: another {nice(writeoff)} employee must approve it.</Blocked>
              : <Button kind="secondary" className="self-start" busy={settling} onClick={onSettle}>Approve settlement</Button>
      )}
      {settleError ? <InlineAlert tone="blocked" title="The server rejected this">{errorBody(settleError)}</InlineAlert> : null}
      {m.ap_requests.map((r) => (
        <div key={r.id} className="flex w-full flex-wrap items-center gap-[8px]">
          <TText>{r.request_kind === 'SUPPLIER_REFUND' ? 'Refund' : 'Credit'} request</TText><TNum>{formatPaise(r.amount_paise)}</TNum>
          <StatusPill domain="supplierAp" value={r.status} />
          {r.posting ? <TText>· posted {formatDate(r.posting.posted_on)} · {r.posting.external_ap_document_ref}{r.posting.bank_reference ? ` · bank ${r.posting.bank_reference}` : ''} · {who(c.employee_names, r.posting.posted_by_id)}</TText>
            : isAp && <Button kind="secondary" onClick={() => setD({ k: 'apPost', req: { id: r.id, request_kind: r.request_kind, amount_paise: r.amount_paise, case_number: c.case_number, supplier_name_snapshot: c.supplier_name_snapshot } })}>Post</Button>}
        </div>
      ))}
      {purchase && money && c.status === 'AUTHORISED' && !settlementPending && requested < amount && amount > 0n && (
        c.formal_claim_blocker ? <Blocked title="AP request is BLOCKED">{humanizeServerText(c.formal_claim_blocker)}</Blocked>
          : !c.formal_claim ? <Muted small>Raise the formal claim first — every AP request needs it.</Muted>
            : <Button kind="secondary" className="self-start" onClick={() => setD({ k: 'apRequest', remedy: m })}>Request AP action · {formatPaise((amount - requested).toString())} left</Button>
      )}
    </div>
  );
}
