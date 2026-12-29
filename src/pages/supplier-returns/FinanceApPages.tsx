// BR-13 · Finance "Supplier AP" pill (kit build). Tabs: AP requests · Supplier invoices · Supplier returns.
// - AP requests (/f/supplier-ap): GET /supplier-ap-requests?status — REQUESTED first; "Verify & post" opens the posting
//   drawer (configured AP officer = company_policy_config.supplier_refund_authority_role from GET /company-config; unset or
//   another role = BLOCKED strip, the button is hidden).
// - Supplier invoices (/f/supplier-ap/invoices): GET /supplier-invoices — every original supplier invoice with credited /
//   refunded totals. Registration happens on a supplier return case (the PO comes from the case: Finance has no PO list).
// Both are plain (unpaged) arrays from the API, ordered by the server's `sort` (Sort control); client-side paging as the kit
// Pagination note says (never re-sorted here).
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IconCash, IconFileInvoice } from '@tabler/icons-react';
import { useMe } from '../../auth/AuthProvider';
import { formatDate, formatDayTime, formatPaise } from '../../lib/format';
import {
  Button, EmptyState, ErrorState, FilterMenu, PageContent, PageHeader, Pagination, SkeletonRows, StatusPill, TableCard, TD, TH, THead,
  ToolbarCard, ToolbarSpacer, TR, errorBody, paginate, type FilterOption,
} from '../../ui/desktop';
import { Blocked, FinanceApTabs } from '../returns/ui';
import { useApRequests, useCompanyConfig, useSupplierInvoices, type ApInboxRow } from './api';
import { ApPostDrawer } from './SupplierDrawers';
import { useSortControl } from '../../ui/desktop/listSort';
import { SupplierRefsCell } from '../../ui/references';

const GAP = 12;
const PAGE = 25;

export function ApRequestsPage() {
  const me = useMe();
  const [status, setStatus] = useState<'REQUESTED' | 'POSTED' | 'ALL'>('REQUESTED');
  const [page, setPage] = useState(1);
  const [post, setPost] = useState<ApInboxRow | null>(null);
  const sortC = useSortControl('finance.supplier-ap-requests', { onChange: () => setPage(1) });
  const q = useApRequests({ status: status === 'ALL' ? undefined : status, sort: sortC.sort });
  const cfg = useCompanyConfig();
  const apRole = cfg.data?.policy?.supplier_refund_authority_role ?? null;
  const canPost = !!apRole && apRole === me.role;
  // Deep link from the "Supplier AP request to post" alert (051): ?request=<id> opens its post drawer (if this role may post).
  const [params, setParams] = useSearchParams();
  const linked = params.get('request');
  useEffect(() => {
    if (!linked || !q.data || !cfg.isSuccess) return;
    const row = q.data.find((r) => r.id === linked);
    if (row && canPost && !row.posting) setPost(row);
    setParams((p) => { const n = new URLSearchParams(p); n.delete('request'); return n; }, { replace: true });
  }, [linked, q.data, cfg.isSuccess, canPost, setParams]);
  const opts: FilterOption<'REQUESTED' | 'POSTED' | 'ALL'>[] = [{ value: 'ALL', label: 'All' }, { value: 'REQUESTED', label: 'To post' }, { value: 'POSTED', label: 'Posted' }];
  const pg = paginate(q.data ?? [], page, PAGE);
  const W = { srn: 140, supplier: 210, kind: 140, invoice: 150, amount: 130, requested: 130, status: 110 };

  return (
    <>
      <PageHeader title="Supplier AP" meta="Vendor credits and supplier refunds requested by Purchase on supplier returns" />
      <PageContent>
        <FinanceApTabs />
        {cfg.isSuccess && !apRole && <Blocked title="AP posting is BLOCKED">No supplier_refund_authority_role (AP officer) is configured for this company (CLIENT-UNCONFIRMED). A System admin sets it in Settings → Authorisers.</Blocked>}
        {cfg.isSuccess && apRole && !canPost && <Blocked title={`Only the ${apRole.toLowerCase()} AP officer posts`}>You can read the requests; posting is refused for your role.</Blocked>}
        <ToolbarCard>
          <FilterMenu label="Status" value={status} options={opts} allValue="ALL" onChange={(v) => { setStatus(v); setPage(1); }} />
          <ToolbarSpacer />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center"><ErrorState title="Couldn't load AP requests" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></div>
          ) : !q.isPending && pg.rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconCash} title={status === 'REQUESTED' ? 'Nothing to post' : 'No AP requests'} body="Purchase requests a vendor credit or supplier refund from a supplier return remedy; it lands here." />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={W.srn}>SRN</TH><TH w={W.supplier}>Supplier</TH><TH w={W.kind}>Kind</TH><TH w={W.invoice}>Supplier invoice</TH>
                <TH w={W.amount} align="right">Amount</TH><TH w={W.requested}>Requested</TH><TH w={W.status}>Status</TH><TH grow> </TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={6} widths={[100, 170, 100, 110, 90, 100, 80, 120]} /> : pg.rows.map((r) => (
                <TR key={r.id} gap={GAP}>
                  <TD w={W.srn}><Link className="truncate font-mono text-[13px] font-medium leading-[18px] text-fg hover:underline" to={`/f/supplier-ap/returns/${r.case_id}`}>{r.case_number ?? 'Case'}</Link></TD>
                  <TD w={W.supplier}><SupplierRefsCell name={r.supplier_name_snapshot} po={r.po_number} reference={r.po_supplier_reference} quoteRefs={r.po_supplier_quote_refs} /></TD>
                  <TD w={W.kind} kind="text">{r.request_kind === 'SUPPLIER_REFUND' ? 'Supplier refund' : 'Vendor credit'}</TD>
                  <TD w={W.invoice} kind="id">{r.supplier_invoice_number}</TD>
                  <TD w={W.amount} kind="number" align="right">{formatPaise(r.amount_paise)}</TD>
                  <TD w={W.requested}>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate whitespace-nowrap text-[14px] leading-[20px] text-fg-2">{formatDayTime(r.requested_at)}</span>
                      <span className="truncate whitespace-nowrap text-[12px] leading-[16px] text-fg-2">{r.requested_by_name ?? '—'}</span>
                    </div>
                  </TD>
                  <TD w={W.status}><StatusPill domain="supplierAp" value={r.status} /></TD>
                  <TD grow align="right">
                    {r.posting ? <span className="truncate text-[12px] leading-[16px] text-fg-2">{formatDate(r.posting.posted_on)} · {r.posting.external_ap_document_ref}{r.posted_by_name ? ` · ${r.posted_by_name}` : ''}</span>
                      : canPost && <Button kind="secondary" onClick={() => setPost(r)}>Verify & post</Button>}
                  </TD>
                </TR>
              ))}
              <Pagination page={pg.page} pages={pg.pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      <ApPostDrawer open={!!post} onClose={() => setPost(null)} req={post} />
    </>
  );
}

export function SupplierInvoicesPage() {
  const [page, setPage] = useState(1);
  const sortC = useSortControl('finance.supplier-invoices', { onChange: () => setPage(1) });
  const q = useSupplierInvoices(undefined, true, sortC.sort);
  const pg = paginate(q.data ?? [], page, PAGE);
  const W = { no: 150, date: 110, po: 140, supplier: 210, total: 120, paid: 120, credited: 120, refunded: 120 };
  return (
    <>
      <PageHeader title="Supplier AP" meta="Original supplier invoices (Finance-entered) · caps for vendor credits and supplier refunds" />
      <PageContent>
        <FinanceApTabs />
        <div className="flex w-full items-center justify-end">{sortC.control}</div>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center"><ErrorState title="Couldn't load supplier invoices" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></div>
          ) : !q.isPending && pg.rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconFileInvoice} title="No supplier invoices registered"
                body={<>Register the original invoice from a supplier return case (<Link className="underline" to="/f/supplier-ap/returns">Supplier returns</Link>) — the PO comes from the case.</>} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={W.no}>Invoice</TH><TH w={W.date}>Date</TH><TH w={W.po}>PO</TH><TH w={W.supplier}>Supplier</TH>
                <TH w={W.total} align="right">Total</TH><TH w={W.paid} align="right">Paid</TH><TH w={W.credited} align="right">Credited</TH><TH grow align="right">Refunded</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={6} widths={[110, 80, 110, 170, 90, 90, 90, 90]} /> : pg.rows.map((i) => (
                <TR key={i.id} gap={GAP}>
                  <TD w={W.no}>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate whitespace-nowrap font-mono text-[13px] font-medium leading-[18px] text-fg">{i.supplier_invoice_number}</span>
                      <span className="truncate whitespace-nowrap text-[12px] leading-[16px] text-fg-2">by {i.registered_by_name ?? '—'}</span>
                    </div>
                  </TD>
                  <TD w={W.date} kind="text">{formatDate(i.invoice_date)}</TD>
                  <TD w={W.po} kind="id">{i.po_number}</TD>
                  <TD w={W.supplier}><SupplierRefsCell name={i.supplier_name_snapshot} reference={i.po_supplier_reference} quoteRefs={i.po_supplier_quote_refs} /></TD>
                  <TD w={W.total} kind="number" align="right">{formatPaise(i.total_paise)}</TD>
                  <TD w={W.paid} kind="number" align="right">{formatPaise(i.paid_paise)}</TD>
                  <TD w={W.credited} kind="number" align="right">{formatPaise(i.credited_paise)}</TD>
                  <TD grow kind="number" align="right">{formatPaise(i.refunded_paise)}</TD>
                </TR>
              ))}
              <Pagination page={pg.page} pages={pg.pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
    </>
  );
}
