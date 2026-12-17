// P4 nav badges (backend 047 / 051). Red, "99+" above 99, hidden at 0: work that arrived since the user last opened that tab
// (`fresh`); the title gives the full pending count. Used on top-nav pills (group = sum of sub-tabs) and on sub-tabs (leaf).
import { useEffect, useRef } from 'react';
import { useMarkNavSeen, type NavTabCount } from '../../api/notifications';

export type BadgeCount = { pending: number; fresh: number; label?: string };

export function NavBadge({ count, label }: { count: BadgeCount | undefined; label: string }) {
  if (!count || count.fresh <= 0) return null;
  return (
    <span
      data-testid={`nav-badge-${label}`}
      title={`${count.fresh} new · ${count.pending} waiting${count.label ? `: ${count.label}` : ''}`}
      aria-label={`${count.fresh} new`}
      className="ml-[6px] inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-st-blocked-fg px-[5px] text-[11px] font-semibold leading-[14px] text-white"
    >
      {count.fresh > 99 ? '99+' : count.fresh}
    </span>
  );
}

/** Opening a sub-tab (or new work arriving while it is open) marks it seen, which clears its badge and its pill's share. */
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
