// Themed single-select (replaces every browser-native <select>, which can't follow the light / dark theme: the open
// option list is drawn by the OS). Same surfaces as LookupPicker: the trigger is whatever box the caller draws (the
// drawer box via SelectField, a compact role box in Settings, a badge in the quote builder); the option list reuses the
// filter-menu surface (glass-strong, radius 18, p-8, gap 2, shadow-menu) with option rows px-12 py-10 radius 12,
// selected = brand-subtle + 16px brand check. Portal above drawers (z-60), flips above the trigger when there's no room.
//
// Accessibility: the trigger is a <button role="combobox" aria-haspopup="listbox">; focus stays on it while the list is
// open and the active row is announced through aria-activedescendant. Keys: ArrowDown / ArrowUp / Home / End move,
// Enter / Space choose, Escape closes (without closing the surrounding drawer), Tab closes, printable keys jump to the
// next option starting with that text. A <label htmlFor> pointing at `id` labels the trigger (getByLabel works).
import {
  Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type KeyboardEvent, type ReactElement, type ReactNode, type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronDown } from '@tabler/icons-react';
import { cx, Ic } from './Icon';

export type SelectOption = { value: string; label: ReactNode; text: string; disabled?: boolean };

/** Plain text of a ReactNode (strings / numbers / nested elements), for type-ahead and the closed trigger. */
function textOf(n: ReactNode): string {
  if (n == null || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(textOf).join('');
  if (isValidElement(n)) return textOf((n.props as { children?: ReactNode }).children);
  return '';
}

/** Reads `<option value>` children (also inside fragments, arrays and <optgroup>) into options. */
export function optionsFromChildren(children: ReactNode): SelectOption[] {
  const out: SelectOption[] = [];
  const walk = (nodes: ReactNode) => {
    Children.forEach(nodes, (c) => {
      if (!isValidElement(c)) return;
      const el = c as ReactElement<{ value?: string | number; children?: ReactNode; disabled?: boolean }>;
      if (el.type === Fragment || el.type === 'optgroup') { walk(el.props.children); return; }
      if (el.type === 'option') {
        const text = textOf(el.props.children);
        out.push({ value: String(el.props.value ?? text), label: el.props.children, text, disabled: !!el.props.disabled });
      }
    });
  };
  walk(children);
  return out;
}

export type SelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** Shown (muted) while value matches no option. */
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  /** Classes of the trigger button (the box). */
  className?: string;
  /** Classes of the value text inside the trigger. */
  valueClassName?: string;
  /** Chevron size / class; null = no chevron. */
  chevron?: { size: number; className?: string } | null;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  /** Lets a wrapper show its own focus ring while the list is open. */
  onOpenChange?: (open: boolean) => void;
  onBlur?: () => void;
};

export function Select({
  value, onChange, options, placeholder, disabled, invalid, required, id, name, className, valueClassName,
  chevron = { size: 18, className: 'text-fg-2' }, onOpenChange, onBlur, ...aria
}: SelectProps) {
  const auto = useId();
  const fid = id ?? auto;
  const listId = `${fid}-list`;
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpenState] = useState(false);
  const [active, setActive] = useState(0);
  const typed = useRef({ text: '', at: 0 });

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const setOpen = useCallback((o: boolean) => { setOpenState(o); onOpenChange?.(o); }, [onOpenChange]);
  const enabledFrom = (from: number, step: 1 | -1) => {
    for (let i = from; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return i;
    return -1;
  };
  const openList = () => {
    if (disabled || !options.length) return;
    setActive(selectedIndex >= 0 ? selectedIndex : Math.max(enabledFrom(0, 1), 0));
    setOpen(true);
  };
  const close = useCallback(() => setOpen(false), [setOpen]);
  const choose = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    close();
    if (o.value !== value) onChange(o.value);
    btnRef.current?.focus();
  };

  // click outside (trigger and list both count as inside)
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      close();
    };
    document.addEventListener('mousedown', down, true);
    return () => document.removeEventListener('mousedown', down, true);
  }, [open, close]);

  // keep the active row in view
  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      if (!open) { openList(); return; }
      const step = k === 'ArrowDown' ? 1 : -1;
      const n = enabledFrom(active + step, step);
      if (n >= 0) setActive(n);
    } else if ((k === 'Home' || k === 'End') && open) {
      e.preventDefault();
      const n = k === 'Home' ? enabledFrom(0, 1) : enabledFrom(options.length - 1, -1);
      if (n >= 0) setActive(n);
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault(); // never submit the surrounding form from here
      if (open) choose(active); else openList();
    } else if (k === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); close(); } // keep the drawer open
    } else if (k === 'Tab') {
      if (open) close();
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + k.toLowerCase(), at: now };
      const q = typed.current.text;
      const start = open ? active : Math.max(selectedIndex, 0);
      const order = [...options.keys()].map((i) => (start + (q.length === 1 ? 1 : 0) + i) % options.length);
      const hit = order.find((i) => !options[i].disabled && options[i].text.toLowerCase().trimStart().startsWith(q));
      if (hit === undefined) return;
      if (open) setActive(hit); else if (options[hit].value !== value) onChange(options[hit].value);
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        id={fid}
        type="button"
        name={name}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${fid}-opt-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKey}
        onBlur={onBlur}
        {...aria}
        className={cx('flex min-w-0 items-center text-left focus:outline-none disabled:cursor-not-allowed', !disabled && 'cursor-pointer', className)}
      >
        <span className={cx('min-w-0 flex-1 truncate', !selected && 'text-fg-muted', valueClassName)}>
          {selected ? selected.label : (placeholder ?? '')}
        </span>
        {chevron && <Ic icon={IconChevronDown} size={chevron.size} className={cx('pointer-events-none shrink-0 transition-transform', open && 'rotate-180', chevron.className)} />}
      </button>
      {open && (
        <ListPanel anchorRef={btnRef} panelRef={panelRef}>
          <div
            id={listId}
            role="listbox"
            aria-labelledby={aria['aria-labelledby']}
            aria-label={aria['aria-labelledby'] ? undefined : (aria['aria-label'] ?? (textOf(selected?.label) || placeholder))}
            className="glass-strong flex max-h-[320px] flex-col items-stretch gap-[2px] overflow-y-auto overflow-x-clip rounded-t-chip p-[8px] shadow-menu"
          >
            {options.map((o, i) => {
              const isSel = i === selectedIndex;
              return (
                <div
                  key={`${o.value}-${i}`}
                  id={`${fid}-opt-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={isSel}
                  aria-disabled={o.disabled || undefined}
                  onMouseDown={(e) => e.preventDefault() /* keep focus on the trigger */}
                  onMouseEnter={() => !o.disabled && setActive(i)}
                  onClick={() => choose(i)}
                  className={cx(
                    'flex w-full items-center gap-[10px] rounded-t-field px-[12px] py-[10px] text-left text-[14px] leading-[20px]',
                    o.disabled ? 'cursor-not-allowed text-fg-disabled' : 'cursor-pointer',
                    isSel ? 'bg-brand-subtle font-medium text-fg' : !o.disabled && 'text-fg-2',
                    i === active && !isSel && !o.disabled && 'bg-subtle text-fg',
                  )}
                >
                  <span className="min-w-0 flex-1 break-words">{o.label}</span>
                  {isSel && <Ic icon={IconCheck} size={16} className="shrink-0 text-brand-text" />}
                </div>
              );
            })}
          </div>
        </ListPanel>
      )}
    </>
  );
}

/** Panel at least as wide as the trigger, 6px below it (flips above when there's no room), in a portal above drawers. */
function ListPanel({ anchorRef, panelRef, children }: {
  anchorRef: RefObject<HTMLElement>; panelRef: RefObject<HTMLDivElement>; children: ReactNode;
}) {
  const [pos, setPos] = useState<{ left: number; minWidth: number; maxWidth: number; top?: number; bottom?: number } | null>(null);
  const place = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const flip = below < 240 && r.top > below;
    const minWidth = Math.max(r.width, 160);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - minWidth - 8));
    const maxWidth = Math.max(minWidth, Math.min(520, window.innerWidth - left - 8));
    setPos(flip
      ? { left, minWidth, maxWidth, bottom: window.innerHeight - r.top + 6 }
      : { left, minWidth, maxWidth, top: r.bottom + 6 });
  }, [anchorRef]);
  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [place]);
  if (!pos) return null;
  return createPortal(
    // Portals bubble React events to their React parents (a row link, the drawer form): stop clicks here.
    <div ref={panelRef} className="fixed z-[60]" style={pos} onClick={(e) => e.stopPropagation()}>{children}</div>,
    document.body,
  );
}
