// Purchase · enquiry sourcing (/p/supply/enquiries/:id), client-demo feedback 23 Dec 2026. Kit build, no Figma frame.
// One page per customer enquiry, top to bottom in work order:
//   1 Lines        what Sales asked for; a new part (not in the Item Master) gets "Link item" (A1).
//   2 Suppliers    the supplier enquiry (one BR-04 RFQ for this enquiry) and who was asked; "Record quote" per supplier (B1/B2,
//                  repair RFQ drawers reused: POST /rfqs/:id/offers).
//   3 Comparison   every supplier quote per line, cheapest landed unit cost first, the LOWEST marked; non-compliant ones drop out (B2/B3).
//   4 Customer quote "Build customer quote": supplier cost + margin (% or ₹) per line -> the quotation draft (B3); issue it on the quote
//                  page, Sales sends it, and the supplier PO is allowed only after the customer accepts (B4/B5).
// Data: GET /sales-sourcing/enquiries/:id (+ GET /rfqs/:id for the reused drawers). PURCHASE only: supplier prices never go to Sales.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { IconCalculator, IconLink, IconPlus, IconReceipt, IconSend } from '@tabler/icons-react';
import { enumLabel, formatDayTime, formatINR, formatPaise, formatQty } from '../../../lib/format';
import {
  Badge, Button, ButtonLink, ErrorState, Ic, InlineAlert, NextStepCard, PageContent, PageHeader, StateCard, StatusPill, cx, useToast,
} from '../../../ui/desktop';
import { useRfq, type OfferLine } from '../../purchase/api';
import { MarkInvalidDrawer, RecordOfferDrawer } from '../../purchase/sourcing/RfqDrawers';
import { CardHead, DetailCard } from '../quote/local';
import { srk, useSourcingDetail, type SourcingDetail, type SourcingLine, type SupplierOffer } from './api';
import { BuildQuoteDrawer, LinkItemDrawer, SendToSuppliersDrawer } from './SourcingDrawers';
import { OverdueBadge, SourcingStagePill } from './SourcingEnquiriesPage';
import { QuoteRequestLine } from '../../../ui/supplierSend';

export function SourcingEnquiryPage() {
  const { id = '' } = useParams();
  const q = useSourcingDetail(id);
  if (q.isPending) return <PageShell title="Enquiry"><StateCard><p className="text-[14px] text-fg-2">Loading…</p></StateCard></PageShell>;
  if (q.isError || !q.data) {
    return (
      <PageShell title="Enquiry">
        <ErrorState title="Couldn't load this enquiry" body={q.error ? String((q.error as Error).message ?? '') : undefined} onRetry={() => q.refetch()} retrying={q.isFetching} />
      </PageShell>
    );
  }
  return <Loaded d={q.data} />;
}

function PageShell({ title, children, meta, action }: { title: string; children: React.ReactNode; meta?: string; action?: React.ReactNode }) {
  return (
    <>
      <PageHeader title={title} meta={meta} action={action} back="/p/supply/enquiries" />
      <PageContent className="flex-1 gap-[16px]">{children}</PageContent>
    </>
  );
}

function Loaded({ d }: { d: SourcingDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [linking, setLinking] = useState<SourcingLine | null>(null);
  const [sending, setSending] = useState(false);
  const [building, setBuilding] = useState(false);
  const [recordFor, setRecordFor] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<{ line: OfferLine; title: string } | null>(null);
  const rfq = useRfq(d.rfq?.rfq_id);
  const cancelled = d.status === 'CANCELLED';
  const quote = d.quotes[0] ?? null;
  const refresh = () => { void qc.invalidateQueries({ queryKey: srk.all }); void qc.invalidateQueries({ queryKey: ['notifications'] }); };
  const offerRow = (offerLineId: string): OfferLine | undefined =>
    rfq.data?.offers.flatMap((o) => o.lines as OfferLine[]).find((l) => l.id === offerLineId);
  const pricedLines = d.lines.filter((l) => l.offers.some((o) => o.eligible)).length;

  return (
    <PageShell
      title={d.enquiry_number}
      meta={`${d.customer_name} · ${enumLabel(d.enquiry_channel)} · received ${formatDayTime(d.created_at)}${d.sales_owner_name ? ` · Sales: ${d.sales_owner_name}` : ''}`}
      action={(
        <div className="flex items-center gap-[8px]">
          <SourcingStagePill stage={d.stage} />
          {d.overdue && <OverdueBadge />}
        </div>
      )}
    >
      {cancelled && <InlineAlert tone="blocked" title="Enquiry cancelled by Sales">Nothing more can be sourced or quoted for it.</InlineAlert>}
      <NextStepCard kind="SALES_ENQUIRY" id={d.id} actions={cancelled ? {} : {
        ...(d.lines.find((l) => l.provisional) ? { LINK_PARTS: () => setLinking(d.lines.find((l) => l.provisional)!) } : {}),
        ...(d.new_parts < d.lines_count ? { SEND_RFQ: () => setSending(true) } : {}),
        ...(pricedLines > 0 ? { START_QUOTE: () => setBuilding(true) } : {}),
      }} />

      <DetailCard>
        <CardHead title="1 · What the customer asked for">
          {d.new_parts > 0 && <Badge tone="neutral" label={`${d.new_parts} new part${d.new_parts === 1 ? '' : 's'} to link`} />}
        </CardHead>
        <p className="w-full whitespace-pre-wrap text-[14px] leading-[20px] text-fg-2">{d.enquiry_details}</p>
        <div className="flex w-full flex-col gap-[8px]">
          {d.lines.map((l) => (
            <div key={l.id} className="flex w-full flex-wrap items-center gap-[14px] rounded-[14px] border border-line px-[16px] py-[10px]">
              <span className="w-[28px] shrink-0 font-mono text-[13px] text-fg-2">{l.line_no}</span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{l.product_description}</span>
                <span className="truncate text-[12px] leading-[16px] text-fg-2">
                  {[l.part_number && `Part no. ${l.part_number}`, l.manufacturer && `Make ${l.manufacturer}`, l.desired_condition && enumLabel(l.desired_condition), l.notes]
                    .filter(Boolean).join(' · ') || '—'}
                </span>
              </div>
              <span className="w-[90px] shrink-0 text-right font-mono text-[14px] text-fg">{formatQty(l.requested_qty, l.uom)}</span>
              <div className="flex w-full shrink-0 items-center justify-end gap-[8px] sm:w-[300px]">
                {l.provisional ? (
                  <>
                    <Badge tone="neutral" label="New part" />
                    {!cancelled && <Button kind="secondary" icon={<Ic icon={IconLink} size={16} />} onClick={() => setLinking(l)}>Link item</Button>}
                  </>
                ) : (
                  <span className="truncate text-[13px] leading-[18px] text-fg" title={l.item_name ?? ''}>
                    {l.item_code} · {l.item_name}
                    {l.item_status && !['APPROVED', 'ACTIVE'].includes(l.item_status) && <span className="text-fg-2"> ({enumLabel(l.item_status).toLowerCase()})</span>}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </DetailCard>

      <DetailCard anchor="RECORD_SUPPLIER_QUOTES">
        <CardHead title="2 · Supplier enquiry">
          {!cancelled && (
            <Button kind={d.rfq ? 'secondary' : 'primary'} icon={<Ic icon={d.rfq ? IconPlus : IconSend} size={18} />} onClick={() => setSending(true)}
              disabled={d.new_parts === d.lines_count}>
              Send to supplier
            </Button>
          )}
        </CardHead>
        {!d.rfq ? (
          <p className="text-[14px] leading-[20px] text-fg-2">
            {d.new_parts === d.lines_count ? 'Link the new parts to the Item Master first, then ask suppliers for prices.' : 'No suppliers asked yet. Pick them from the Supplier Master (usually 4 to 5).'}
          </p>
        ) : (
          <>
            <p className="text-[13px] leading-[18px] text-fg-2">
              <span className="font-mono text-fg">{d.rfq.rfq_number}</span> · {d.rfq.invites.length} supplier{d.rfq.invites.length === 1 ? '' : 's'} asked · {d.supplier_quotes} quoted
              {d.new_parts > 0 && ' · lines linked later are added when you add suppliers again'}
            </p>
            <div className="flex w-full flex-col gap-[6px]">
              {d.rfq.invites.map((i) => (
                <div key={i.invite_id} className="flex w-full items-center gap-[14px] rounded-[14px] border border-line px-[16px] py-[10px]">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{i.supplier_name}</span>
                    <span className="truncate text-[12px] leading-[16px] text-fg-2">{[i.supplier_code, i.contact].filter(Boolean).join(' · ')}</span>
                    <QuoteRequestLine supplier={i.supplier_name} request={i.quote_request} className="truncate" />
                  </div>
                  <span className="w-[220px] shrink-0 text-[13px] leading-[18px] text-fg-2">
                    {i.offer_header_id
                      ? `Quoted ${i.lines_priced} line${i.lines_priced === 1 ? '' : 's'}${i.supplier_quote_number ? ` · ${i.supplier_quote_number}` : ''}`
                      : 'Waiting for a quote'}
                  </span>
                  {!cancelled && (
                    <Button kind="secondary" icon={<Ic icon={IconReceipt} size={16} />} onClick={() => setRecordFor(i.invite_id)} disabled={!rfq.data}>
                      {i.offer_header_id ? 'Update quote' : 'Record quote'}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </DetailCard>

      <DetailCard>
        <CardHead title="3 · Supplier comparison" />
        {d.supplier_quotes === 0 ? (
          <p className="text-[14px] leading-[20px] text-fg-2">Supplier quotes appear here per line, cheapest landed cost first. The lowest is marked.</p>
        ) : d.lines.filter((l) => l.rfq_line_id).map((l) => (
          <LineComparison key={l.id} l={l} onInvalid={cancelled ? undefined : (o) => {
            const row = offerRow(o.offer_line_id);
            if (row) setInvalid({ line: row, title: `${o.supplier_name} · line ${l.line_no}` });
          }} />
        ))}
      </DetailCard>

      <DetailCard anchor="START_QUOTE ISSUE_QUOTE">
        <CardHead title="4 · Customer quote">
          {!cancelled && (!quote || quote.revision_status === 'DRAFT') && (
            <Button kind="primary" icon={<Ic icon={IconCalculator} size={18} />} onClick={() => setBuilding(true)} disabled={pricedLines === 0}>
              Build quote from supplier prices
            </Button>
          )}
          {quote && <ButtonLink kind="secondary" to={`/p/supply/quotes/${quote.quote_id}`}>Open {quote.quote_number}</ButtonLink>}
        </CardHead>
        {!quote ? (
          <p className="text-[14px] leading-[20px] text-fg-2">
            {pricedLines === 0 ? 'Record supplier quotes first.' : 'Pick a supplier quote per line, add your margin (% or ₹ per unit) and the customer price is worked out for you.'}
          </p>
        ) : (
          <>
            <p className="text-[13px] leading-[18px] text-fg-2">
              <span className="font-mono text-fg">{quote.quote_number}</span> · revision {quote.revision_no} · <StatusPill domain="supplyRevision" value={quote.revision_status} />
              {quote.revision_status === 'ISSUED' && ' · Sales sends it; the supplier PO is allowed once the customer accepts.'}
            </p>
            {quote.lines.length === 0 ? <p className="text-[14px] text-fg-2">No lines yet.</p> : (
              <div className="flex w-full flex-col gap-[6px]">
                {quote.lines.map((ql) => (
                  <div key={ql.quote_line_id} className="flex w-full items-center gap-[14px] rounded-[14px] bg-subtle px-[16px] py-[10px] text-[13px] leading-[18px]">
                    <span className="w-[28px] shrink-0 font-mono text-fg-2">{ql.line_no}</span>
                    <span className="min-w-0 flex-1 truncate text-fg">{ql.description_snapshot}</span>
                    <span className="w-[220px] shrink-0 truncate text-fg-2">
                      {ql.supplier_name
                        ? `${ql.supplier_name} ${formatPaise(ql.supplier_unit_cost_paise)}${ql.is_lowest ? ' (lowest)' : ''}`
                        : 'Priced by hand'}
                    </span>
                    <span className="w-[120px] shrink-0 text-fg-2">
                      {ql.margin_kind === 'PERCENT' ? `+${Number(ql.margin_percent)}%` : ql.margin_kind === 'AMOUNT' ? `+${formatPaise(ql.margin_amount_paise)}` : ''}
                    </span>
                    <span className="w-[120px] shrink-0 text-right font-mono font-semibold text-fg">{formatPaise(ql.unit_price_paise)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </DetailCard>

      <LinkItemDrawer line={linking} onClose={() => setLinking(null)} />
      <SendToSuppliersDrawer open={sending} detail={d} onClose={() => setSending(false)} />
      <BuildQuoteDrawer open={building} detail={d} onClose={() => setBuilding(false)} />
      {rfq.data && (
        <>
          <RecordOfferDrawer
            open={!!recordFor}
            onClose={() => setRecordFor(null)}
            rfq={rfq.data}
            preselectInvite={recordFor ?? undefined}
            onDone={(_o, supplier) => { setRecordFor(null); refresh(); toast({ tone: 'success', title: 'Supplier quote recorded', body: supplier }); }}
          />
          <MarkInvalidDrawer
            open={!!invalid}
            onClose={() => setInvalid(null)}
            rfqId={rfq.data.id}
            line={invalid?.line ?? null}
            title={invalid?.title ?? ''}
            onDone={() => { setInvalid(null); refresh(); toast({ tone: 'success', title: 'Marked non-compliant', body: 'It is no longer considered for the lowest price.' }); }}
          />
        </>
      )}
    </PageShell>
  );
}

function LineComparison({ l, onInvalid }: { l: SourcingLine; onInvalid?: (o: SupplierOffer) => void }) {
  const offers = [...l.offers].sort((a, b) => (a.price_rank ?? 999) - (b.price_rank ?? 999) || Number(a.unit_cost_paise) - Number(b.unit_cost_paise));
  return (
    <section aria-label={`Line ${l.line_no} comparison`} className="flex w-full flex-col gap-[6px]">
      <p className="text-[14px] font-semibold leading-[20px] text-fg">
        Line {l.line_no} · {l.item_code} {l.item_name ?? l.product_description} <span className="font-normal text-fg-2">· {formatQty(l.requested_qty, l.uom)}</span>
      </p>
      {offers.length === 0 ? <p className="text-[13px] text-fg-2">No quotes for this line yet.</p> : (
        <div role="table" className="flex w-full flex-col overflow-clip rounded-[14px] border border-line">
          <div role="row" className="flex w-full gap-[12px] bg-subtle px-[14px] py-[8px] text-[12px] font-semibold leading-[16px] text-fg-2">
            <span className="min-w-px flex-1">Supplier</span>
            <span className="w-[170px] shrink-0">Make / part no.</span>
            <span className="w-[110px] shrink-0 text-right">Quoted unit</span>
            <span className="w-[130px] shrink-0 text-right">Landed per unit</span>
            <span className="w-[70px] shrink-0 text-right">Days</span>
            <span className="w-[200px] shrink-0">Status</span>
          </div>
          {offers.map((o) => (
            <div role="row" key={o.offer_line_id} className={cx('flex w-full items-center gap-[12px] border-t border-line px-[14px] py-[8px] text-[13px] leading-[18px]', o.is_lowest && 'bg-success-bg/40')}>
              <span className="min-w-px flex-1 truncate font-medium text-fg">{o.supplier_name}{o.supplier_quote_number ? <span className="font-normal text-fg-2"> · {o.supplier_quote_number}</span> : null}</span>
              <span className="w-[170px] shrink-0 truncate text-fg-2">{[o.offered_make, o.offered_part_number].filter(Boolean).join(' · ') || '—'}</span>
              <span className="w-[110px] shrink-0 text-right font-mono text-fg">{o.currency_code === 'INR' ? formatINR(o.quoted_unit_price) : `${o.currency_code} ${o.quoted_unit_price}`}</span>
              <span className="w-[130px] shrink-0 text-right font-mono font-semibold text-fg">{o.currency_code === 'INR' ? formatPaise(o.unit_cost_paise) : '—'}</span>
              <span className="w-[70px] shrink-0 text-right font-mono text-fg-2">{o.delivery_days ?? '—'}</span>
              <span className="flex w-[200px] shrink-0 items-center gap-[8px]">
                {o.is_lowest ? <Badge tone="success" label="Lowest" />
                  : !o.eligible ? <Badge tone="blocked" label={o.technical_status === 'NONCOMPLIANT' ? 'Non-compliant' : `Not INR`} />
                    : <span className="text-fg-2">#{o.price_rank}</span>}
                {onInvalid && o.eligible && (
                  <button type="button" onClick={() => onInvalid(o)} className="text-[12px] font-medium text-fg-2 underline hover:text-fg">Mark non-compliant</button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

