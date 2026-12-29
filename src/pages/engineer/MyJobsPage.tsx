// E1 · My jobs (Figma 15:9 success · 15:97 loading · 15:131 empty · 15:165 error).
// The list is GET /my-jobs (G1): every job whose CURRENT assignment is me, including ones awaiting my custody
// acknowledgement, with JIN / unit / equipment context (one request, no per-job reads). Order = the server's `sort` (Sort
// control, default newest first; priority options because jobs have a priority), never re-sorted in the browser. Closed /
// cancelled jobs are dropped. The "Open a job" box still opens a pasted link or ID.
import { TaskInbox } from '../../ui/desktop/TaskInbox';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { IconBriefcase, IconExternalLink } from '@tabler/icons-react';
import { api } from '../../api/endpoints';
import type { components } from '../../api/schema';
import { Button, cx, EmptyState, ErrorState, LoadingList, PriorityFlag, StatusBadge } from '../../ui/primitives';
import { JobCardMobile, MobilePage } from '../../ui/mobile';
import { qk } from './data';
import { ReturnsEntryCard } from './returns/ReturnsEntryCard';
import { useNavCounts } from '../../api/notifications';
import { useSeenOnOpen } from '../../layout/DesktopShell';
import { WarrantyEntryCard } from './warranty/WarrantyPages';
import { useSortControl } from '../../ui/desktop/listSort';

type MyJob = components['schemas']['MyJobRow'];
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Figma chips are All / Inspection / Repair / On hold. JobDetail.status has no repair value
// (BR-07 never changes service_jobs.status), so "Repair" can't be filtered from the API — omitted.
type Filter = 'ALL' | 'INSPECTION' | 'ON_HOLD';
const FILTERS: { key: Filter; label: string; match: (j: MyJob) => boolean }[] = [
  { key: 'ALL', label: 'All', match: () => true },
  { key: 'INSPECTION', label: 'Inspection', match: (j) => j.status === 'INSPECTION' },
  { key: 'ON_HOLD', label: 'On hold', match: (j) => j.status === 'ON_HOLD' },
];

export function MyJobsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [manual, setManual] = useState('');
  const [manualErr, setManualErr] = useState<string | null>(null);

  const sortC = useSortControl('engineer.my-jobs', { priority: true });
  const q = useQuery({ queryKey: [...qk.myJobs, sortC.sort], queryFn: () => api.myJobs({ sort: sortC.sort }) });
  // P4: opening My jobs clears its "new jobs / parts to acknowledge" badge (engineer app has no top nav).
  useSeenOnOpen('/jobs', useNavCounts().data);
  const hardError = q.error;
  const loading = q.isPending;
  // Server order (sort param) kept as is: filtering only, no client re-sort.
  const mine = (q.data ?? []).filter((j) => j.status !== 'CLOSED' && j.status !== 'CANCELLED');
  const shown = mine.filter(FILTERS.find((f) => f.key === filter)!.match);

  function openManual(e: FormEvent) {
    e.preventDefault();
    const id = UUID.exec(manual)?.[0];
    if (!id) { setManualErr('Paste the job link or job ID Purchase sent you.'); return; }
    setManualErr(null);
    navigate(`/jobs/${id.toLowerCase()}`);
  }

  const retry = () => { void q.refetch(); };

  return (
    <MobilePage title="My jobs">
      <TaskInbox title="Waiting for you" />
      <ReturnsEntryCard />
      <WarrantyEntryCard />
      {hardError ? (
        <ErrorState title="Couldn't load your jobs" onRetry={retry} />
      ) : loading ? (
        <LoadingList />
      ) : (
        <>
          {mine.length > 0 && (
            <>
              <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Filter jobs">
                {FILTERS.map((f) => {
                  const n = mine.filter(f.match).length;
                  const on = f.key === filter;
                  return (
                    <button
                      key={f.key}
                      role="tab"
                      aria-selected={on}
                      type="button"
                      onClick={() => setFilter(f.key)}
                      className={cx('h-10 shrink-0 rounded-full border px-3.5 text-sm font-medium',
                        on ? 'border-inverse bg-inverse text-fg-inverse' : 'border-line bg-surface text-fg hover:border-line-strong')}
                    >
                      {f.key === 'ALL' ? `All · ${n}` : f.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex w-full items-center justify-end">{sortC.control}</div>
            </>
          )}

          {mine.length === 0 ? (
            <EmptyState icon={<IconBriefcase size={28} />} title="No jobs assigned to you">
              When Purchase assigns you a unit, it appears here.
            </EmptyState>
          ) : shown.length === 0 ? (
            <p className="py-6 text-center text-base text-fg-2">No jobs in this filter.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((j) => <li key={j.id}><JobRow job={j} /></li>)}
            </ul>
          )}

          <form onSubmit={openManual} className="mt-2 flex flex-col gap-2 rounded-[10px] border border-line bg-surface p-4">
            <label htmlFor="open-job" className="text-base font-medium leading-6">Open a job</label>
            <div className="flex gap-2">
              <input
                id="open-job"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="Paste job link or ID"
                className="h-12 min-w-0 flex-1 rounded-xl border border-line-strong px-3 text-base focus:border-line-focus focus:outline-none"
              />
              <Button type="submit" kind="secondary" icon={<IconExternalLink size={20} />}>Open</Button>
            </div>
            {manualErr && <p className="text-sm text-st-blocked-fg">{manualErr}</p>}
          </form>
        </>
      )}
    </MobilePage>
  );
}

function JobRow({ job }: { job: MyJob }) {
  const equipment = job.assembly_name || [job.observed_make, job.observed_model].filter(Boolean).join(' · ') || 'Equipment';
  return (
    <JobCardMobile
      to={`/jobs/${job.id}`}
      jobNumber={job.job_number}
      priority={<PriorityFlag priority={job.priority} />}
      equipment={equipment}
      parent={`From ${job.jin_number} · unit ${job.unit_number} of ${job.units_in_group}`}
      status={<StatusBadge domain="job" value={job.status} />}
    />
  );
}
