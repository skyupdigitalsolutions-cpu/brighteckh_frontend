// E-R1 · Returns waiting for the engineer (mobile, kit-built — no Figma frames; same treatment as E1 My jobs).
// GET /engineer/returns (ENGINEER, company-wide — any active engineer may inspect / give an opinion): BR-12 receipt lines in
// quarantine waiting for inspection + BR-13 warranty-defect lines waiting for an opinion, in the server's `sort` order (Sort
// control, default newest first). Chips All / Inspection / Opinion with server counts. Row → the action screen. Four states: loading list · error · empty · rows.
import { useNavCounts } from '../../../api/notifications';
import { useSeenOnOpen } from '../../../layout/DesktopShell';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { IconChevronRight, IconClipboardCheck } from '@tabler/icons-react';
import { formatDayTime, formatQty } from '../../../lib/format';
import { cx, EmptyState, ErrorState, LoadingList, StatusBadge } from '../../../ui/primitives';
import { MobilePage } from '../../../ui/mobile';
import { useEngineerReturns, type WorkKind, type WorkRow } from './api';
import { useSortControl } from '../../../ui/desktop/listSort';

const CHIPS: { key: WorkKind | 'ALL'; label: string }[] = [
  { key: 'ALL', label: 'All' }, { key: 'BR12_INSPECTION', label: 'Customer returns · inspect' }, { key: 'BR13_OPINION', label: 'Supplier returns · opinion' },
];

const workHref = (r: WorkRow) =>
  r.kind === 'BR12_INSPECTION' ? `/jobs/returns/inspect/${r.case_id}/${r.target_id}` : `/jobs/returns/opinion/${r.case_id}/${r.target_id}`;

export function ReturnsWorklistPage() {
  const [kind, setKind] = useState<WorkKind | 'ALL'>('ALL');
  const sortC = useSortControl('engineer.returns');
  const q = useEngineerReturns({ kind: kind === 'ALL' ? undefined : kind, sort: sortC.sort });
  const counts = q.data?.counts_by_kind ?? {};
  const total = (counts.BR12_INSPECTION ?? 0) + (counts.BR13_OPINION ?? 0);
  useSeenOnOpen('/jobs/returns', useNavCounts().data);

  return (
    <MobilePage title="Returns">
      {q.isPending ? <LoadingList /> : q.isError ? (
        <ErrorState title="Couldn't load returns" message="Check your connection, then try again." onRetry={() => void q.refetch()} />
      ) : total === 0 ? (
        <EmptyState icon={<IconClipboardCheck size={28} />} title="Nothing waiting for you">
          Customer-return lines in quarantine and supplier warranty-defect lines that need an engineer appear here.
        </EmptyState>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Filter returns">
            {CHIPS.map((c) => {
              const n = c.key === 'ALL' ? total : counts[c.key] ?? 0;
              const on = c.key === kind;
              return (
                <button key={c.key} role="tab" aria-selected={on} type="button" onClick={() => setKind(c.key)}
                  className={cx('h-10 shrink-0 rounded-full border px-3.5 text-sm font-medium',
                    on ? 'border-inverse bg-inverse text-fg-inverse' : 'border-line bg-surface text-fg hover:border-line-strong')}>
                  {c.label} · {n}
                </button>
              );
            })}
          </div>
          <div className="flex w-full items-center justify-end">{sortC.control}</div>
          {q.data.rows.length === 0 ? <p className="py-6 text-center text-base text-fg-2">Nothing in this filter.</p> : (
            <ul className={cx('flex flex-col gap-3', q.isPlaceholderData && 'opacity-60')}>
              {q.data.rows.map((r) => <li key={r.target_id}><WorkCard r={r} /></li>)}
            </ul>
          )}
        </>
      )}
    </MobilePage>
  );
}

function WorkCard({ r }: { r: WorkRow }) {
  const br12 = r.kind === 'BR12_INSPECTION';
  return (
    <Link to={workHref(r)} className="flex min-h-[72px] items-center gap-3 rounded-[10px] border border-line bg-surface py-3.5 pl-4 pr-3 hover:border-line-strong">
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[13px] font-medium leading-[18px]">{r.case_number ?? 'Supplier return (draft)'}</span>
          <StatusBadge domain={br12 ? 'returnCase' : 'supplierReturn'} value={r.case_status} />
        </div>
        <p className="text-base font-medium leading-6">{r.item_code} · {r.item_name}</p>
        <p className="text-sm leading-5 text-fg-2">
          {br12 ? 'Inspect' : 'Opinion'} · {formatQty(r.qty, r.uom)} · {r.counterparty}
        </p>
        <p className="text-sm leading-5 text-fg-2">{r.photos} photo{r.photos === 1 ? '' : 's'} · waiting since {formatDayTime(r.waiting_since)}</p>
      </div>
      <IconChevronRight size={24} className="shrink-0 text-fg-muted" />
    </Link>
  );
}
