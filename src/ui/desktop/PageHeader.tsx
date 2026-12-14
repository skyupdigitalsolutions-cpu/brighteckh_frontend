// Figma "Shell / Page header" 76:802 (instances 177:102546 dashboard, 177:102736 register, 177:116071 job).
// "Title = page or record, Meta = context line, Team = engineers on the job/area, Action = one primary for the
// page." Layout: px-20, gap 16, centred row; Titles column (flex-1, gap 4): title Desktop/H1 22/28 SemiBold
// primary, meta Desktop/Body 14/20 secondary (whitespace preserved, "A  |  B" spacing as drawn).
// Team = <AvatarStack> (36px, -10px overlap, +n chip). Action = one primary <Button>.
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { IconArrowLeft } from '@tabler/icons-react';
import { useAuth } from '../../auth/AuthProvider';
import { homeFor, navFor } from '../../auth/access';
import type { Role } from '../../api/types';
import { AvatarStack } from './Avatar';
import { Button } from './Button';
import { cx, Ic } from './Icon';

const ID_SEGMENT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;

/** Parent list of a record URL: everything before the first id segment (/p/inward/<id>/x -> /p/inward). Null = not a record page. */
export function parentPath(pathname: string): string | null {
  const parts = pathname.split('/');
  const i = parts.findIndex((p) => ID_SEGMENT.test(p));
  if (i <= 1) return null;
  return parts.slice(0, i).join('/') || '/';
}

/**
 * Back button (client feedback P2, 14 Dec 2026): previous screen when the user came from inside the app, else the parent
 * list of the record URL (a direct / shared link has no in-app history).
 */
/** The role's nav tab that contains this path (longest prefix), else the role's home: always a real list screen.
 *  (The raw URL parent is not: /f/invoices/preview/<id> -> /f/invoices/preview would open the invoice route with id "preview".) */
export function backTarget(pathname: string, role: Role | undefined): string {
  if (!role) return parentPath(pathname) ?? '/';
  const tabs = navFor(role).map((i) => i.to).filter((to) => to !== pathname && (pathname === to || pathname.startsWith(to.endsWith('/') ? to : `${to}/`)));
  return tabs.sort((a, b) => b.length - a.length)[0] ?? homeFor(role);
}

export function BackButton({ to }: { to?: string }) {
  const nav = useNavigate();
  const loc = useLocation();
  const role = useAuth().me?.role as Role | undefined;
  const fallback = to ?? backTarget(loc.pathname, role);
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  return (
    <Button kind="ghost" data-testid="page-back" aria-label="Back" icon={<Ic icon={IconArrowLeft} size={18} />}
      onClick={() => (idx > 0 ? nav(-1) : nav(fallback))}>
      Back
    </Button>
  );
}

export function PageHeader({ title, meta, team, action, className, back }: {
  title: ReactNode;
  /** Back button: default = shown on record pages (URL has an id segment); false = never; a path = always, falling back there. */
  back?: boolean | string;
  meta?: ReactNode;
  /** Engineers on the record/area. Only real people from the API — omit when unknown. */
  team?: { name: string; seed?: string }[];
  /** The page's single primary action (e.g. <Button icon={<Ic icon={IconPlus} size={18}/>}>New JIN</Button>). */
  action?: ReactNode;
  className?: string;
}) {
  const loc = useLocation();
  const showBack = back === false ? false : typeof back === 'string' || back === true || parentPath(loc.pathname) != null;
  return (
    <header className={cx('flex w-full items-center gap-[16px] px-[20px]', className)}>
      {showBack && <BackButton to={typeof back === 'string' ? back : undefined} />}
      <div className="flex min-w-px flex-1 flex-col items-start gap-[4px] overflow-clip">
        <h1 className="whitespace-nowrap text-[22px] font-semibold leading-[28px] text-fg">{title}</h1>
        {meta != null && meta !== '' && (
          <div className="flex items-center overflow-clip">
            <p className="whitespace-pre text-[14px] leading-[20px] text-fg-2">{meta}</p>
          </div>
        )}
      </div>
      {team && team.length > 0 && <AvatarStack people={team} />}
      {action}
    </header>
  );
}
