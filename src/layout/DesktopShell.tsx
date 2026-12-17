// Desktop shell for every non-engineer role (Purchase at /p, others at /m).
// Figma "D·P0 · Purchase overview" 177:102544: canvas = 4 radial washes over #efedec; padding 24 top / 28 sides /
// 28 bottom; vertical stack gap 20: "Shell / Top nav · <role>" (177:102545) → page header → content.
// Pages render <PageHeader/> + <PageContent> themselves (they are direct children of the gap-20 stack).
//
// Top nav (72 tall, glass, radius 36, pl-20 pr-12 py-12, gap 20):
//   Brand (mark 36×35.5 + wordmark 112×9.2 over "JMS" 11/14 SemiBold secondary, gap 10 / 3)
//   Nav (flex-1, centred, gap 2): pill h-44 px-13 radius 22, 14/20; active = brand gradient + drop shadow
//     0 6 8 rgba(173,51,38,.3) + Medium white; default = Regular secondary. Below 1440 wide, or with more than 8 pills: compact pills (h-40 px-10),
//     wordmark + user name hidden, and the pills wrap to a second row rather than scroll (all always visible).
//   Right (gap 8): theme toggle (subtle, p-4, gap 2, radius 22; 36px segments, active = accent fill; light / dark),
//     search (44 round subtle, 20px icon), notifications (44 round subtle, 20px bell + unread badge; NotificationBell.tsx), company indicator
//     (company-accent, pl-10 pr-12 py-8, radius 18, 16px building + Data/ID white), 1×28 divider, user block.
// Items a role can't use are not rendered at all (rule: hidden, not disabled).
import { useEffect, useRef } from 'react';
import { useMarkNavSeen, useNavCounts, type NavTabCount } from '../api/notifications';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { IconBuildingFactory2, IconMoon, IconSearch, IconSun, IconTools } from '@tabler/icons-react';
import type { Role } from '../api/types';
import { useAuth, useMe } from '../auth/AuthProvider';
import { homeFor, isNavActive, navFor, ROLE_LABEL } from '../auth/access';
import { useIsBr10Authoriser } from '../pages/mis/api';
import { Ic, cx } from '../ui/desktop/Icon';
import { IconButton } from '../ui/desktop/Button';
import { EmptyState, StateCard } from '../ui/desktop/States';
import { useAnchor } from '../ui/desktop/Popover';
import { ToastProvider } from '../ui/desktop/Toast';
import { PageHeader } from '../ui/desktop/PageHeader';
import { PageContent } from '../ui/desktop/Glass';
import { UserMenuDesktop } from './UserMenu';
import { SearchPalette } from './GlobalOverlays';
import { NotificationBell } from './NotificationBell';
import { LogoMark } from '../ui/LogoMark';
import { ErrorBoundary } from './ErrorBoundary';
import { setTheme, useTheme, type Theme } from '../lib/theme';
import logoWordmark from '../assets/brand/logo-wordmark.svg';

/** Route guard by role: a role that can't use a section is sent to its own home. */
export function RoleGate({ roles }: { roles: Role[] }) {
  const me = useMe();
  const { pathname } = useLocation();
  if (!roles.includes(me.role)) return <Navigate to={homeFor(me.role)} replace />;
  // Page-level crash containment for routes outside the desktop shell (the engineer's mobile pages); inside the shell the
  // nearer boundary around the shell's Outlet catches first.
  return <ErrorBoundary resetKey={pathname} variant="page"><Outlet /></ErrorBoundary>;
}

/** Read-only company indicator (Figma "Company indicator"). Code = legal entity (BLR / CHN) of the signed-in user. */
export function CompanyBadge() {
  const { companyCode, companyName } = useAuth();
  return (
    <span
      className="inline-flex shrink-0 items-center gap-[6px] overflow-clip rounded-t-chip bg-company-accent py-[8px] pl-[10px] pr-[12px] text-fg-inverse"
      title={companyName ? `${companyName} — from your login; switching company is not available` : 'Company from your login'}
    >
      <Ic icon={IconBuildingFactory2} size={16} />
      <span className="whitespace-nowrap font-mono text-[13px] font-medium leading-[18px]">{companyCode ?? '…'}</span>
    </span>
  );
}

/** Light / dark segmented toggle (src/lib/theme.ts: sets <html data-theme>, remembers the choice). Active = accent fill. */
function ThemeToggle() {
  const theme = useTheme();
  const seg = (value: Theme, icon: typeof IconSun, label: string) => {
    const active = theme === value;
    return (
      <button
        type="button"
        aria-pressed={active}
        aria-label={`${label} theme${active ? ' (current)' : ''}`}
        title={`${label} theme`}
        onClick={() => setTheme(value)}
        className={cx(
          'flex h-[36px] w-[36px] items-center justify-center overflow-clip rounded-t-chip',
          active ? 'bg-accent text-fg-on-accent' : 'text-fg-2 hover:text-fg',
        )}
      >
        <Ic icon={icon} size={18} />
      </button>
    );
  };
  return (
    <div className="flex shrink-0 items-center gap-[2px] rounded-t-pill bg-subtle p-[4px]" role="group" aria-label="Theme">
      {seg('light', IconSun, 'Light')}
      {seg('dark', IconMoon, 'Dark')}
    </div>
  );
}

/** Most pills that still fit one row at Figma size next to the wordmark and the user name (1440 wide). */
const ROOMY_MAX_PILLS = 8;

/**
 * P4 badge: work that arrived since the user last opened the tab (`fresh`). Red, "99+" above 99, hidden at 0. The title
 * gives the full pending count.
 */
export function NavBadge({ count, label }: { count: NavTabCount | undefined; label: string }) {
  if (!count || count.fresh <= 0) return null;
  return (
    <span
      data-testid={`nav-badge-${label}`}
      title={`${count.fresh} new · ${count.pending} waiting: ${count.label}`}
      aria-label={`${count.fresh} new`}
      className="ml-[6px] inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-st-blocked-fg px-[5px] text-[11px] font-semibold leading-[14px] text-white"
    >
      {count.fresh > 99 ? '99+' : count.fresh}
    </span>
  );
}

/** Opening a tab (or new work arriving while it is open) marks it seen, which clears its badge. */
export function useSeenOnOpen(activeKey: string | undefined, counts: Record<string, NavTabCount> | undefined) {
  const seen = useMarkNavSeen();
  const fresh = activeKey ? counts?.[activeKey]?.fresh ?? 0 : 0;
  const known = !!(activeKey && counts?.[activeKey]);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!activeKey || !known) return;
    if (last.current === activeKey && fresh === 0) return;
    last.current = activeKey;
    if (!seen.isPending) seen.mutate(activeKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, known, fresh]);
}

function TopNav() {
  const me = useMe();
  const loc = useLocation();
  const authoriser = useIsBr10Authoriser(me.role, navFor(me.role).some((i) => i.gate === 'br10Authoriser'));
  const items = navFor(me.role).filter((i) => i.gate !== 'br10Authoriser' || authoriser);
  // Figma-size bar (pills h-44 px-13, wordmark, user name) only where it fits one row: from 1440 wide (the shell's max
  // content width) and for up to 8 pills. Purchase (10) / Management (9) always use the compact bar so they stay on one row.
  const roomy = items.length <= ROOMY_MAX_PILLS;
  const search = useAnchor<HTMLButtonElement>();
  const counts = useNavCounts();
  useSeenOnOpen(items.find((it) => isNavActive(it, loc.pathname))?.to, counts.data);

  return (
    <div data-shell-nav data-app-chrome className={cx('glass flex min-h-[72px] w-full shrink-0 items-center gap-[16px] rounded-t-nav py-[12px] pl-[20px] pr-[12px]', roomy && 'min-[1440px]:gap-[20px]')}>
      <Link to={homeFor(me.role)} className="flex shrink-0 items-center gap-[10px] overflow-clip" aria-label="Brightech JMS home">
        <LogoMark className="h-[35.5px] w-[36px] shrink-0" />
        <span className={cx('hidden flex-col items-start gap-[3px] overflow-clip', roomy && 'min-[1440px]:flex')}>
          <img src={logoWordmark} alt="Brightech Group" className="h-[9.2px] w-[112px] shrink-0" />
          <span className="whitespace-nowrap text-[11px] font-semibold leading-[14px] tracking-[0.44px] text-fg-2">JMS</span>
        </span>
      </Link>

      {/* Every pill is always visible — never a hidden sideways scroll (users took off-screen pills for missing pages).
          From 1440 wide, roles with up to 8 pills get the Figma-size bar (h-44, px-13, wordmark, user name); otherwise the pills and
          the brand / user block compact (h-40, px-10; wordmark and user name hidden), and if the row still doesn't fit
          the pills wrap onto a second centred row and the bar grows. */}
      <nav aria-label="Main" className="flex min-w-px flex-1 flex-wrap items-center justify-center gap-x-[2px] gap-y-[6px]">
        {items.map((it) => {
          const active = isNavActive(it, loc.pathname);
          return (
            <Link
              key={it.to}
              to={it.to}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'flex h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-t-pill px-[10px] text-[14px] leading-[20px]',
                roomy && 'min-[1440px]:h-[44px] min-[1440px]:px-[13px]',
                active ? 'pill-active-shadow bg-brand-gradient font-medium text-fg-inverse' : 'font-normal text-fg-2 hover:text-fg',
              )}
            >
              {it.label}
              <NavBadge count={counts.data?.[it.to]} label={it.label} />
            </Link>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-[8px] overflow-clip">
        <ThemeToggle />
        <IconButton ref={search.ref} label="Search" onClick={search.toggle}>
          <Ic icon={IconSearch} size={20} />
        </IconButton>
        <NotificationBell />
        <CompanyBadge />
        <span className="h-[28px] w-px shrink-0 bg-line" aria-hidden />
        <UserMenuDesktop showName={roomy} />
      </div>

      <SearchPalette open={search.open} onClose={search.close} />
    </div>
  );
}

export function DesktopShell() {
  const { pathname } = useLocation();
  return (
    <ToastProvider>
      {/* overflow-x-clip: the page never scrolls sideways into blank. Wide content scrolls inside its own region
          (TableCard); the e2e crawler fails on anything that still overflows, so this is a backstop, not a hiding place. */}
      <div className="bg-desktop-canvas min-h-full overflow-x-clip">
        <div className="mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-[20px] px-[28px] pb-[28px] pt-[24px] [&>*]:min-w-0">
          <TopNav />
          {/* a crashed page leaves the nav usable; navigating away clears the error */}
          <ErrorBoundary resetKey={pathname} variant="page"><Outlet /></ErrorBoundary>
        </div>
      </div>
    </ToastProvider>
  );
}

/** A section in the role's nav that has no screens yet. */
export function NotBuiltPage() {
  const me = useMe();
  const loc = useLocation();
  const item = navFor(me.role).find((i) => isNavActive(i, loc.pathname));
  return (
    <>
      <PageHeader title={item?.label ?? ROLE_LABEL[me.role]} meta="Not built in this release." />
      <PageContent>
        <StateCard>
          <EmptyState
            icon={IconTools}
            title={item ? `${item.label} isn't built yet` : `Nothing here for ${ROLE_LABEL[me.role]} yet`}
            body={item ? 'This module is next in the flow-by-flow build.' : 'Your role has no screens in the current design scope (Figma open question G7).'}
          />
        </StateCard>
      </PageContent>
    </>
  );
}

/** Temporary element for a /p route whose screen is built by a screen group; the coordinator replaces it. */
export function RoutePlaceholder({ name }: { name: string }) {
  return (
    <>
      <PageHeader title={name} meta="Screen placeholder." />
      <PageContent>
        <StateCard>
          <EmptyState icon={IconTools} title={`${name} — placeholder`} body="This route is mounted; its screen is wired in by the screen group." />
        </StateCard>
      </PageContent>
    </>
  );
}
