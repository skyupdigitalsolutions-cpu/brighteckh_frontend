// F · Warranty credit-note requests (BR-09 -> BR-08; FINANCE; kit build). /f/warranty/credit-requests.
// Data: GET /support-desk/credit-note-requests. "Issue credit note" = POST /credit-note-requests/:id/fulfil (a full BR-08
// WARRANTY_FAILURE credit note: cancels the original invoice, reverses payments); "Decline" needs a reason.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconReceiptRefund } from '@tabler/icons-react';
import { formatDayTime, formatPaise } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useSortControl } from '../../ui/desktop/listSort';
import {
  Button, EmptyState, ErrorState, FilterMenu, InlineAlert, PageContent, PageHeader, Pagination, SearchField, SkeletonRows, StatusPill, TableCard,
  TD, TH, THead, ToolbarCard, ToolbarSpacer, TR, errorBody, useToast, type FilterOption,
} from '../../ui/desktop';
import { ReasonDrawer } from '../returns/ui';
import { Two } from '../billing/ui';
import { supportApi, useCnRequests, useSupportMutation, type CnRequestRow, type CnRequestStatus } from './api';
import { FinanceWarrantyTabs } from './SupportListPage';
import { nice } from '../billing/api';

const PAGE_SIZE = 25;
const GAP = 12;
const STATUSES: CnRequestStatus[] = ['REQUESTED', 'FULFILLED', 'DECLINED'];

export function CreditRequestsPage() {
  const toast = useToast();
  const [status, setStatus] = useState<CnRequestStatus | 'ALL'>('REQUESTED');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const sortC = useSortControl('warranty.credit-note-requests', { onChange: () => setPage(1) });
  const [decline, setDecline] = useState<CnRequestRow | null>(null);
  const term = useDebouncedValue(search.trim(), 300);
  const q = useCnRequests({ page, page_size: PAGE_SIZE, search: term || undefined, status: status === 'ALL' ? undefined : status, sort: sortC.sort });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const counts = q.data?.counts_by_status;
  const opts = useMemo<FilterOption<CnRequestStatus | 'ALL'>[]>(() => [
    { value: 'ALL', label: 'All' }, ...STATUSES.map((s) => ({ value: s, label: counts ? `${nice(s)} · ${counts[s]}` : nice(s) })),
  ], [counts]);
  const m = useSupportMutation((f: () => Promise<unknown>) => f());
  return (
    <>
      <PageHeader title="Warranty" meta="Credit notes asked for by approved warranty refunds" />
      <PageContent>
        <FinanceWarrantyTabs />
        {m.isError && !decline && <InlineAlert tone="blocked" title="Not saved">{errorBody(m.error)}</InlineAlert>}
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Case, customer, invoice, job" />
          <ToolbarSpacer />
          <FilterMenu label="Status" value={status} options={opts} allValue="ALL" align="end" onChange={(v) => { setStatus(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load requests" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconReceiptRefund} title="No requests here" body="An approved warranty refund sends its credit-note request here." />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={150}>Case</TH><TH w={200}>Customer</TH><TH w={200}>Invoice</TH><TH w={140}>Failed job</TH>
                <TH w={130}>Requested</TH><TH w={110}>Status</TH><TH grow>{' '}</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={6} widths={[110, 160, 160, 100, 100, 80, 200]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP}>
                      <TD w={150}><Link to={`/f/warranty/${r.case_id}`} className="font-mono text-[13px] font-medium text-fg hover:underline">{r.case_number}</Link></TD>
                      <TD w={200}><Two main={r.customer_name} sub={r.resolution ? nice(r.resolution) : ''} /></TD>
                      <TD w={200}><Two mono main={<Link to={`/f/repair-invoices/${r.invoice_id}`} className="hover:underline">{r.invoice_number}</Link>} sub={`${nice(r.invoice_status)} · ${formatPaise(r.invoice_total_paise)}`} /></TD>
                      <TD w={140} kind="id">{r.failed_job_number}</TD>
                      <TD w={130}><Two main={formatDayTime(r.requested_at)} sub={r.requested_by_name ?? ''} /></TD>
                      <TD w={110}><StatusPill domain="cnRequest" value={r.request_status} /></TD>
                      <TD grow>
                        {r.request_status === 'REQUESTED' ? (
                          <div className="flex gap-[8px]">
                            <Button kind="secondary" onClick={() => setDecline(r)}>Decline</Button>
                            <Button busy={m.isPending} onClick={() => m.mutate(() => supportApi.fulfil(r.id), { onSuccess: () => toast({ title: 'Credit note issued', body: `${r.invoice_number} is cancelled.` }) })}>Issue credit note</Button>
                          </div>
                        ) : r.credit_note_id ? <Link to={`/f/credit-notes/${r.credit_note_id}`} className="text-[14px] text-fg underline">{r.credit_note_number}</Link>
                          : <span className="truncate text-[12px] leading-[16px] text-fg-2">{r.decline_reason}</span>}
                      </TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      <ReasonDrawer open={!!decline} onClose={() => setDecline(null)} title="Decline credit-note request" subtitle={decline?.case_number} submitLabel="Decline" danger
        busy={m.isPending} error={m.error} run={(reason) => m.mutateAsync(() => supportApi.decline(decline!.id, reason)).then(() => toast({ title: 'Request declined' }))}>
        <InlineAlert tone="neutral" title="The case decision can then be replaced">Purchase sees the reason on the case.</InlineAlert>
      </ReasonDrawer>
    </>
  );
}
