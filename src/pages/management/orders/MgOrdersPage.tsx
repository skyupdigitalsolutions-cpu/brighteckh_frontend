// MP0 · Purchase orders (view) — /mg/orders. Figma 177:141472 (M-D panel 177:140121, view only).
// Header "Purchase orders" + "Supplier POs raised from chosen offers · release → acknowledge → ship → receive · view only";
// one table card (no tab bar, no toolbar, no row menu — as drawn): PO 130 (Data/ID) · Supplier flex (14/20 Medium) ·
// Job 110 (Data/ID secondary) · Lines 60 · Expected 130 (secondary) · Status 150 (badge). Row → MP1 /mg/orders/:id.
//
// DATA: GET /management/purchase-orders (MANAGEMENT) — server pagination (pager only when > 1 page).
// Deviation (GapNote MD-COST): the frame's "Value (pre-tax)" column is not shown — Management does not see supplier cost
// (product owner 28 Nov 2026), and the API returns no PO value to Management. SALES_ORDER POs show their SO number in Job.
import { useState } from 'react';
import { IconShoppingCart } from '@tabler/icons-react';
import {
  EmptyState, ErrorState, GapNote, PageContent, PageHeader, Pagination, SkeletonRows, StatusPill, TD, TH, TR, TableCard, errorBody,
} from '../../../ui/desktop';
import { expectedText } from '../../purchase/orders/poText';
import { useMgPoList, type MgPoRow } from './api';
import { SupplierRefsCell } from '../../../ui/references';
import { useSortControl } from '../../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const COLS = { po: 130, job: 110, lines: 60, expected: 130, status: 150 } as const;

export function MgOrdersPage() {
  const [page, setPage] = useState(1);
  // list sort (server-side, remembered per user): POs have no priority
  const sortC = useSortControl('management.orders', { onChange: () => setPage(1) });
  const q = useMgPoList({ page, page_size: PAGE_SIZE, sort: sortC.sort });
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rows = q.data?.rows ?? [];

  return (
    <>
      <PageHeader title="Purchase orders" meta="Supplier POs raised from chosen offers · release → acknowledge → ship → receive · view only" />
      <PageContent className="flex-1">
        <div className="flex w-full items-center justify-end">{sortC.control}</div>
        <TableCard fill>
          <div role="row" className="flex w-full shrink-0 items-start gap-[12px] overflow-clip rounded-t-popover bg-subtle px-[16px] py-[12px]">
            <TH w={COLS.po}>PO</TH>
            <TH grow>Supplier</TH>
            <TH w={COLS.job}>Job</TH>
            <TH w={COLS.lines}>Lines</TH>
            <TH w={COLS.expected}>Expected</TH>
            <TH w={COLS.status}>Status</TH>
          </div>
          {q.isPending ? <SkeletonRows rows={8} /> : q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load purchase orders" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconShoppingCart} title="No purchase orders yet" body="Purchase raises supplier POs from a job's chosen offers or a sales order." />
            </div>
          ) : (
            <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
              {rows.map((r) => <Row key={r.id} r={r} />)}
            </div>
          )}
          {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto" />}
        </TableCard>
        <GapNote code="MD-COST">PO values aren&apos;t shown: Management doesn&apos;t see supplier cost.</GapNote>
      </PageContent>
    </>
  );
}

function Row({ r }: { r: MgPoRow }) {
  return (
    <TR to={`/mg/orders/${r.id}`} className="gap-[12px]">
      <TD w={COLS.po}><span className="truncate font-mono text-[13px] font-medium leading-[18px] text-fg">{r.po_number}</span></TD>
      <TD grow><SupplierRefsCell name={r.supplier_name} reference={r.supplier_reference} quoteRefs={r.supplier_quote_refs} /></TD>
      <TD w={COLS.job}>
        <span className="truncate font-mono text-[13px] font-medium leading-[18px] text-fg-2" title={r.sales_order_number ? 'Sales order' : undefined}>
          {r.job_number ?? r.sales_order_number ?? '—'}
        </span>
      </TD>
      <TD w={COLS.lines} kind="text">{r.lines_count}</TD>
      <TD w={COLS.expected} kind="text">{expectedText(r)}</TD>
      <TD w={COLS.status}><StatusPill domain="purchaseOrder" value={r.po_status} /></TD>
    </TR>
  );
}
