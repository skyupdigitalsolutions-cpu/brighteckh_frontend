// Sales · repair job, read-only (/s/jobs/:id). Client demo 23 Dec 2026 (C2). Kit build, no Figma frame.
// Opened from the "Inspection report submitted (for your information)" alert: Sales watches the job, nothing to approve or do here.
// Shows the job (status, unit, JIN), the customer card and the engineer's latest inspection report with its photos and Purchase's review.
// Data (all open to any role in the company): GET /jobs/:id · GET /inward-receipts/:id · GET /jobs/:id/inspection-report ·
// GET /jobs/:id/photos. No prices, no supplier data.
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../api/endpoints';
import { apiStatus } from '../../../api/http';
import { enumLabel, formatDayTime } from '../../../lib/format';
import {
  CustomerContextCard, ErrorState, GlassCard, PageContent, PageHeader, PriorityChip, StateCard, StatusPill, errorBody,
} from '../../../ui/desktop';
import { PhotoStrip } from '../../../ui/desktop/Evidence';
import { NextStepCard } from '../../../ui/desktop/NextStepCard';

export function SalesJobPage() {
  const { id = '' } = useParams();
  const job = useQuery({ queryKey: ['sales-job', id], queryFn: () => api.job(id), enabled: !!id });
  const jin = useQuery({ queryKey: ['sales-job', id, 'jin'], queryFn: () => api.inwardReceipt(job.data!.inward_id), enabled: !!job.data });
  const report = useQuery({
    queryKey: ['sales-job', id, 'report'], enabled: !!id, retry: false,
    queryFn: async () => { try { return await api.inspectionReport(id); } catch (e) { if (apiStatus(e) === 404) return null; throw e; } },
  });
  const photos = useQuery({ queryKey: ['sales-job', id, 'photos'], queryFn: () => api.jobPhotos(id), enabled: !!id });

  if (job.isPending) return <Shell title="Repair job"><StateCard><p className="text-[14px] text-fg-2">Loading…</p></StateCard></Shell>;
  if (job.isError || !job.data) {
    return <Shell title="Repair job"><ErrorState title="Couldn't load this job" body={errorBody(job.error)} onRetry={() => job.refetch()} retrying={job.isFetching} /></Shell>;
  }
  const j = job.data;
  const unit = jin.data?.equipment_units.find((u) => u.id === j.unit_id);
  const versions = [...(report.data?.versions ?? [])].sort((a, b) => b.version_no - a.version_no);
  const latest = versions[0];
  const review = latest ? report.data?.reviews.find((r) => r.version_id === latest.id) : undefined;
  const inspectionPhotos = (photos.data ?? []).filter((p) => p.stage === 'INSPECTION' && p.media_type === 'PHOTO');
  const unitPhotos = (photos.data ?? []).filter((p) => p.stage === 'UNIT' && p.media_type === 'PHOTO');

  return (
    <Shell
      title={j.job_number}
      meta={`${jin.data?.jin_number ?? ''}${unit ? ` · unit ${unit.unit_number} of ${unit.unit_quantity}` : ''} · received ${formatDayTime(j.created_at)} · view only`}
      action={<div className="flex items-center gap-[8px]"><StatusPill domain="job" value={j.status} /><PriorityChip priority={j.priority} /></div>}
    >
      {/* whose step it is on this job (Sales' own steps: send the quote, record the response, waive) */}
      <NextStepCard kind="JOB" id={j.id} compact />
      <div className="flex w-full items-start gap-[16px]">
        <div className="flex min-w-0 flex-1 flex-col gap-[16px]">
          <Card title="Inspection report">
            {report.isPending ? <p className="text-[14px] text-fg-2">Loading…</p>
              : report.isError ? <p className="text-[14px] text-st-blocked-fg">{errorBody(report.error)}</p>
                : !latest ? <p className="text-[14px] text-fg-2">The engineer hasn't submitted an inspection report yet.</p> : (
                  <>
                    <div className="flex w-full flex-wrap items-center gap-[10px]">
                      <StatusPill domain="inspectionReport" value={report.data!.status} />
                      <span className="text-[13px] leading-[18px] text-fg-2">
                        Version {latest.version_no} · submitted {formatDayTime(latest.submitted_at)} · outcome <b className="font-medium text-fg">{enumLabel(latest.outcome)}</b>
                      </span>
                    </div>
                    <p className="w-full whitespace-pre-wrap text-[14px] leading-[20px] text-fg">{latest.inspection_description}</p>
                    {review && (
                      <p className="text-[13px] leading-[18px] text-fg-2">
                        Purchase {review.review_decision === 'ACCEPT' ? 'accepted' : 'returned'} it {formatDayTime(review.reviewed_at)}{review.review_comment ? `: “${review.review_comment}”` : ''}
                      </p>
                    )}
                    <PhotoStrip photos={inspectionPhotos} empty={<p className="text-[13px] text-fg-2">No inspection photos.</p>} />
                  </>
                )}
          </Card>
          <Card title="Equipment">
            {unit ? (
              <div className="flex w-full flex-col gap-[6px] text-[14px] leading-[20px]">
                <Fact label="Make / model" value={[unit.observed_make, unit.observed_model].filter(Boolean).join(' ') || '—'} />
                <Fact label="Serial no." value={unit.serial_number ?? '—'} />
                <Fact label="Reported fault" value={unit.reported_fault ?? '—'} />
                <Fact label="Condition" value={unit.physical_condition ?? '—'} />
                {/* 057: read live from the inward receipt / customer order; nobody types them again */}
                <Fact label="Customer DC no." value={j.customer_dc_number?.trim() || '—'} />
                <Fact label="Customer PO / job order" value={j.customer_order_ref?.trim() || '—'} />
              </div>
            ) : <p className="text-[14px] text-fg-2">{jin.isPending ? 'Loading…' : '—'}</p>}
            <PhotoStrip photos={unitPhotos} />
          </Card>
        </div>
        <div className="w-[380px] shrink-0">
          {jin.data && <CustomerContextCard customerId={jin.data.customer_id} />}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ title, meta, action, children }: { title: string; meta?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <PageHeader title={title} meta={meta} action={action} back />
      <PageContent className="flex-1 gap-[16px]">{children}</PageContent>
    </>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <GlassCard strong radius="rounded-[24px]" className="flex w-full flex-col items-start gap-[12px] p-[24px]">
      <h2 className="text-[18px] font-semibold leading-[24px] text-fg">{title}</h2>
      {children}
    </GlassCard>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex w-full gap-[12px]">
      <span className="w-[130px] shrink-0 text-fg-2">{label}</span>
      <span className="min-w-0 flex-1 text-fg">{value}</span>
    </div>
  );
}
