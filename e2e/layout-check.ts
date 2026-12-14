// Layout glitch checks run in the browser by the crawler (e2e/crawl.spec.ts) on every page, tab and opened drawer.
//   h-overflow:   an element whose content is wider than its box (scrollWidth > clientWidth), so it either pushes the page
//                 sideways or has content clipped off. Allowed: a contained scroll region (overflow-x auto / scroll, e.g. a
//                 TableCard) and everything inside it, and intentional truncation (text-overflow: ellipsis). Only the
//                 innermost overflowing element is reported, so one cause gives one issue.
//   page-hscroll: the page itself is wider than the viewport.
//   text-overlap: two text runs (line boxes of different text nodes, after clipping by their overflow ancestors) cover each
//                 other: more than 3px across and more than 40% of the shorter line's height (two lines of a tight-leading
//                 display title only graze each other's font box) — e.g. two labels drawn on top of each other, or a
//                 label / value row where a long value runs over its label.
//   squeezed-text: an element with its own text squeezed narrower than one short word (< 16px) while the text is longer than
//                 3 characters — a label column a long neighbour collapsed (flex `min-w-px flex-1` next to a `shrink-0
//                 whitespace-nowrap` value). When the spill is clipped the label silently disappears, so text-overlap
//                 can't see it. Texts of 3 characters or fewer (weekday ticks, badges, glyphs) are fine.
// `root` = a CSS selector (an open drawer: '[role="dialog"]') or null for the page (drawers, popovers and toasts excluded).
import type { Page } from '@playwright/test';

export type LayoutIssue = { kind: 'h-overflow' | 'page-hscroll' | 'text-overlap' | 'squeezed-text'; detail: string };

export async function layoutIssues(page: Page, root: string | null): Promise<LayoutIssue[]> {
  return page.evaluate((rootSel) => {
    const out: { kind: 'h-overflow' | 'page-hscroll' | 'text-overlap' | 'squeezed-text'; detail: string }[] = [];
    const rootEl = rootSel ? document.querySelector(rootSel) : document.body;
    if (!rootEl) return out;
    const css = (el: Element) => getComputedStyle(el);
    const describe = (el: Element) => {
      const cls = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 3).join('.');
      const text = ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 70);
      return `<${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}> "${text}"`;
    };
    // Page mode skips overlays: an open drawer, popovers, toasts (fixed-position layers over the page by design), and sticky
    // bars (the engineer action bar, sticky headers): page content scrolls UNDER them, which is not an overlap a user sees.
    const overlayCache = new Map<Element, boolean>();
    const inOverlay = (el: Element): boolean => {
      if (rootSel) return false;
      const hit = overlayCache.get(el);
      if (hit !== undefined) return hit;
      let r = false;
      if (el.closest('[role="dialog"]')) r = true;
      else if (el !== document.body && el.parentElement) r = ['fixed', 'sticky'].includes(css(el).position) || inOverlay(el.parentElement);
      overlayCache.set(el, r);
      return r;
    };
    const scrollsX = (el: Element) => { const o = css(el).overflowX; return o === 'auto' || o === 'scroll'; };
    const inScrollRegion = (el: Element) => {
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        if (scrollsX(a)) return true;
        if (a === rootEl) break;
      }
      return false;
    };
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const s = css(el);
      return s.visibility !== 'hidden' && s.display !== 'none';
    };

    if (!rootSel) {
      const se = document.scrollingElement ?? document.documentElement;
      if (se.scrollWidth > se.clientWidth + 1) out.push({ kind: 'page-hscroll', detail: `page is ${se.scrollWidth}px wide in a ${se.clientWidth}px viewport` });
    }

    // ---- horizontal overflow
    const flagged: HTMLElement[] = [];
    for (const el of Array.from(rootEl.querySelectorAll<HTMLElement>('*'))) {
      if (!(el instanceof HTMLElement) || el.closest('svg')) continue;
      if (el.clientWidth === 0 || el.scrollWidth <= el.clientWidth + 1) continue;
      if (inOverlay(el)) continue;
      const s = css(el);
      if (s.overflowX === 'auto' || s.overflowX === 'scroll' || s.textOverflow === 'ellipsis') continue;
      if (s.position === 'fixed' && !rootSel) continue;
      if (s.position === 'absolute' && el.clientWidth <= 1) continue; // sr-only text: a 1px box on purpose
      if (inScrollRegion(el) || !shown(el)) continue;
      // Decoration only (no text, nothing to click / type / see as an image), e.g. a timeline dot whose ring is drawn on
      // purpose past its box: nothing readable or usable can be lost.
      if (!(el.textContent ?? '').trim() && !el.querySelector('button, a, input, select, textarea, img, [role="button"]')) continue;
      flagged.push(el);
    }
    for (const el of flagged) {
      if (flagged.some((o) => o !== el && el.contains(o))) continue; // report the innermost only
      out.push({ kind: 'h-overflow', detail: `${describe(el)}: content ${el.scrollWidth}px in a ${el.clientWidth}px box` });
    }

    // ---- squeezed text (a label column collapsed by a long neighbour)
    const squeezed = new Set<Element>();
    for (const el of Array.from(rootEl.querySelectorAll<HTMLElement>('*'))) {
      if (!(el instanceof HTMLElement) || el.closest('svg') || inOverlay(el)) continue;
      const own = Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join('').trim();
      if (own.length <= 3 || !shown(el)) continue; // 'Fri', '12%', badges: short by design
      const w = el.getBoundingClientRect().width;
      if (w >= 16 || w === 0) continue;
      const s = css(el);
      if (s.position === 'absolute' || s.position === 'fixed') continue; // sr-only / visually-hidden text is 1px on purpose
      if (squeezed.size < 20) { squeezed.add(el); out.push({ kind: 'squeezed-text', detail: `${describe(el)}: squeezed to ${Math.round(w)}px wide` }); }
    }

    // ---- overlapping text
    type Run = { el: Element; node: Text; l: number; t: number; r: number; b: number; text: string };
    const runs: Run[] = [];
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      const text = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (!text || !el || el.closest('svg') || inOverlay(el)) continue;
      // visible area: intersect with every clipping ancestor; skip anything hidden or transparent on the way up
      const clip = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
      let hidden = false;
      for (let a: Element | null = el; a && a !== document.documentElement; a = a.parentElement) {
        const s = css(a);
        if (s.visibility === 'hidden' || s.opacity === '0' || s.display === 'none') { hidden = true; break; }
        if (a !== el || s.overflowX !== 'visible' || s.overflowY !== 'visible') {
          const ar = a.getBoundingClientRect();
          if (s.overflowX !== 'visible') { clip.l = Math.max(clip.l, ar.left); clip.r = Math.min(clip.r, ar.right); }
          if (s.overflowY !== 'visible') { clip.t = Math.max(clip.t, ar.top); clip.b = Math.min(clip.b, ar.bottom); }
        }
      }
      if (hidden) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const rc of Array.from(range.getClientRects())) {
        const box = { l: Math.max(rc.left, clip.l), t: Math.max(rc.top, clip.t), r: Math.min(rc.right, clip.r), b: Math.min(rc.bottom, clip.b) };
        if (box.r - box.l < 2 || box.b - box.t < 2) continue;
        runs.push({ el, node: n, ...box, text });
      }
    }
    runs.sort((a, b) => a.t - b.t);
    const seen = new Set<string>();
    for (let i = 0; i < runs.length && out.length < 40; i++) {
      const a = runs[i];
      for (let j = i + 1; j < runs.length && runs[j].t < a.b; j++) {
        const b = runs[j];
        if (a.node === b.node) continue;
        const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
        const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
        // Real collisions cover most of a line; two lines of one tight-leading title only graze (a few px of the font box).
        if (w <= 3 || h <= 0.4 * Math.min(a.b - a.t, b.b - b.t)) continue;
        const key = `${a.text}|${b.text}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ kind: 'text-overlap', detail: `"${a.text.slice(0, 40)}" overlaps "${b.text.slice(0, 40)}" (${Math.round(w)}×${Math.round(h)}px)` });
      }
    }
    return out;
  }, root);
}
