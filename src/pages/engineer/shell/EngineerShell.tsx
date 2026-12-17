// Engineer app shell (every /jobs screen, mounted once in App.tsx so it survives navigation):
// - Running timer bar pinned to the top while an inspection or repair session is open: live HH:MM:SS of ACTIVE time (from
//   the server's segment totals, so it is right after a reload), the job number, RUNNING / PAUSED. Tap = the session screen.
//   Gone when no session is open.
// - Bottom tab bar: My jobs, Returns, Warranty, Alerts (unread badge), Account. Thumb-reachable, safe-area padded.
// Layout contract (CSS variables read by src/ui/mobile.tsx): --eng-top = height taken by the timer bar (the app bar sticks
// under it), --eng-appbar-safe = notch padding the app bar still needs, --eng-bottom = tab bar height (pages pad for it and
// sticky action bars sit on top of it), --eng-actions-safe = home-bar padding sticky action bars still need.
import { useEffect, useState, type CSSProperties } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { IconBell, IconBriefcase, IconPackageImport, IconPlayerPauseFilled, IconShieldCheck, IconUserCircle, type Icon } from '@tabler/icons-react';
import { useNavCounts, useUnreadCount } from '../../../api/notifications';
import { useSeenOnOpen } from '../../../ui/desktop/NavBadge';
import { formatDuration } from '../../../lib/format';
import { cx } from '../../../ui/primitives';
import { EngineerShellContext } from '../../../ui/mobile';
import { sessionHref, useActiveSessions, type ActiveSession } from './activeSessions';

const TIMER_H = 48;
const TAB_H = 60;

export function EngineerShell() {
  const q = useActiveSessions();
  const { pathname } = useLocation();
  // The job on screen wins (its session is the one being worked); otherwise the server order (running first, newest).
  const onScreen = /^\/jobs\/([0-9a-f-]{36})(\/|$)/i.exec(pathname)?.[1];
  const all = q.data?.sessions ?? [];
  const sessions = onScreen ? [...all.filter((x) => x.job_id === onScreen), ...all.filter((x) => x.job_id !== onScreen)] : all;
  const timer = sessions.length > 0;
  const style = {
    '--eng-top': timer ? `calc(${TIMER_H}px + env(safe-area-inset-top))` : '0px',
    '--eng-appbar-safe': timer ? '0px' : 'env(safe-area-inset-top)',
    '--eng-bottom': `calc(${TAB_H}px + env(safe-area-inset-bottom))`,
    '--eng-actions-safe': '0px',
  } as CSSProperties;
  return (
    <div data-engineer-shell className="flex min-h-full flex-col bg-canvas" style={style}>
      {timer && <RunningTimerBar session={sessions[0]} more={sessions.length - 1} fetchedAt={q.dataUpdatedAt} />}
      <EngineerShellContext.Provider value><div className="flex min-h-0 flex-1 flex-col"><Outlet /></div></EngineerShellContext.Provider>
      <EngineerTabBar />
    </div>
  );
}

/** Live HH:MM:SS: server active seconds + local seconds since the response (only while ACTIVE). */
function useElapsed(s: ActiveSession, fetchedAt: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (s.status !== 'ACTIVE') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [s.status]);
  const drift = s.status === 'ACTIVE' ? Math.max(0, Math.floor((now - fetchedAt) / 1000)) : 0;
  return s.active_seconds + drift;
}

function RunningTimerBar({ session: s, more, fetchedAt }: { session: ActiveSession; more: number; fetchedAt: number }) {
  const elapsed = useElapsed(s, fetchedAt);
  const running = s.status === 'ACTIVE';
  const kind = s.kind === 'INSPECTION' ? 'Inspection' : 'Repair';
  const label = `${kind} timer ${running ? 'running' : 'paused'} on ${s.job_number}: ${formatDuration(elapsed)}. Open the timer.`;
  return (
    <Link
      to={sessionHref(s)}
      aria-label={label}
      data-running-timer
      className={cx('sticky top-0 z-30 flex w-full items-center gap-3 px-4 pt-[env(safe-area-inset-top)] shadow-[0_1px_3px_rgba(0,0,0,0.25)]',
        running ? 'bg-success text-white' : 'bg-warn-fill text-fg')}
    >
      <span className="flex h-12 min-w-0 flex-1 items-center gap-2.5">
        {running
          ? <span className="relative flex h-2.5 w-2.5 shrink-0"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-70" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" /></span>
          : <IconPlayerPauseFilled size={16} className="shrink-0" />}
        <span className="flex min-w-0 flex-col">
          <span className="text-[11px] font-semibold uppercase leading-[14px] tracking-[0.06em]">
            {running ? 'Running' : 'Paused'} · {kind}{more > 0 ? ` · +${more}` : ''}
          </span>
          <span className="truncate font-mono text-[13px] font-medium leading-[18px]">{s.job_number}</span>
        </span>
      </span>
      <span role="timer" aria-live="off" className={cx('shrink-0 font-mono text-[22px] font-semibold leading-[28px] tabular-nums', !running && 'opacity-80')}>
        {formatDuration(elapsed)}
      </span>
    </Link>
  );
}

type Tab = { to: string; label: string; icon: Icon; match: (path: string) => boolean; badge?: number; badgeKind?: 'new' | 'unread' };

function EngineerTabBar() {
  const { pathname } = useLocation();
  const unread = useUnreadCount().data?.unread ?? 0;
  // 051: each work tab shows its own new-work badge (nav-counts leaf); opening the tab marks it seen
  const counts = useNavCounts().data;
  const fresh = (key: string) => counts?.[key]?.fresh ?? 0;
  const special = /^\/jobs\/(returns|warranty|alerts|account)(\/|$)/;
  const tabs: Tab[] = [
    { to: '/jobs', label: 'My jobs', icon: IconBriefcase, match: (p) => p.startsWith('/jobs') && !special.test(p), badge: fresh('/jobs'), badgeKind: 'new' },
    { to: '/jobs/returns', label: 'Returns', icon: IconPackageImport, match: (p) => p.startsWith('/jobs/returns'), badge: fresh('/jobs/returns'), badgeKind: 'new' },
    { to: '/jobs/warranty', label: 'Warranty', icon: IconShieldCheck, match: (p) => p.startsWith('/jobs/warranty'), badge: fresh('/jobs/warranty'), badgeKind: 'new' },
    { to: '/jobs/alerts', label: 'Alerts', icon: IconBell, match: (p) => p.startsWith('/jobs/alerts'), badge: unread },
    { to: '/jobs/account', label: 'Account', icon: IconUserCircle, match: (p) => p.startsWith('/jobs/account') },
  ];
  const activeWork = tabs.find((t) => t.badgeKind === 'new' && t.match(pathname))?.to;
  useSeenOnOpen(activeWork, counts);
  return (
    <nav
      aria-label="Engineer"
      data-engineer-tabbar
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_3px_rgba(0,0,0,0.08)]"
    >
      <ul className="mx-auto flex max-w-[480px] items-stretch">
        {tabs.map((t) => {
          const active = t.match(pathname);
          const TabIcon = t.icon;
          return (
            <li key={t.to} className="flex min-w-0 flex-1">
              <NavLink
                to={t.to}
                end
                aria-current={active ? 'page' : undefined}
                aria-label={t.badge ? `${t.label}, ${t.badge} ${t.badgeKind ?? 'unread'}` : t.label}
                className={cx('relative flex h-[60px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5',
                  active ? 'text-accent' : 'text-fg-2 hover:text-fg')}
              >
                {active && <span className="absolute inset-x-3 top-0 h-[3px] rounded-b bg-accent" />}
                <span className="relative">
                  <TabIcon size={24} stroke={active ? 2.25 : 1.75} />
                  {!!t.badge && (
                    <span aria-hidden className="absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 font-mono text-[11px] font-semibold leading-[14px] text-white">
                      {t.badge > 99 ? '99+' : t.badge}
                    </span>
                  )}
                </span>
                <span className={cx('max-w-full truncate text-[11px] leading-[14px]', active ? 'font-semibold' : 'font-medium')}>{t.label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

