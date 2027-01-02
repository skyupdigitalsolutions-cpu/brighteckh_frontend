// "What needs your action": the role dashboard task inbox. Source: GET /notifications/nav-counts, the SAME pending-work queries
// that drive the nav badges, so a task that shows a badge always shows here too (and vice versa). One row per sub-tab with work,
// grouped under its top-nav pill, each row deep-linking to that screen. Polls with the badges (30 s, on focus, after saves).
import { Link } from 'react-router-dom';
import { IconChecks, IconChevronRight } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { NAV_COUNTS_KEY, notificationsApi, type NavTabCount } from '../../api/notifications';
import { useMe } from '../../auth/AuthProvider';
import { navFor } from '../../auth/access';
import { Ic, cx } from './Icon';
import { errorBody } from './States';

export function TaskInbox({ className, title = 'What needs your action' }: { className?: string; title?: string }) {
  const me = useMe();
  const q = useQuery({ queryKey: NAV_COUNTS_KEY, queryFn: notificationsApi.navCounts, refetchInterval: 30_000, refetchOnWindowFocus: true, staleTime: 10_000 });
  const nav = navFor(me.role);
  const tabs = (q.data?.tabs ?? []).filter((t) => t.pending > 0);
  const total = tabs.reduce((s, t) => s + t.pending, 0);
  const groups: { key: string; label: string; rows: NavTabCount[] }[] = [];
  for (const t of tabs) {
    let g = groups.find((x) => x.key === t.parent);
    if (!g) {
      g = { key: t.parent, label: nav.find((n) => n.to === t.parent)?.label ?? t.label, rows: [] };
      groups.push(g);
    }
    g.rows.push(t);
  }
  return (
    <section data-testid="task-inbox" aria-label={title} className={cx('glass-strong flex w-full flex-col gap-[14px] rounded-[24px] p-[20px] sm:p-[24px]', className)}>
      <div className="flex w-full items-center gap-[10px]">
        <h2 className="text-[18px] font-semibold leading-[24px] text-fg">{title}</h2>
        {q.isSuccess && (
          <span data-testid="task-inbox-total" className={cx('rounded-full px-[10px] py-[2px] text-[13px] font-semibold leading-[18px]',
            total > 0 ? 'bg-accent text-white' : 'bg-subtle text-fg-2')}>{total}</span>
        )}
      </div>
      {q.isPending ? (
        <div className="flex flex-col gap-[8px]" aria-busy>{[0, 1, 2].map((i) => <span key={i} className="h-[40px] w-full animate-pulse rounded-t-alert bg-subtle" />)}</div>
      ) : q.isError ? (
        <p className="text-[14px] leading-[20px] text-fg-2">Couldn't load your tasks: {errorBody(q.error)}</p>
      ) : groups.length === 0 ? (
        <div className="flex items-center gap-[10px] rounded-t-alert bg-subtle px-[14px] py-[12px] text-[14px] leading-[20px] text-fg-2" data-testid="task-inbox-empty">
          <Ic icon={IconChecks} size={20} /> Nothing is waiting for you right now. New work shows up here as soon as it reaches your role.
        </div>
      ) : (
        <div className="grid w-full grid-cols-1 gap-[14px] md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.key} className="flex flex-col gap-[6px]">
              <p className="text-[12px] font-semibold uppercase leading-[16px] tracking-[0.44px] text-fg-2">{g.label}</p>
              {g.rows.map((t) => (
                <Link
                  key={t.key}
                  to={t.key}
                  data-testid="task-inbox-row"
                  data-nav-key={t.key}
                  className="flex min-h-[44px] w-full items-center gap-[12px] rounded-t-alert border border-line bg-surface px-[12px] py-[8px] transition-colors hover:border-accent hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-line-focus"
                >
                  <span className="flex h-[28px] min-w-[28px] items-center justify-center rounded-full bg-accent px-[8px] text-[13px] font-semibold leading-[18px] text-white">{t.pending}</span>
                  <span className="min-w-0 flex-1 text-[14px] font-medium leading-[20px] text-fg">{t.label}</span>
                  {t.fresh > 0 && <span className="shrink-0 rounded-t-badge bg-st-progress-bg px-[6px] py-[1px] text-[11px] font-semibold leading-[14px] text-st-progress-fg">{t.fresh} new</span>}
                  <Ic icon={IconChevronRight} size={18} className="shrink-0 text-fg-2" />
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
