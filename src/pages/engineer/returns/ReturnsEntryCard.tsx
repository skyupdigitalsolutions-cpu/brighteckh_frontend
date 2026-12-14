// Entry to the returns worklist from E1 My jobs (the engineer app has no top nav). Shows the live count from
// GET /engineer/returns; renders nothing while loading, on error, or when nothing is waiting (My jobs stays as drawn).
import { Link } from 'react-router-dom';
import { IconChevronRight, IconReceiptRefund } from '@tabler/icons-react';
import { useEngineerReturns } from './api';
import { useNavCounts } from '../../../api/notifications';

export function ReturnsEntryCard() {
  const q = useEngineerReturns({});
  const fresh = useNavCounts().data?.['/jobs/returns']?.fresh ?? 0;
  const n = q.data ? (q.data.counts_by_kind.BR12_INSPECTION ?? 0) + (q.data.counts_by_kind.BR13_OPINION ?? 0) : 0;
  if (!q.data || n === 0) return null;
  return (
    <Link to="/jobs/returns" className="flex items-center gap-3 rounded-[10px] border border-brand-border bg-brand-subtle px-4 py-3 hover:border-line-strong">
      <IconReceiptRefund size={24} className="shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 text-base font-medium leading-6">
          Returns waiting for you · {n}
          {fresh > 0 && (
            <span data-testid="nav-badge-Returns" className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-st-blocked-fg px-[5px] text-[11px] font-semibold leading-[14px] text-white">
              {fresh > 99 ? '99+' : fresh} new
            </span>
          )}
        </span>
        <span className="text-sm leading-5 text-fg-2">Inspect customer returns · supplier warranty opinions</span>
      </div>
      <IconChevronRight size={24} className="shrink-0 text-fg-muted" />
    </Link>
  );
}
