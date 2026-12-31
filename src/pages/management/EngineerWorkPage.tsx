// Management · Jobs › Engineer work (/mg/jobs/engineer-work) — client feedback 31 Dec 2026 (backend 062).
// How many jobs were completed by INTERNAL vs EXTERNAL engineers in a date range, per engineer, with the jobs behind the counts.
//   GET /management/engineer-work?from=&to=  (MANAGEMENT; company from the token; dates in the company timezone, inclusive)
// One count per job (the server's `basis`): external = received back from an external engineer (or a vendor with no named
// engineer); internal = every other job tested + handed off by an internal engineer (first handoff).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { IconUsers } from '@tabler/icons-react';
import {
  Badge, DateField, EmptyState, ErrorState, GlassCard, PageContent, PageHeader, SkeletonRows, StateCard, TD, TH, THead, TR,
  TableCard, ToolbarCard, errorBody,
} from '../../ui/desktop';
import { http } from '../../api/http';
import type { S } from '../../api/types';
import { formatDayTime } from '../../lib/format';
import { todayIst } from '../../ui/dateBounds';
import { JobsViewTabs } from '../purchase/outsourcing/OutsourcedJobsPage';

export type EngineerWork = S<'EngineerWorkSummary'>;
const monthStart = (today: string) => `${today.slice(0, 8)}01`;

export const useEngineerWork = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: ['management', 'engineer-work', from, to] as const,
    queryFn: () => http.get<EngineerWork>('/management/engineer-work', { params: { from, to } }).then((r) => r.data),
    enabled: enabled && !!from && !!to && from <= to,
    placeholderData: keepPreviousData,
  });

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: 'brand' | 'neutral' }) {
  return (
    <GlassCard strong radius="rounded-[16px]" className="flex min-w-[180px] flex-1 flex-col gap-[4px] p-[16px]">
      <span className="text-[12px] font-semibold leading-[16px] tracking-[0.24px] text-fg-2">{label}</span>
      <span className={tone === 'brand' ? 'text-[28px] font-semibold leading-[34px] text-brand-text' : 'text-[28px] font-semibold leading-[34px] text-fg'}>{value}</span>
    </GlassCard>
  );
}

export function EngineerWorkPage() {
  const nav = useNavigate();
  const today = todayIst();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(today);
  const bad = !!from && !!to && from > to;
  const q = useEngineerWork(from, to, !bad);
  const d = q.data;
  return (
    <>
      <PageHeader title="Jobs" meta="Work done by internal vs external engineers · view only" />
      <PageContent>
        <JobsViewTabs />
        <ToolbarCard className="pl-[20px]">
          <p className="shrink-0 whitespace-nowrap text-[14px] leading-[20px] text-fg-2">Completed jobs in the period</p>
          <div className="flex-1" />
          <DateField label="From" value={from} onChange={(e) => setFrom(e.target.value)} className="w-[180px]" />
          <DateField label="To" value={to} onChange={(e) => setTo(e.target.value)} className="w-[180px]" error={bad ? 'To must be on or after From.' : undefined} />
        </ToolbarCard>
        {q.isError && !d ? (
          <StateCard><ErrorState title="Couldn't load engineer work" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard>
        ) : (
          <>
            <div className="flex w-full flex-wrap gap-[16px]" data-testid="engineer-work-totals" aria-busy={q.isFetching}>
              <Stat label="INTERNAL ENGINEERS" value={d ? d.totals.internal : '…'} tone="brand" />
              <Stat label="EXTERNAL ENGINEERS" value={d ? d.totals.external : '…'} />
              <Stat label="ALL COMPLETED JOBS" value={d ? d.totals.all : '…'} />
            </div>
            {d && <p className="text-[12px] leading-[16px] text-fg-2">{d.basis}</p>}
            <TableCard>
              <THead gap={12}>
                <TH w={110}>Type</TH><TH grow>Engineer</TH><TH w={150}>Code</TH><TH w={220}>Vendor</TH><TH w={130} align="right">Completed jobs</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={5} /> : d && d.rows.length === 0 ? (
                <EmptyState icon={IconUsers} title="No engineers yet" body="Internal engineers and external engineers appear here." />
              ) : d?.rows.map((r) => (
                <TR key={`${r.kind}:${r.engineer_id ?? r.engineer_name}`} gap={12} data-testid={`engineer-work-row-${r.kind}`}>
                  <TD w={110}><Badge tone={r.kind === 'INTERNAL' ? 'progress' : 'neutral'} label={r.kind === 'INTERNAL' ? 'Internal' : 'External'} /></TD>
                  <TD grow kind="text">{r.engineer_name}{r.is_active ? '' : ' (inactive)'}</TD>
                  <TD w={150} kind="id">{r.engineer_code ?? '—'}</TD>
                  <TD w={220} kind="text">{r.vendor_name ?? (r.kind === 'INTERNAL' ? 'Brightech' : '—')}</TD>
                  <TD w={130} kind="number" align="right">{r.completed_jobs}</TD>
                </TR>
              ))}
            </TableCard>
            <TableCard>
              <THead gap={12}>
                <TH w={150}>Job</TH><TH grow>Customer</TH><TH w={110}>Type</TH><TH w={220}>Engineer</TH><TH w={170}>Completed</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={4} /> : d && d.jobs.length === 0 ? (
                <EmptyState icon={IconUsers} title="No completed jobs in this period" body="Pick another date range." />
              ) : d?.jobs.map((j) => (
                <TR key={j.job_id} gap={12} onClick={() => nav(`/mg/jobs/${j.job_id}/overview`)}>
                  <TD w={150} kind="id">{j.job_number}</TD>
                  <TD grow kind="text">{j.customer_name ?? '—'}</TD>
                  <TD w={110}><Badge tone={j.kind === 'INTERNAL' ? 'progress' : 'neutral'} label={j.kind === 'INTERNAL' ? 'Internal' : 'External'} /></TD>
                  <TD w={220} kind="text">{j.engineer_name}</TD>
                  <TD w={170} kind="small">{formatDayTime(j.completed_at)}</TD>
                </TR>
              ))}
              {d?.jobs_truncated && <p className="pt-[12px] text-[12px] leading-[16px] text-fg-2">Showing the newest 500 jobs; the counts above cover the whole period.</p>}
            </TableCard>
          </>
        )}
      </PageContent>
    </>
  );
}
