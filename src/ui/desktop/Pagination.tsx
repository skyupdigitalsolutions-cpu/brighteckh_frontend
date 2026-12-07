// Figma "Shell / Pagination" 33:742 (177:102936; page 2 active in 177:107634).
// Container: glass, radius 24, p-6, gap 6. Prev/Next: 36×36 radius 18, glass-strong + 1px border-default,
// 18px chevron (primary). Page: 48×36 radius 18; current = brand gradient + 14/20 Medium white; other =
// glass-strong + 1px border-default + 14/20 Medium secondary.
// Paging is CLIENT-SIDE (Figma note: list endpoints have no limit/cursor). Use paginate() to slice.
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { cx, Ic } from './Icon';

export function paginate<T>(rows: T[], page: number, pageSize: number) {
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const p = Math.min(Math.max(1, page), pages);
  return { pages, page: p, rows: rows.slice((p - 1) * pageSize, p * pageSize) };
}

/** The page numbers to show: first, last and current ±1, with null for an ellipsis (1 … 4 5 6 … 66). Gaps of one page
 *  show the page instead of an ellipsis, so the strip never hides a single number behind "…". */
export function pageItems(page: number, pages: number): (number | null)[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    const prev = sorted[i - 1];
    if (prev !== undefined && p - prev === 2) out.push(prev + 1);
    else if (prev !== undefined && p - prev > 2) out.push(null);
    out.push(p);
  });
  return out;
}

export function Pagination({ page, pages, onChange, className }: { page: number; pages: number; onChange: (p: number) => void; className?: string }) {
  if (pages <= 1) return null;
  // Figma draws Prev on page 1 (177:102936) and Next on the last page (177:108242) at full strength — inert, not
  // dimmed — so disabled only drops the pointer.
  // Compact strip (‹ 1 … 4 5 6 … 66 ›, at most 9 items) so it fits any width; it also wraps rather than overflow.
  const nav = 'flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-clip rounded-t-chip border border-line bg-glass-strong text-fg disabled:cursor-default';
  return (
    <nav aria-label="Pagination" className={cx('glass flex w-fit max-w-full flex-wrap items-center gap-[6px] rounded-[24px] p-[6px]', className)}>
      <button type="button" aria-label="Previous page" className={nav} disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <Ic icon={IconChevronLeft} size={18} />
      </button>
      {pageItems(page, pages).map((p, i) => p === null ? (
        <span key={`gap-${i}`} aria-hidden className="flex h-[36px] w-[24px] shrink-0 items-center justify-center text-[14px] font-medium leading-[20px] text-fg-2">…</span>
      ) : (
        <button
          key={p}
          type="button"
          aria-label={`Page ${p}`}
          aria-current={p === page ? 'page' : undefined}
          onClick={() => onChange(p)}
          className={cx(
            'flex h-[36px] min-w-[48px] shrink-0 items-center justify-center overflow-clip rounded-t-chip px-[8px] text-[14px] font-medium leading-[20px]',
            p === page ? 'bg-brand-gradient text-fg-inverse' : 'border border-line bg-glass-strong text-fg-2',
          )}
        >
          {p}
        </button>
      ))}
      <button type="button" aria-label="Next page" className={nav} disabled={page >= pages} onClick={() => onChange(page + 1)}>
        <Ic icon={IconChevronRight} size={18} />
      </button>
    </nav>
  );
}
