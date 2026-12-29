// F · Repair invoices (BR-08, FINANCE; kit build, no Figma frames).
//   /f/repair-invoices            To invoice: dispatched batches with jobs not yet invoiced or waived (GET /repair-invoice-queue).
//                                 Row -> preview + issue for that batch (all jobs on one invoice come from ONE dispatch).
//   /f/repair-invoices/register   Invoice register (GET /invoice-register): repair + product invoices / cash bills, balance, overdue.
import { useMemo, useState } from 'react';
import { IconFileInvoice } from '@tabler/icons-react';
import { formatDate, formatPaise } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  Badge, EmptyState, ErrorState, FilterMenu, PageContent, PageHeader, Pagination, SearchField, SkeletonRows, StatusPill, TableCard,
  TD, TH, THead, ToolbarCard, ToolbarSpacer, TR, errorBody, type FilterOption,
} from '../../ui/desktop';
import { INVOICE_STATUSES, invoiceHref, nice, useInvoiceQueue, useInvoiceRegister, type InvoiceStatus } from './api';
import { RepairInvoiceTabs, Two } from './ui';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const GAP = 12;

export function RepairInvoiceQueuePage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebouncedValue(search.trim(), 300);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('billing.repair-invoice-queue', { onChange: () => setPage(1) });
  const q = useInvoiceQueue({ page, page_size: PAGE_SIZE, sort: sortC.sort, search: term || undefined });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  return (
    <>
      <PageHeader title="Repair invoices" meta="Invoice dispatched repair jobs. One invoice per dispatch batch." />
      <PageContent>
        <RepairInvoiceTabs />
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Challan, job, customer" />
          <ToolbarSpacer />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load the queue" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconFileInvoice} title={term ? 'Nothing matches' : 'Nothing to invoice'}
                body={term ? 'Clear the search.' : 'Dispatched repair jobs appear here until they are invoiced or waived.'} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={200}>Challan</TH><TH w={230}>Customer</TH><TH w={110}>Dispatched</TH><TH w={110}>Delivered</TH>
                <TH w={110} align="right">To invoice</TH><TH w={130}>Bill as</TH><TH grow>Jobs</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={6} widths={[150, 170, 80, 80, 60, 100, 200]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.batch_id} gap={GAP} to={`/f/repair-invoices/new/${r.batch_id}`}>
                      <TD w={200} kind="id">{r.challan_number}</TD>
                      <TD w={230}><Two main={r.customer_name} sub={`${r.customer_code} · ${r.customer_credit_days} days credit`} /></TD>
                      <TD w={110} kind="text">{r.dispatch_date ? formatDate(r.dispatch_date) : '—'}</TD>
                      <TD w={110} kind="text">{r.delivered_on ? formatDate(r.delivered_on) : 'Not yet'}</TD>
                      <TD w={110} kind="number" align="right">{r.jobs_to_invoice} / {r.jobs_count}</TD>
                      <TD w={130}><Badge tone="neutral" label={r.suggested_bill_kind === 'CASH_BILL' ? 'Cash bill' : 'Tax invoice'} /></TD>
                      <TD grow kind="small">{r.jobs.filter((j) => !j.invoice_id && !j.waived).map((j) => j.job_number).join(', ')}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
    </>
  );
}

type Open = 'ALL' | 'OPEN' | 'SETTLED';
const OPEN_OPTIONS: FilterOption<Open>[] = [{ value: 'ALL', label: 'All' }, { value: 'OPEN', label: 'Balance due' }, { value: 'SETTLED', label: 'No balance' }];
type Kind = 'ALL' | 'REPAIR' | 'PRODUCT_SALES';
const KIND_OPTIONS: FilterOption<Kind>[] = [{ value: 'ALL', label: 'All' }, { value: 'REPAIR', label: 'Repair' }, { value: 'PRODUCT_SALES', label: 'Product sales' }];


export function InvoiceRegisterPage() {
  const [status, setStatus] = useState<InvoiceStatus | 'ALL'>('ALL');
  const [open, setOpen] = useState<Open>('ALL');
  const [kind, setKind] = useState<Kind>('REPAIR');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebouncedValue(search.trim(), 300);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('billing.invoice-register', { onChange: () => setPage(1) });
  const q = useInvoiceRegister({
    page, page_size: PAGE_SIZE, sort: sortC.sort, search: term || undefined, status: status === 'ALL' ? undefined : status,
    invoice_type: kind === 'ALL' ? undefined : kind, open: open === 'ALL' ? undefined : open === 'OPEN' ? 'true' : 'false',
  });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const counts = q.data?.counts_by_status;
  const statusOpts = useMemo<FilterOption<InvoiceStatus | 'ALL'>[]>(() => [
    { value: 'ALL', label: 'All' }, ...INVOICE_STATUSES.map((s) => ({ value: s, label: counts ? `${nice(s)} · ${counts[s]}` : nice(s) })),
  ], [counts]);
  const filtered = !!term || status !== 'ALL' || open !== 'ALL' || kind !== 'REPAIR';
  return (
    <>
      <PageHeader title="Repair invoices" meta="Every issued invoice and cash bill, with what is still due" />
      <PageContent>
        <RepairInvoiceTabs />
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Invoice, customer, job, challan, order" />
          <ToolbarSpacer />
          <FilterMenu label="Type" value={kind} options={KIND_OPTIONS} allValue="ALL" onChange={(v) => { setKind(v); setPage(1); }} />
          <FilterMenu label="Balance" value={open} options={OPEN_OPTIONS} allValue="ALL" onChange={(v) => { setOpen(v); setPage(1); }} />
          <FilterMenu label="Status" value={status} options={statusOpts} allValue="ALL" align="end" onChange={(v) => { setStatus(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load invoices" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconFileInvoice} title={filtered ? 'No invoices match' : 'No invoices yet'} body={filtered ? 'Change the search or filters.' : 'Issued invoices appear here.'} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={190}>Invoice</TH><TH w={220}>Customer</TH><TH w={110}>Date</TH><TH w={120}>Due</TH>
                <TH w={130} align="right">Total</TH><TH w={130} align="right">Balance</TH><TH w={130}>Status</TH><TH grow>Covers</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={8} widths={[150, 170, 80, 80, 90, 90, 90, 180]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP} to={invoiceHref(r.id, r.invoice_type)}>
                      <TD w={190}><Two mono main={r.invoice_number} sub={`${r.invoice_type === 'REPAIR' ? 'Repair' : 'Product sales'}${r.bill_kind === 'CASH_BILL' ? ' · cash bill' : ''}`} /></TD>
                      <TD w={220}><Two main={r.customer_name} sub={r.customer_code} /></TD>
                      <TD w={110} kind="text">{formatDate(r.invoice_date)}</TD>
                      <TD w={120}><Two main={formatDate(r.due_date)} sub={r.overdue ? 'Overdue' : ''} /></TD>
                      <TD w={130} kind="number" align="right">{formatPaise(r.total_paise)}</TD>
                      <TD w={130} kind="number" align="right">{formatPaise(r.balance_paise)}</TD>
                      <TD w={130}><StatusPill domain="invoiceStatus" value={r.invoice_status} /></TD>
                      <TD grow kind="small">{r.sales_order_number ?? (r.job_numbers.join(', ') || '—')}{r.credit_note_number ? ` · credit note ${r.credit_note_number}` : ''}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
    </>
  );
}
