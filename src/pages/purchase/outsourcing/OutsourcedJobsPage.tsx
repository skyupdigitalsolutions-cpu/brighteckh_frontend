// Purchase top-nav pill "Outsourced" (/p/outsourced, next to Dispatch) — backend 052; Management read-only at
// /mg/jobs/outsourced (a sub-tab of its Jobs pill, no money).
// Every job sent to an external vendor with its stage (to ship · sent · in progress · received back · cancelled), overdue flag,
// vendor, challan and (Purchase only) the agreed / invoiced external cost. Purchase: each row offers its next step (Ship to
// vendor · Received back · Record invoice) and opens a drawer with every step (?id=<send-out> deep-links it). The pill badge =
// send-outs to ship + at the vendor + vendor invoice to record (GET /notifications/nav-counts leaf /p/outsourced).
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { IconTruckDelivery } from '@tabler/icons-react';
import {
  EmptyState, ErrorState, PageContent, PageHeader, Pagination, PillButton, SearchField, SkeletonRows, StateCard, TD, TH, THead, TR, Tab, TabBar,
  TabLink, TableCard, ToolbarCard, errorBody,
} from '../../../ui/desktop';
import { useMe } from '../../../auth/AuthProvider';
import { formatDate, formatPaise } from '../../../lib/format';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import { OUTSOURCE_LABEL, useOutsourcings, type Outsourcing, type OutsourceStatus } from './api';
import { useSortControl } from '../../../ui/desktop/listSort';
import { OutsourceBadge, OutsourcingDetailDrawer, StepDrawer, nextStep, type Step } from './JobOutsourcing';

type View = 'OPEN' | OutsourceStatus | 'OVERDUE' | 'ALL';
const VIEWS: { key: View; label: string }[] = [
  { key: 'OPEN', label: 'Open' }, { key: 'PLANNED', label: OUTSOURCE_LABEL.PLANNED }, { key: 'SENT', label: OUTSOURCE_LABEL.SENT },
  { key: 'IN_PROGRESS', label: OUTSOURCE_LABEL.IN_PROGRESS }, { key: 'OVERDUE', label: 'Overdue' },
  { key: 'RECEIVED_BACK', label: OUTSOURCE_LABEL.RECEIVED_BACK }, { key: 'CANCELLED', label: OUTSOURCE_LABEL.CANCELLED }, { key: 'ALL', label: 'All' },
];
const PAGE_SIZE = 20;
const GAP = 12;

/** Management Jobs pill: "All jobs" · "Outsourced" · "Engineer work" (Purchase has its own Outsourced pill instead). */
export function JobsViewTabs() {
  if (useMe().role !== 'MANAGEMENT') return null;
  return (
    <TabBar shadow label="Jobs sections">
      <TabLink to="/mg/jobs" end label="All jobs" />
      <TabLink to="/mg/jobs/outsourced" label="Outsourced" />
      <TabLink to="/mg/jobs/engineer-work" label="Engineer work" />
    </TabBar>
  );
}

export function OutsourcedJobsPage() {
  const me = useMe();
  const purchase = me.role === 'PURCHASE';
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const openId = params.get('id');
  const setOpen = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('id', id); else n.delete('id'); return n; }, { replace: true });
  const [view, setView] = useState<View>('OPEN');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [quick, setQuick] = useState<{ row: Outsourcing; step: Step } | null>(null);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('purchase.outsourced', { onChange: () => setPage(1) });
  const q = useDebouncedValue(search.trim());
  const status = view === 'OPEN' ? 'PLANNED,SENT,IN_PROGRESS' : view === 'ALL' || view === 'OVERDUE' ? undefined : view;
  const list = useOutsourcings({ page, page_size: PAGE_SIZE, sort: sortC.sort, ...(status ? { status } : {}), ...(view === 'OVERDUE' ? { overdue: true } : {}), ...(q ? { search: q } : {}) });
  const d = list.data;
  const counts = d?.counts_by_status;
  const countOf = (k: View) => !counts ? null : k === 'OPEN' ? counts.PLANNED + counts.SENT + counts.IN_PROGRESS
    : k === 'ALL' ? counts.PLANNED + counts.SENT + counts.IN_PROGRESS + counts.RECEIVED_BACK + counts.CANCELLED : counts[k];
  const money = d?.money_visible ?? purchase;
  const pages = Math.max(1, Math.ceil((d?.total ?? 0) / PAGE_SIZE));

  return (
    <>
      <PageHeader title={purchase ? 'Outsourced' : 'Jobs'} meta={purchase ? 'Jobs sent to external vendors when in-house workload is exceeded' : 'Sent to external vendors · view only'} />
      <PageContent>
        <JobsViewTabs />
        <TabBar label="Outsourced stage">
          {VIEWS.map((v) => {
            const n = countOf(v.key);
            return <Tab key={v.key} active={view === v.key} onClick={() => { setView(v.key); setPage(1); }} label={n == null ? v.label : `${v.label} · ${n}`} />;
          })}
        </TabBar>
        <ToolbarCard className="pl-[20px]">
          <p className="shrink-0 whitespace-nowrap text-[14px] leading-[20px] text-fg-2">{d ? `${d.total} send-out${d.total === 1 ? '' : 's'}` : 'Loading…'}</p>
          <div className="flex-1" />
          <SearchField placeholder="Job, vendor, customer, challan, serial" value={search} onChange={(v) => { setSearch(v); setPage(1); }} width={320} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {list.isError ? (
            <StateCard><ErrorState title="Couldn't load outsourced jobs" body={errorBody(list.error)} onRetry={() => list.refetch()} retrying={list.isFetching} /></StateCard>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={140}>Job</TH><TH grow>Customer · equipment</TH><TH w={190}>Vendor</TH><TH w={170}>Stage</TH>
                <TH w={110}>Expected back</TH><TH w={170}>Challan</TH>{money && <TH w={110} align="right">External cost</TH>}
                {purchase && <TH w={150} align="right">Next step</TH>}
              </THead>
              {list.isPending ? <SkeletonRows rows={6} /> : d && d.rows.length === 0 ? (
                <EmptyState icon={IconTruckDelivery} title="No outsourced jobs here"
                  body={purchase ? 'Send an authorised job from its page ("Send to external vendor") when in-house workload is exceeded.' : 'Jobs Purchase sends to external vendors appear here.'} />
              ) : d?.rows.map((r) => {
                const next = purchase ? nextStep(r) : null;
                return (
                  <TR key={r.id} gap={GAP} selected={openId === r.id} onClick={() => (purchase ? setOpen(r.id) : nav(`/mg/jobs/${r.job_id}/overview`))}>
                    <TD w={140} kind="id">{r.job_number}</TD>
                    <TD grow kind="text">{[r.customer_name, r.assembly_name, r.serial_number].filter(Boolean).join(' · ')}</TD>
                    <TD w={190} kind="text">{r.vendor_name}</TD>
                    <TD w={170}><OutsourceBadge row={r} /></TD>
                    <TD w={110} kind="small">{formatDate(r.expected_return_date)}</TD>
                    <TD w={170} kind="id">{r.challan_number ?? '—'}</TD>
                    {money && <TD w={110} kind="number" align="right">{formatPaise(r.external_cost_paise ?? r.agreed_cost_paise)}</TD>}
                    {purchase && (
                      <TD w={150} align="right">
                        {next && (
                          <PillButton data-testid={`outsourced-next-${next.step}`}
                            onClick={(e) => { e.stopPropagation(); setQuick({ row: r, step: next.step }); }}>{next.label}</PillButton>
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })}
              <Pagination page={page} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      {purchase && <OutsourcingDetailDrawer id={openId} onClose={() => setOpen(null)} />}
      {quick && <StepDrawer step={quick.step} row={quick.row} jobId={quick.row.job_id} jobNumber={quick.row.job_number} onClose={() => setQuick(null)} />}
    </>
  );
}
