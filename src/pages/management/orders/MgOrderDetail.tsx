// MP1 · Purchase order (view) — /mg/orders/:id. Figma (M-D panel 177:140121, view only): PO-00046 DRAFT 177:141613 ·
// PO-00045 RECEIVED 177:141683 · PO-00044 ACKNOWLEDGED 177:141789 · PO-00043 RELEASED 177:141859 · PO-00042 SHIPPED
// 177:141929 · PO-00041 177:142032 · PO-00040 CLOSED 177:142123 · PO-00039 CANCELLED 177:142214.
// Header PO number + "supplier · for JOB · view only"; lifecycle card (the Purchase O1 stepper); Lines card (Item · Qty ·
// Received, payment-terms row, "Goods receipts" rows / empty state); right card 400 only where drawn: SHIPPED → Shipment,
// RECEIVED → Receipt, CLOSED → Closed, CANCELLED → Cancelled. DRAFT / RELEASED / ACKNOWLEDGED: Lines full width. No actions.
//
// DATA: GET /management/purchase-orders/{id} (MANAGEMENT). Deviations (GapNotes):
// - MD-COST: Unit price · Disc. · Freight · Landed and the "PO value (pre-tax)" amount are not shown — Management does not
//   see supplier cost (product owner 28 Nov 2026); the API returns no prices. A Received column (not drawn) is kept.
// - GAP-PO-3 / GAP-PO-4: no cancel endpoint / no CLOSED rule (same as Purchase).
import { useEffect, type ReactNode } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { IconPackage } from '@tabler/icons-react';
import {
  EmptyState, ErrorState, GapNote, PageContent, PageHeader, StateCard, errorBody,
} from '../../../ui/desktop';
import { formatDate, formatQty } from '../../../lib/format';
import { H3, TabCard, TabSkeleton } from '../../purchase/jobtabs/ui';
import { Fact, GrnRow, Hd, Head, Lifecycle, Note, Num, ReceiptFacts, h2 } from '../../purchase/orders/OrderDetail';
import { useMgPoDetail, type MgPoDetail } from './api';
import { PartNo, supplierRefLine } from '../../../ui/references';

export function MgOrderDetail() {
  const { id } = useParams();
  const q = useMgPoDetail(id);
  const po = q.data;
  const ref = po?.job_number ?? po?.sales_order_number;
  const right = po ? rightCard(po) : null;

  return (
    <>
      <PageHeader
        title={<span className="font-mono">{po?.po_number ?? 'Purchase order'}</span>}
        meta={po ? [po.supplier_name, ref ? `for ${ref}` : null, supplierRefLine(po.supplier_reference, po.supplier_quote_refs), 'view only'].filter(Boolean).join(' · ')
          : q.isError ? 'Purchase order · view only' : 'Loading…'}
      />
      <PageContent className="flex-1">
        {q.isPending ? <TabSkeleton right={400} /> : q.isError || !po ? (
          <StateCard>
            <ErrorState title="Couldn't load this purchase order" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
          </StateCard>
        ) : (
          <div className="flex min-h-[738px] w-full flex-1 flex-col gap-[20px]">
            <Lifecycle po={po} />
            <div className="flex min-h-px w-full flex-1 items-stretch gap-[16px]">
              <Lines po={po} />
              {right && <TabCard width={400}>{right}</TabCard>}
            </div>
          </div>
        )}
      </PageContent>
    </>
  );
}

function Lines({ po }: { po: MgPoDetail }) {
  const { hash } = useLocation();
  // The stock journal's GRN reference lands on #goods-receipts.
  useEffect(() => {
    if (hash === '#goods-receipts') document.getElementById('goods-receipts')?.scrollIntoView({ block: 'start' });
  }, [hash]);
  return (
    <TabCard className="min-w-px flex-1">
      <div className="flex w-full items-center overflow-clip"><h2 className={h2}>Lines</h2></div>
      <div role="table" className="flex w-full flex-col gap-[14px]">
        <div role="row" className="flex w-full items-start gap-[14px] overflow-clip rounded-[18px] bg-subtle px-[14px] py-[10px]">
          <Hd>Item</Hd><Hd w={100} right>Qty</Hd><Hd w={100} right>Received</Hd>
        </div>
        <div className="flex w-full flex-col">
          {po.lines.map((l) => {
            const offered = l.offered_make ?? '';
            return (
              <div key={l.id} role="row" className="flex w-full items-center gap-[14px] overflow-clip border-b border-line px-[14px] py-[12px]">
                <div className="flex min-w-px flex-1 flex-col items-start gap-[2px] overflow-clip whitespace-nowrap">
                  <span className="font-mono text-[13px] font-medium leading-[18px] text-fg-2">{l.item_code}</span>
                  <span className="max-w-full truncate text-[14px] font-medium leading-[20px] text-fg">
                    {l.item_name}{l.product_condition ? ` (${l.product_condition})` : ''}
                  </span>
                  {offered && <span className="max-w-full truncate text-[12px] leading-[16px] text-fg-2">Offered make: {offered}</span>}
                  {/* 057: part number from where it was entered (supplier quote / sales order / Item Master), never retyped */}
                  <PartNo part={l.part_number ?? l.offered_part_number} source={l.part_number ? l.part_source : 'SUPPLIER_QUOTE'} />
                </div>
                <Num w={100}>{formatQty(l.quantity, l.uom)}</Num>
                <Num w={100}>{formatQty(l.received_quantity)}</Num>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex w-full items-start gap-[10px] overflow-clip text-[14px] leading-[20px]">
        <p className="min-w-px flex-1 text-fg-2">Payment terms{po.payment_terms ? ` · ${po.payment_terms}` : ' · not set'}</p>
      </div>
      <GapNote code="MD-COST">Unit price, discount, freight, landed cost and the PO value aren&apos;t shown: Management doesn&apos;t see supplier cost.</GapNote>

      <H3><span id="goods-receipts" className="scroll-mt-[24px]">Goods receipts</span></H3>
      {po.grns.length === 0 ? (
        <div className="flex w-full justify-center">
          <EmptyState icon={IconPackage} title="Nothing received yet" body="Stores records the GRN when the shipment reaches the receiving bay." />
        </div>
      ) : (
        <div className="flex w-full flex-col gap-[8px]">
          {po.grns.map((g) => <GrnRow key={g.grn_id} g={g} />)}
        </div>
      )}
    </TabCard>
  );
}

/** The right card drawn for this status, or null (DRAFT / RELEASED / ACKNOWLEDGED draw none). */
function rightCard(po: MgPoDetail): ReactNode {
  const sh = po.shipments[0];
  switch (po.po_status) {
    case 'SHIPPED':
      return (
        <>
          <Head>Shipment</Head>
          {sh ? (
            <>
              <Fact label="Carrier">{sh.carrier ?? '—'}</Fact>
              <Fact label="Tracking / AWB"><span className="font-mono">{sh.awb_or_lr_number ?? '—'}</span></Fact>
              <Fact label="Shipped on">{formatDate(sh.shipped_at)}</Fact>
              <Fact label="Expected">{sh.expected_arrival_date ? formatDate(sh.expected_arrival_date) : '—'}</Fact>
            </>
          ) : <p className="text-[14px] leading-[20px] text-fg-2">No shipment row was recorded.</p>}
          <Note>Stores records the goods receipt (GRN) at the receiving bay. You&apos;ll see it here.</Note>
        </>
      );
    case 'RECEIVED': {
      const rejected = po.grns.some((g) => Number(g.rejected_quantity) > 0 || Number(g.held_quantity) > 0);
      return (
        <>
          <Head>Receipt</Head>
          <ReceiptFacts g={po.grns[0]} />
          {rejected && <Note>Rejected stock can be returned to the supplier from the GRN line.</Note>}
        </>
      );
    }
    case 'CLOSED':
      return (
        <>
          <Head>Closed</Head>
          <ReceiptFacts g={po.grns[0]} />
          <GapNote code="GAP-PO-4">No rule closes a PO yet: CLOSED is never set and there is no closed date.</GapNote>
        </>
      );
    case 'CANCELLED':
      return (
        <>
          <Head>Cancelled</Head>
          <Note>Cancelled POs are read-only.</Note>
          <GapNote code="GAP-PO-3">There is no cancel endpoint and no cancelled date or reason, so &ldquo;Cancelled on&rdquo; and &ldquo;Reason&rdquo; can&apos;t be shown.</GapNote>
        </>
      );
    default:
      return null;
  }
}
