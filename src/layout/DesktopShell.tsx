// Desktop shell for every non-engineer role (Purchase at /p, others at /m).
// Figma "D·P0 · Purchase overview" 177:102544: canvas = 4 radial washes over #efedec; padding 24 top / 28 sides /
// 28 bottom; vertical stack gap 20: "Shell / Top nav · <role>" (177:102545) → page header → content.
// Pages render <PageHeader/> + <PageContent> themselves (they are direct children of the gap-20 stack).
//
// Top nav (72 tall, glass, radius 36, pl-20 pr-12 py-12, gap 20):
//   Brand: logo mark 36×35.5 only (header pass 29 Dec 2026: the wordmark + "JMS" text were removed to give the pills room)
//   Nav (flex-1, centred, gap 2): pill h-44 px-13 radius 22, 14/20; active = brand gradient + drop shadow
//     0 6 8 rgba(173,51,38,.3) + Medium white; default = Regular secondary. Below 1440 wide compact pills (h-40 px-10).
//     ALWAYS one row: pills that don't fit move into a visible "More" menu (badge = sum of theirs; active style if the page is in it).
//   Right (gap 8): theme toggle (subtle, p-4, gap 2, radius 22; 36px segments, active = accent fill; light / dark),
//     search (44 round subtle, 20px icon), notifications (44 round subtle, 20px bell + unread badge; NotificationBell.tsx), company indicator
//     (company-accent, pl-10 pr-12 py-8, radius 18, 16px building + Data/ID white), 1×28 divider, user = 40px initials avatar
//     only (name + role in its menu). Phones (< 640): theme toggle + company move into the account menu.
// Items a role can't use are not rendered at all (rule: hidden, not disabled).
import { activeNavLeaf, useNavCounts, useNavGroups } from '../api/notifications';
import { NavBadge, useSeenOnOpen } from '../ui/desktop/NavBadge';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconBuildingFactory2, IconChevronDown, IconMenu2, IconMoon, IconSearch, IconSun, IconTools } from '@tabler/icons-react';
import type { Role } from '../api/types';
import { useAuth, useMe } from '../auth/AuthProvider';
import { homeFor, isNavActive, navFor, ROLE_LABEL } from '../auth/access';
import { useIsBr10Authoriser } from '../pages/mis/api';
import { Ic, cx } from '../ui/desktop/Icon';
import { IconButton } from '../ui/desktop/Button';
import { EmptyState, StateCard } from '../ui/desktop/States';
import { Popover, useAnchor } from '../ui/desktop/Popover';
import { MenuSurface } from '../ui/desktop/Menu';
import { ToastProvider } from '../ui/desktop/Toast';
import { PageHeader } from '../ui/desktop/PageHeader';
import { PageContent } from '../ui/desktop/Glass';
import { UserMenuDesktop } from './UserMenu';
import { SearchPalette } from './GlobalOverlays';
import { NotificationBell } from './NotificationBell';
import { LogoMark } from '../ui/LogoMark';
import { ErrorBoundary } from './ErrorBoundary';
import { setTheme, useTheme, type Theme } from '../lib/theme';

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

export { NavBadge, useSeenOnOpen } from '../ui/desktop/NavBadge';

const PILL = 'flex h-[40px] shrink-0 items-center justify-center whitespace-nowrap rounded-t-pill px-[10px] text-[14px] leading-[20px] min-[1440px]:h-[44px] min-[1440px]:px-[13px]';
const PILL_GAP = 2;

/**
 * How many pills fit on the ONE nav row (header pass, 29 Dec 2026): every pill is measured in a hidden copy of the row; the ones
 * that don't fit go into "More" (one visible button, never a hidden scroll or a second row). Re-measured on resize and whenever a
 * badge changes a pill's width.
 */
function useFittingCount(n: number, deps: unknown[]) {
  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(n);
  useLayoutEffect(() => {
    const calc = () => {
      const width = box.current?.clientWidth ?? 0;
      const kids = Array.from(measure.current?.children ?? []) as HTMLElement[];
      if (!width || kids.length < n + 1) return;
      const widths = kids.slice(0, n).map((k) => k.offsetWidth);
      const more = kids[n].offsetWidth;
      const total = widths.reduce((t, w) => t + w, 0) + PILL_GAP * Math.max(0, n - 1);
      if (total <= width) { setFit(n); return; }
      let used = more;
      let k = 0;
      while (k < n && used + widths[k] + PILL_GAP <= width) { used += widths[k] + PILL_GAP; k += 1; }
      setFit(k);
    };
    calc();
    const ro = new ResizeObserver(calc);
    if (box.current) ro.observe(box.current);
    if (measure.current) ro.observe(measure.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, ...deps]);
  return { box, measure, fit };
}

function TopNav() {
  const me = useMe();
  const loc = useLocation();
  const authoriser = useIsBr10Authoriser(me.role, navFor(me.role).some((i) => i.gate === 'br10Authoriser'));
  const items = navFor(me.role).filter((i) => i.gate !== 'br10Authoriser' || authoriser);
  const search = useAnchor<HTMLButtonElement>();
  const more = useAnchor<HTMLButtonElement>();
  const counts = useNavCounts();
  const groups = useNavGroups();
  // the sub-tab being viewed (longest leaf route under the active pill) is marked seen; the pill badge is the sum of its sub-tabs
  const activePill = items.find((it) => isNavActive(it, loc.pathname))?.to;
  useSeenOnOpen(activePill ? activeNavLeaf(loc.pathname, counts.data, activePill) : undefined, counts.data);
  const badgeOf = (to: string) => groups.data?.[to] ?? counts.data?.[to];
  const { box, measure, fit } = useFittingCount(items.length, [groups.data, counts.data]);
  const shown = items.slice(0, fit);
  const hidden = items.slice(fit);
  const hiddenActive = hidden.some((it) => isNavActive(it, loc.pathname));
  const hiddenFresh = hidden.reduce((t, it) => t + (badgeOf(it.to)?.fresh ?? 0), 0);
  const hiddenPending = hidden.reduce((t, it) => t + (badgeOf(it.to)?.pending ?? 0), 0);
  const moreLabel = fit === 0 ? 'Menu' : 'More';
  const pill = (active: boolean) => cx(PILL, active ? 'pill-active-shadow bg-brand-gradient font-medium text-fg-inverse' : 'font-normal text-fg-2 hover:text-fg');
  useEffect(() => { more.close(); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-shell-nav data-app-chrome className="glass flex h-[72px] w-full shrink-0 items-center gap-[8px] rounded-t-nav py-[12px] pl-[12px] pr-[8px] sm:gap-[16px] sm:pl-[20px] sm:pr-[12px]">
      {/* Logo only (header pass, 29 Dec 2026): the wordmark is gone so the pills fit one row. */}
      <Link to={homeFor(me.role)} className="flex shrink-0 items-center overflow-clip" aria-label="Brightech JMS home" title="Brightech JMS">
        <LogoMark className="h-[35.5px] w-[36px] shrink-0" />
      </Link>

      {/* ONE row, always: the pills that fit, then "More" with the rest (and their badges). */}
      <div ref={box} className="relative flex h-[44px] min-w-px flex-1 items-center justify-center overflow-hidden">
        {/* the hidden measuring copy sits in its own clipped layer, so the visible row's box never counts it as overflow */}
        <div aria-hidden className="pointer-events-none invisible absolute inset-0 overflow-hidden">
          <div ref={measure} className="absolute left-0 top-0 flex w-max items-center" style={{ gap: PILL_GAP }}>
            {items.map((it) => (
              <span key={it.to} className={pill(false)}>{it.label}<NavBadge count={badgeOf(it.to)} label={`measure-${it.label}`} /></span>
            ))}
            <span className={cx(pill(false), 'gap-[4px]')}>
              <Ic icon={IconMenu2} size={16} />{fit === 0 ? 'Menu' : 'More'}<Ic icon={IconChevronDown} size={14} />
              {hiddenFresh > 0 && <span className="ml-[6px] inline-flex h-[18px] min-w-[18px] px-[5px]">{hiddenFresh > 99 ? '99+' : hiddenFresh}</span>}
            </span>
          </div>
        </div>
        <nav aria-label="Main" className="flex min-w-px items-center" style={{ gap: PILL_GAP }} data-testid="nav-row">
          {shown.map((it) => {
            const active = isNavActive(it, loc.pathname);
            return (
              <Link key={it.to} to={it.to} aria-current={active ? 'page' : undefined} className={pill(active)}>
                {it.label}
                <NavBadge count={badgeOf(it.to)} label={it.label} />
              </Link>
            );
          })}
          {hidden.length > 0 && (
            <button ref={more.ref} type="button" aria-haspopup="menu" aria-expanded={more.open} onClick={more.toggle} data-testid="nav-more"
              aria-label={`${moreLabel}: ${hidden.map((h) => h.label).join(', ')}`} className={cx(pill(hiddenActive), 'gap-[4px]')}>
              <Ic icon={IconMenu2} size={16} />{moreLabel}<Ic icon={IconChevronDown} size={14} />
              <NavBadge count={hiddenFresh > 0 ? { fresh: hiddenFresh, pending: hiddenPending } : undefined} label={moreLabel} />
            </button>
          )}
        </nav>
      </div>
      <Popover open={more.open} onClose={more.close} anchorRef={more.ref} align="end" scrim={0.25} width={260} label="More sections">
        <MenuSurface variant="popover">
          <nav aria-label="More sections" className="flex w-full flex-col" data-testid="nav-more-menu">
            {hidden.map((it) => {
              const active = isNavActive(it, loc.pathname);
              return (
                <Link key={it.to} to={it.to} aria-current={active ? 'page' : undefined} onClick={more.close}
                  className={cx('flex w-full items-center justify-between rounded-[12px] px-[12px] py-[10px] text-[14px] leading-[20px]',
                    active ? 'bg-subtle font-medium text-fg' : 'text-fg-2 hover:bg-subtle hover:text-fg')}>
                  {it.label}
                  <NavBadge count={badgeOf(it.to)} label={it.label} />
                </Link>
              );
            })}
          </nav>
        </MenuSurface>
      </Popover>

      <div className="flex shrink-0 items-center gap-[8px]">
        {/* phones: theme + company live in the account menu so the bar stays one line */}
        <span className="hidden sm:contents"><ThemeToggle /></span>
        <IconButton ref={search.ref} label="Search" onClick={search.toggle}>
          <Ic icon={IconSearch} size={20} />
        </IconButton>
        <NotificationBell />
        <span className="hidden sm:contents"><CompanyBadge /></span>
        <span className="hidden h-[28px] w-px shrink-0 bg-line sm:block" aria-hidden />
        {/* initials only; the full name + role are in the account menu */}
        <UserMenuDesktop />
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
