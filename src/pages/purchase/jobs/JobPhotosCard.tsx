// Every photo on the job (12 Dec 2026): GET /jobs/:id/photos = unit photos taken at verification, the engineer's custody,
// inspection (all report versions) and repair photos. Server list + authed thumbnails (click = full size), so Purchase and
// Management see what the engineer photographed on site, from any device. Read-only here.
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../api/endpoints';
import { ErrorState, errorBody } from '../../../ui/desktop/States';
import { EvidenceThumb } from '../../../ui/desktop/Evidence';
import { formatDayTime } from '../../../lib/format';

const STAGES: { key: string; label: string }[] = [
  { key: 'UNIT', label: 'At intake (verification)' },
  { key: 'CUSTODY', label: 'Engineer custody' },
  { key: 'INSPECTION', label: 'Inspection' },
  { key: 'REPAIR', label: 'Repair' },
];

export function JobPhotosCard({ jobId }: { jobId: string }) {
  const q = useQuery({ queryKey: ['job', jobId, 'photos'], queryFn: () => api.jobPhotos(jobId) });
  const rows = q.data ?? [];
  return (
    <section className="glass-strong flex w-full flex-col items-start gap-[16px] overflow-clip rounded-[24px] p-[24px]" aria-label="Photos">
      <div className="flex w-full items-center gap-[10px]">
        <h2 className="min-w-0 flex-1 text-[18px] font-semibold leading-[24px] text-fg">Photos</h2>
        {q.data && <span className="text-[12px] leading-[16px] text-fg-2">{rows.length} on this job</span>}
      </div>
      {q.isError ? (
        <ErrorState title="Couldn't load the photos" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
      ) : q.isPending ? (
        <p className="text-[14px] leading-[20px] text-fg-2">Loading photos…</p>
      ) : rows.length === 0 ? (
        <p className="text-[14px] leading-[20px] text-fg-2">No photos yet.</p>
      ) : (
        STAGES.map(({ key, label }) => {
          const list = rows.filter((r) => r.stage === key);
          if (!list.length) return null;
          return (
            <div key={key} className="flex w-full flex-col gap-[8px]">
              <p className="text-[12px] font-medium leading-[16px] text-fg-2">{label}</p>
              <ul className="flex flex-wrap gap-[8px]">
                {list.map((p) => (
                  <li key={p.id} title={`${p.file_name} · ${p.uploaded_by_name ?? ''} · ${formatDayTime(p.uploaded_at)}`}>
                    <EvidenceThumb fileUri={p.file_uri} name={p.file_name} size={88} />
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      )}
    </section>
  );
}
