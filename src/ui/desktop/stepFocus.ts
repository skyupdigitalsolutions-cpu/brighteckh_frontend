// Next step deep links (§4z): a card button carries the step as `?step=KEY`; the target screen opens its drawer for KEY or scrolls to
// the section marked `data-step-anchor` that lists KEY.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Page-bound actions: an action `key` from the server -> open this page's drawer (instead of navigating to `href`). */
export type NextStepActions = Partial<Record<string, () => void>>;

export function anchorFor(k: string) {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-step-anchor]')).find((el) => (el.dataset.stepAnchor ?? '').split(/\s+/).includes(k));
}
export function focusAnchor(el: HTMLElement) {
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('ring-2', 'ring-accent');
  window.setTimeout(() => el.classList.remove('ring-2', 'ring-accent'), 1800);
}
/** The link target carries the step (`?step=KEY`): the destination scrolls to that section ({@link useStepFocus}) or opens its drawer. */
export function stepHref(href: string, key: string | null | undefined) {
  if (!key || /^https?:/.test(href)) return href;
  return `${href}${href.includes('?') ? '&' : '?'}step=${encodeURIComponent(key)}`;
}

/**
 * On arrival with `?step=KEY` (from a Next step button or a task link): calls the page's bound action for KEY if any, else scrolls to
 * and highlights the section marked `data-step-anchor="KEY"` once it has rendered (content may still be loading). Runs once per arrival.
 * Once handled, `step` is removed from the URL (history replace): a reload / Back / reopened tab must not fire a step that was done
 * already (30 Dec 2026: a stale `?step=CREATE_RFQ` re-opened an empty Create RFQ drawer after the RFQ existed). A hook that can't
 * handle the step (no action, no anchor on its screen) leaves it for the hook that can (the card and the tab both listen).
 */
export function useStepFocus(actions: NextStepActions = {}) {
  const [params, setParams] = useSearchParams();
  const step = params.get('step');
  useEffect(() => {
    if (!step) return;
    const consume = () => setParams((p) => { const n = new URLSearchParams(p); n.delete('step'); return n; }, { replace: true });
    if (actions[step]) { actions[step]!(); consume(); return; }
    let tries = 0;
    const t = window.setInterval(() => {
      const el = anchorFor(step);
      if (el || ++tries > 30) { window.clearInterval(t); if (el) { focusAnchor(el); consume(); } }
    }, 150);
    return () => window.clearInterval(t);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  return step;
}

