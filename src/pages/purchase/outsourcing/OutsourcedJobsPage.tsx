// "Outsourced" sub-tab of Jobs (/p/jobs/outsourced; Management read-only at /mg/jobs/outsourced) — backend 052.
// Every job sent to an external vendor with its stage (to ship · sent · in progress · received back · cancelled), overdue flag,
// vendor, challan and (Purchase only) the agreed / invoiced external cost. A row opens the job's "External vendor" tab
// (Management: the job's read-only overview). The sub-tab badge = to ship + at the vendor + vendor invoice to record.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconTruckDelivery } from '@tabler/icons-react';
import {
  EmptyState, ErrorState, PageContent, PageHeader, Pagination, SearchField, SkeletonRows, StateCard, TD, TH, THead, TR, Tab, TabBar,
  TabLink, TableCard, ToolbarCard, errorBody,
} from '../../../ui/desktop';
import { useMe } from '../../../auth/AuthProvider';
import { deskBase } from '../../../auth/access';
import { formatDate, formatPaise } from '../../../lib/format';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import { OUTSOURCE_LABEL, useOutsourcings, type OutsourceStatus } from './api';
import { OutsourceBadge } from './OutsourcingTab';

type View = 'OPEN' | OutsourceStatus | 'OVERDUE' | 'ALL';
const VIEWS: { key: View; label: string }[] = [
  { key: 'OPEN', label: 'Open' }, { key: 'PLANNED', label: OUTSOURCE_LABEL.PLANNED }, { key: 'SENT', label: OUTSOURCE_LABEL.SENT },
  { key: 'IN_PROGRESS', label: OUTSOURCE_LABEL.IN_PROGRESS }, { key: 'OVERDUE', label: 'Overdue' },
  { key: 'RECEIVED_BACK', label: OUTSOURCE_LABEL.RECEIVED_BACK }, { key: 'CANCELLED', label: OUTSOURCE_LABEL.CANCELLED }, { key: 'ALL', label: 'All' },
];
const PAGE_SIZE = 20;
const GAP = 12;

/** Jobs page view switch: "All jobs" (the J0 list) · "Outsourced". */
export function JobsViewTabs() {
  const base = deskBase(useMe().role);
  return (
    <TabBar shadow label="Jobs sections">
      <TabLink to={`${base}/jobs`} end label="All jobs" />
      <TabLink to={`${base}/jobs/outsourced`} label="Outsourced" />
    </TabBar>
  );
}

export function OutsourcedJobsPage() {
  const me = useMe();
  const base = deskBase(me.role);
  const nav = useNavigate();
  const [view, setView] = useState<View>('OPEN');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebouncedValue(search.trim());
  const status = view === 'OPEN' ? 'PLANNED,SENT,IN_PROGRESS' : view === 'ALL' || view === 'OVERDUE' ? undefined : view;
  const list = useOutsourcings({ page, page_size: PAGE_SIZE, ...(status ? { status } : {}), ...(view === 'OVERDUE' ? { overdue: true } : {}), ...(q ? { search: q } : {}) });
  const d = list.data;
  const counts = d?.counts_by_status;
  const countOf = (k: View) => !counts ? null : k === 'OPEN' ? counts.PLANNED + counts.SENT + counts.IN_PROGRESS
    : k === 'ALL' ? counts.PLANNED + counts.SENT + counts.IN_PROGRESS + counts.RECEIVED_BACK + counts.CANCELLED : counts[k];
  const money = d?.money_visible ?? me.role === 'PURCHASE';
  const pages = Math.max(1, Math.ceil((d?.total ?? 0) / PAGE_SIZE));

  return (
    <>
      <PageHeader title="Jobs" meta={me.role === 'PURCHASE' ? 'Sent to external vendors' : 'Sent to external vendors · view only'} />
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
        </ToolbarCard>
        <TableCard fill>
          {list.isError ? (
            <StateCard><ErrorState title="Couldn't load outsourced jobs" body={errorBody(list.error)} onRetry={() => list.refetch()} retrying={list.isFetching} /></StateCard>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={140}>Job</TH><TH grow>Customer · equipment</TH><TH w={200}>Vendor</TH><TH w={170}>Stage</TH>
                <TH w={120}>Expected back</TH><TH w={170}>Challan</TH>{money && <TH w={120} align="right">External cost</TH>}
              </THead>
              {list.isPending ? <SkeletonRows rows={6} /> : d && d.rows.length === 0 ? (
                <EmptyState icon={IconTruckDelivery} title="No outsourced jobs here"
                  body={me.role === 'PURCHASE' ? 'Send a job from its "External vendor" tab when in-house workload is exceeded.' : 'Jobs Purchase sends to external vendors appear here.'} />
              ) : d?.rows.map((r) => (
                <TR key={r.id} gap={GAP} onClick={() => nav(me.role === 'PURCHASE' ? `${base}/jobs/${r.job_id}/outsourcing` : `${base}/jobs/${r.job_id}/overview`)}>
                  <TD w={140} kind="id">{r.job_number}</TD>
                  <TD grow kind="text">{[r.customer_name, r.assembly_name, r.serial_number].filter(Boolean).join(' · ')}</TD>
                  <TD w={200} kind="text">{r.vendor_name}</TD>
                  <TD w={170}><OutsourceBadge row={r} /></TD>
                  <TD w={120} kind="small">{formatDate(r.expected_return_date)}</TD>
                  <TD w={170} kind="id">{r.challan_number ?? '—'}</TD>
                  {money && <TD w={120} kind="number" align="right">{formatPaise(r.external_cost_paise ?? r.agreed_cost_paise)}</TD>}
                </TR>
              ))}
              <Pagination page={page} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
    </>
  );
}
