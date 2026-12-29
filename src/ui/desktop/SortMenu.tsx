// List sort (30 Dec 2026): ONE control on every list, top-right of the list toolbar, same labels everywhere.
//   Newest first (default) / Oldest first        = last activity (server: updated_at, else the row's newest timestamp, else created_at)
//   Priority: High → Low / Priority: Low → High   = only on lists whose rows have a priority (`priority` prop)
// Sorting is SERVER-SIDE: pass `sort` as the list's `sort` query param (ORDER BY before LIMIT / OFFSET, stable tie-break), so the
// order holds across pages; never sort one page in the browser. The choice is remembered per user + list (localStorage).
import { IconArrowsSort } from '@tabler/icons-react';
import { cx, Ic } from './Icon';
import { MenuSurface, OptionItem } from './Menu';
import { Popover, useAnchor } from './Popover';

export type ListSort = 'updated_desc' | 'updated_asc' | 'priority_desc' | 'priority_asc';

const LABELS: Record<ListSort, string> = {
  updated_desc: 'Newest first',
  updated_asc: 'Oldest first',
  priority_desc: 'Priority: High → Low',
  priority_asc: 'Priority: Low → High',
};
const sortOptions = (priority: boolean): ListSort[] =>
  priority ? ['updated_desc', 'updated_asc', 'priority_desc', 'priority_asc'] : ['updated_desc', 'updated_asc'];

/** The Sort control. Put it last (right end) in the list's ToolbarCard, or top-right of the list header. */
export function SortMenu({ value, onChange, priority = false, className }: {
  value: ListSort;
  onChange: (s: ListSort) => void;
  /** show the priority options (only where rows have a priority) */
  priority?: boolean;
  className?: string;
}) {
  const a = useAnchor<HTMLButtonElement>();
  return (
    <>
      <button
        ref={a.ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={a.open}
        aria-label={`Sort: ${LABELS[value]}`}
        data-testid="list-sort"
        onClick={a.toggle}
        className={cx(
          'flex h-[40px] shrink-0 items-center gap-[8px] overflow-clip rounded-t-popover border border-line bg-surface pl-[12px] pr-[14px]',
          className,
        )}
      >
        <Ic icon={IconArrowsSort} size={16} className="text-fg-2" />
        <span className="whitespace-nowrap text-[14px] leading-[20px] text-fg">Sort: {LABELS[value]}</span>
      </button>
      <Popover open={a.open} onClose={a.close} anchorRef={a.ref} align="end" scrim={0.25} width={232} label="Sort">
        <MenuSurface variant="filter">
          {sortOptions(priority).map((s) => (
            <OptionItem key={s} selected={s === value} onSelect={() => { onChange(s); a.close(); }}>
              {LABELS[s]}
            </OptionItem>
          ))}
        </MenuSurface>
      </Popover>
    </>
  );
}
