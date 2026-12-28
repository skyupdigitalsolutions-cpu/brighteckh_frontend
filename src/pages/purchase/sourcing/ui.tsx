// Local building blocks for the BR-04 sourcing screens (Figma page 177:102060). Built here because the shared kit
// has no equivalent at these exact values (reported to the coordinator):
// - SectionCard: "Stock check" 177:103579 / "Offers" 177:103709 — glass-strong, radius 24, p-20, gap 14
//   (`pad=24 gap=16` = S1 "Line 1" 177:121864 / "Suppliers" 177:121908).
// - CardHead: 18/24 SemiBold title + right slot, gap 10 (177:103580).
// - GridHead / GridRow: compact table of the workspace cards — header bg-subtle radius 18, px-14 py-10, gap 16
//   (177:103583); row px-14 py-12, 1px bottom border (177:103623); highlighted row = brand-subtle + 1px brand border,
//   radius 16, no bottom border (177:103602). `gap` 12 on the offers table (177:103713).
// - Cell: fixed-width (or grow) cell; align right for numbers.
// - ItemTwo: code (Data/ID, secondary) over name (Body strong) (177:103604).
// - ContextChip: bg-subtle radius 18, pl-12 pr-14 py-8, gap 8, 16px icon, 12/16 secondary (177:103568);
//   `warn` = warning bg/fg (177:103574).
// - MetaField: 12/16 label over value, gap 2 (D·P6 Meta 177:103684) or 3 (S1 Grid 177:121869), value 14/20 Medium
//   or Data/ID mono.
// - TimelineItem: Figma "Timeline item" 7:408 / 7:416 / 7:424 (tone dot asset 18px, 2px connector, body pb-20 gap 2).
//   Items are separate children of their card, so the list that holds them uses the card gap (16 on S1 History).
import type { ReactNode } from 'react';
import { cx, Ic, type TablerIcon } from '../../../ui/desktop/Icon';
import { fmtIso } from '../../../lib/format';

export type TimelineTone = 'neutral' | 'progress' | 'success';
// Same geometry as the Figma dot assets (18×18, r 7.5, 3px ring), drawn inline so it follows the theme: fill =
// status/<tone>/fg, ring = status/<tone>/bg (how the dark page binds them, e.g. I113:19305;7:418).
const TIMELINE_DOT: Record<TimelineTone, { fill: string; ring: string }> = {
  neutral: { fill: 'var(--color-status-neutral-fg)', ring: 'var(--color-status-neutral-bg)' },
  progress: { fill: 'var(--color-status-progress-fg)', ring: 'var(--color-status-progress-bg)' },
  success: { fill: 'var(--color-status-success-fg)', ring: 'var(--color-status-success-bg)' },
};

/** `anchor` = Next step action keys this card handles (`data-step-anchor`). */
export function SectionCard({ children, className, pad = 20, fill, anchor }: { children: ReactNode; className?: string; pad?: 20 | 24; fill?: boolean; anchor?: string }) {
  // Full width unless the caller sizes it ("w-[380px] shrink-0"): cx() only joins classes, and w-full won the CSS-order
  // fight, so the 380px Suppliers card took the whole RFQ Offers row and squeezed the offers card to 40px (layout crawler).
  const sized = !!className && /(^|\s)w-/.test(className);
  return (
    <section
      data-step-anchor={anchor}
      className={cx(
        'glass-strong flex flex-col items-start overflow-clip rounded-[24px]',
        !sized && 'w-full',
        pad === 24 ? 'gap-[16px] p-[24px]' : 'gap-[14px] p-[20px]',
        fill && 'min-h-px flex-1',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function CardHead({ title, right }: { title: ReactNode; right?: ReactNode }) {
  return (
    // Wraps: when the actions on the right need the room, they move under the title instead of squeezing it to nothing.
    <div className="flex w-full flex-wrap items-center gap-[10px]">
      <h2 className="min-w-0 flex-[1_1_160px] break-words text-[18px] font-semibold leading-[24px] text-fg">{title}</h2>
      {right}
    </div>
  );
}

export function GridHead({ children, gap = 16 }: { children: ReactNode; gap?: 12 | 16 }) {
  return (
    <div role="row" className="flex w-full shrink-0 items-start overflow-clip rounded-[18px] bg-subtle px-[14px] py-[10px]" style={{ gap }}>
      {children}
    </div>
  );
}

export function GridRow({ children, highlight, onClick, gap = 16, last }: {
  children: ReactNode; highlight?: boolean; onClick?: () => void; gap?: 12 | 16; last?: boolean;
}) {
  return (
    <div
      role="row"
      onClick={onClick}
      className={cx(
        'flex w-full shrink-0 items-center overflow-clip px-[14px] py-[12px]',
        highlight ? 'rounded-[16px] border border-brand-border bg-brand-subtle' : !last && 'border-b border-line',
        !highlight && last && 'border-b border-line',
        onClick && 'cursor-pointer',
      )}
      style={{ gap }}
    >
      {children}
    </div>
  );
}

export function HCell({ w, grow, align, children }: { w?: number; grow?: boolean; align?: 'right'; children: ReactNode }) {
  return (
    <div role="columnheader" className={cx('flex items-center overflow-clip', grow ? 'min-w-px flex-1' : 'shrink-0', align === 'right' && 'justify-end')} style={grow ? undefined : { width: w }}>
      <span className="whitespace-nowrap text-[12px] font-semibold leading-[16px] tracking-[0.24px] text-fg-2">{children}</span>
    </div>
  );
}

export function Cell({ w, grow, align, children, className }: { w?: number; grow?: boolean; align?: 'right'; children: ReactNode; className?: string }) {
  return (
    <div role="cell" className={cx('flex min-w-0 items-center overflow-clip', grow ? 'min-w-px flex-1' : 'shrink-0', align === 'right' && 'justify-end', className)} style={grow ? undefined : { width: w }}>
      {children}
    </div>
  );
}

/** Data/Number (mono 14/20), `strong` = Data/Number strong (SemiBold). */
export const Num = ({ children, strong }: { children: ReactNode; strong?: boolean }) => (
  <span className={cx('whitespace-nowrap font-mono text-[14px] leading-[20px] text-fg', strong && 'font-semibold')}>{children}</span>
);
/** Body 14/20 secondary. */
export const Muted = ({ children }: { children: ReactNode }) => (
  <span className="whitespace-nowrap text-[14px] leading-[20px] text-fg-2">{children}</span>
);

export function ItemTwo({ code, name, codeMuted = true }: { code: ReactNode; name: ReactNode; codeMuted?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-[2px] overflow-clip whitespace-nowrap">
      <span className={cx('truncate font-mono text-[13px] font-medium leading-[18px]', codeMuted ? 'text-fg-2' : 'text-fg')}>{code}</span>
      <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{name}</span>
    </div>
  );
}

export function ContextChip({ icon, children, warn }: { icon: TablerIcon; children: ReactNode; warn?: boolean }) {
  return (
    <div className={cx('flex shrink-0 items-center gap-[8px] overflow-clip rounded-[18px] py-[8px] pl-[12px] pr-[14px]', warn ? 'bg-warn-bg text-warn-fg' : 'bg-subtle text-fg-2')}>
      <Ic icon={icon} size={16} className={warn ? 'text-warn-fg' : 'text-fg'} />
      <span className="whitespace-nowrap text-[12px] leading-[16px]">{children}</span>
    </div>
  );
}

export function MetaField({ label, children, mono, gap = 2 }: { label: string; children: ReactNode; mono?: boolean; gap?: 2 | 3 }) {
  return (
    <div className="flex shrink-0 flex-col items-start overflow-clip whitespace-nowrap" style={{ gap }}>
      <span className="text-[12px] leading-[16px] text-fg-2">{label}</span>
      <span className={mono ? 'font-mono text-[13px] font-medium leading-[18px] text-fg' : 'text-[14px] font-medium leading-[20px] text-fg'}>{children}</span>
    </div>
  );
}

export function TimelineItem({ title, meta, detail, last, tone = 'progress' }: {
  title: ReactNode; meta: ReactNode; detail?: ReactNode; last?: boolean; tone?: TimelineTone;
}) {
  return (
    <div className="flex w-full items-start gap-[12px]">
      <div className="flex shrink-0 flex-col items-center gap-[4px] self-stretch overflow-clip">
        <div className="relative h-[12px] w-[12px] shrink-0">
          <svg aria-hidden viewBox="0 0 18 18" className="absolute inset-[-25%] block h-[18px] w-[18px] max-w-none overflow-visible">
            <circle cx={9} cy={9} r={7.5} strokeWidth={3} style={{ fill: TIMELINE_DOT[tone].fill, stroke: TIMELINE_DOT[tone].ring }} />
          </svg>
        </div>
        {!last && <div className="min-h-px w-[2px] flex-1 bg-line" />}
      </div>
      <div className="flex min-w-px flex-1 flex-col items-start gap-[2px] overflow-clip pb-[20px]">
        <p className="w-full text-[14px] font-medium leading-[20px] text-fg">{title}</p>
        <p className="whitespace-nowrap text-[12px] leading-[16px] text-fg-2">{meta}</p>
        {detail && <p className="w-full text-[14px] leading-[20px] text-fg-2">{detail}</p>}
      </div>
    </div>
  );
}

const dmf = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
/** ISO → "10 Nov" (IST) — offer "Valid until" / RFQ list "Needed by" columns. */
export const formatDayMonth = (iso: string | null | undefined) => fmtIso(dmf, iso);
