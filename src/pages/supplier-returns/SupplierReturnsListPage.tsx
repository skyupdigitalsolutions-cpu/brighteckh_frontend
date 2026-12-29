// BR-13 · Supplier return cases register (kit build). Purchase: /p/returns/supplier (Returns pill, "Supplier returns"
// sub-tab, + "Register supplier return"); Finance: /f/supplier-ap/returns (Supplier AP pill) — read + invoice registration
// from the case. Data: GET /supplier-returns (server paging, status, search). Four states.
import { useState } from 'react';
import { IconPlus, IconTruckReturn } from '@tabler/icons-react';
import type { Role } from '../../api/types';
import { formatDayTime } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useSortControl } from '../../ui/desktop/listSort';
import {
  Button, EmptyState, ErrorState, FilterMenu, Ic, PageContent, PageHeader, Pagination, SearchField, SkeletonRows, StatusPill,
  TableCard, TD, TH, THead, ToolbarCard, ToolbarSpacer, TR, errorBody, type FilterOption,
} from '../../ui/desktop';
import { srBase } from '../returns/helpers';
import { FinanceApTabs, ReturnsTabs } from '../returns/ui';
import { S_CASE_STATUSES, useSupplierCases, type SCaseStatus } from './api';
import { RegisterSupplierReturnDrawer } from './RegisterSupplierReturnDrawer';
import { humanizeServerText } from '../../lib/serverText';

const PAGE_SIZE = 25;
const GAP = 12;
const W = { srn: 150, supplier: 230, po: 140, grn: 140, lines: 70, registered: 130, status: 120 } as const;
const OPTIONS: FilterOption<SCaseStatus | 'ALL'>[] = [
  { value: 'ALL', label: 'All' },
  ...S_CASE_STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) })),
];

export function SupplierReturnsListPage({ role }: { role: Role }) {
  const [status, setStatus] = useState<SCaseStatus | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const sortC = useSortControl('returns.supplier-returns', { onChange: () => setPage(1) });
  const [register, setRegister] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const q = useSupplierCases({ page, page_size: PAGE_SIZE, status: status === 'ALL' ? undefined : status, search: term || undefined, sort: sortC.sort });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const purchase = role === 'PURCHASE';
  const filtered = status !== 'ALL' || !!term;

  return (
    <>
      <PageHeader
        title={purchase ? 'Supplier returns' : 'Supplier AP'}
        meta={purchase ? 'Defective, wrong or excess stock back to the supplier · BR-06 PO / GRN is the source'
          : 'Supplier return cases — register the original supplier invoice of a case PO here'}
        action={purchase ? <Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRegister(true)}>Register supplier return</Button> : undefined}
      />
      <PageContent>
        {purchase ? <ReturnsTabs /> : <FinanceApTabs />}
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="SRN, PO, GRN, supplier" />
          <ToolbarSpacer />
          <FilterMenu label="Status" value={status} options={OPTIONS} allValue="ALL" align="end" onChange={(v) => { setStatus(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load supplier returns" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                icon={IconTruckReturn}
                title={filtered ? 'No supplier returns match' : 'No supplier returns yet'}
                body={filtered ? 'Clear the search or status filter.' : purchase
                  ? 'Register a return against the PO and GRN the goods came in on.' : 'Purchase registers supplier returns; they appear here.'}
                action={purchase && !filtered ? <Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRegister(true)}>Register supplier return</Button> : undefined}
              />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={W.srn}>SRN</TH>
                <TH w={W.supplier}>Supplier</TH>
                <TH w={W.po}>PO</TH>
                <TH w={W.grn}>GRN</TH>
                <TH w={W.lines} align="right">Lines</TH>
                <TH w={W.registered}>Registered · by</TH>
                <TH w={W.status}>Status</TH>
                <TH grow>Next</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={8} widths={[110, 180, 110, 110, 40, 100, 80, 220]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP} to={`${srBase(role)}/${r.id}`}>
                      <TD w={W.srn} kind="id">{r.case_number ?? 'Draft'}</TD>
                      <TD w={W.supplier} kind="strong">{r.supplier_name_snapshot}</TD>
                      <TD w={W.po} kind="id">{r.po_number}</TD>
                      <TD w={W.grn} kind="id">{r.grn_number}</TD>
                      <TD w={W.lines} kind="number" align="right">{r.lines_count}</TD>
                      <TD w={W.registered}>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate whitespace-nowrap text-[14px] leading-[20px] text-fg-2">{formatDayTime(r.registered_at)}</span>
                          <span className="truncate whitespace-nowrap text-[12px] leading-[16px] text-fg-2">{r.registered_by_name ?? '—'}</span>
                        </div>
                      </TD>
                      <TD w={W.status}><StatusPill domain="supplierReturn" value={r.status} /></TD>
                      <TD grow kind="small">{next(r.status, r.closure_blocker, r.hold_reason, r.open_disputes)}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      {purchase && <RegisterSupplierReturnDrawer open={register} onClose={() => setRegister(false)} />}
    </>
  );
}

function next(status: string, blocker: string | null, hold: string | null, disputes: number): string {
  if (status === 'REGISTERED') return 'Awaiting the supplier-return authoriser';
  if (status === 'ON_HOLD') return hold ?? 'On hold';
  if (status === 'AUTHORISED') return disputes > 0 ? `${disputes} open dispute${disputes === 1 ? '' : 's'}` : blocker ? `Open: ${humanizeServerText(blocker)}` : 'Ready to close';
  return status === 'CLOSED' ? 'Closed' : status === 'REJECTED' ? 'Rejected' : 'Cancelled';
}
