// BR-12 · Return cases register (kit build; same register pattern as the Inward / GRN registers).
// Mounted at /s/returns (Sales: + "Register return"), /p/returns (Purchase, under the Returns sub-tabs) and /f/returns
// (Finance: credit notes + refunds are reached from the case). Data: GET /return-cases?page&page_size&status&search
// (server paging). Row → case detail in the caller's own shell. Four states: skeleton rows · empty · error · rows.
import { useState } from 'react';
import { IconPlus, IconReceiptRefund } from '@tabler/icons-react';
import type { Role } from '../../api/types';
import { formatDayTime, formatQty } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useSortControl } from '../../ui/desktop/listSort';
import {
  Button, EmptyState, ErrorState, FilterMenu, Ic, PageContent, PageHeader, Pagination, SearchField, SkeletonRows, StatusPill,
  TableCard, TD, TH, THead, ToolbarCard, ToolbarSpacer, TR, errorBody, type FilterOption,
} from '../../ui/desktop';
import { CASE_STATUSES, useReturnCases, type CaseStatus } from './api';
import { RegisterReturnDrawer } from './RegisterReturnDrawer';
import { caseBase } from './helpers';
import { ReturnsTabs } from './ui';
import { humanizeServerText } from '../../lib/serverText';

const PAGE_SIZE = 25;
const GAP = 12;
const W = { rma: 150, customer: 220, so: 150, type: 160, lines: 90, registered: 130, status: 120 } as const;

const STATUS_OPTIONS: FilterOption<CaseStatus | 'ALL'>[] = [
  { value: 'ALL', label: 'All' },
  ...CASE_STATUSES.map((s) => ({ value: s, label: s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) })),
];

export function ReturnsListPage({ role }: { role: Role }) {
  const [status, setStatus] = useState<CaseStatus | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const sortC = useSortControl('returns.customer-returns', { onChange: () => setPage(1) });
  const [register, setRegister] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const q = useReturnCases({ page, page_size: PAGE_SIZE, status: status === 'ALL' ? undefined : status, search: term || undefined, sort: sortC.sort });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const sales = role === 'SALES';
  const base = caseBase(role);
  const filtered = status !== 'ALL' || !!term;

  return (
    <>
      <PageHeader
        title={role === 'FINANCE' ? 'Returns & credits' : 'Customer returns'}
        meta={sales ? 'RMA requests against your BR-11 sales orders' : role === 'FINANCE'
          ? 'Sales-return credit notes and customer refunds are issued from the case'
          : 'Authorise, receive, inspect, dispose and close customer returns'}
        action={sales ? <Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRegister(true)}>Register return</Button> : undefined}
      />
      <PageContent>
        {role === 'PURCHASE' && <ReturnsTabs />}
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="RMA, sales order, customer" />
          <ToolbarSpacer />
          <FilterMenu label="Status" value={status} options={STATUS_OPTIONS} allValue="ALL" align="end" onChange={(v) => { setStatus(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load returns" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                icon={IconReceiptRefund}
                title={filtered ? 'No returns match' : 'No customer returns yet'}
                body={filtered ? 'Clear the search or status filter.' : sales
                  ? 'Register a return when a customer wants to send back goods from a delivered sales order.'
                  : 'Returns registered by Sales appear here.'}
                action={sales && !filtered ? <Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRegister(true)}>Register return</Button> : undefined}
              />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={W.rma}>RMA</TH>
                <TH w={W.customer}>Customer</TH>
                <TH w={W.so}>Sales order</TH>
                <TH w={W.type}>Type</TH>
                <TH w={W.lines} align="right">Lines · qty</TH>
                <TH w={W.registered}>Registered · by</TH>
                <TH w={W.status}>Status</TH>
                <TH grow>Next</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={8} widths={[110, 170, 110, 120, 60, 100, 80, 220]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP} to={`${base}/${r.id}`}>
                      <TD w={W.rma} kind="id">{r.rma_number ?? 'Not yet authorised'}</TD>
                      <TD w={W.customer} kind="strong">{r.customer_name}</TD>
                      <TD w={W.so} kind="id">{r.sales_order_number}</TD>
                      <TD w={W.type} kind="text">{r.case_type.replace(/_/g, ' ').toLowerCase()}</TD>
                      <TD w={W.lines} kind="number" align="right">{r.lines_count} · {formatQty(r.requested_qty)}</TD>
                      <TD w={W.registered}>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate whitespace-nowrap text-[14px] leading-[20px] text-fg-2">{formatDayTime(r.registered_at)}</span>
                          <span className="truncate whitespace-nowrap text-[12px] leading-[16px] text-fg-2">{r.registered_by_name ?? '—'}</span>
                        </div>
                      </TD>
                      <TD w={W.status}><StatusPill domain="returnCase" value={r.status} /></TD>
                      <TD grow kind="small">{nextText(r.status, r.closure_blocker)}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      {sales && <RegisterReturnDrawer open={register} onClose={() => setRegister(false)} />}
    </>
  );
}

function nextText(status: string, blocker: string | null): string {
  switch (status) {
    case 'REGISTERED': return 'Awaiting the RMA authoriser';
    case 'ON_HOLD': return 'On hold — awaiting the RMA authoriser';
    case 'AUTHORISED': return blocker ? `Open: ${humanizeServerText(blocker)}` : 'Ready to close';
    case 'REJECTED': return 'Rejected — communicate and close';
    case 'CANCELLED': return 'Cancelled';
    default: return 'Closed';
  }
}
