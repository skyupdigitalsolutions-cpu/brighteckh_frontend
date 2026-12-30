// Date bounds (30 Dec 2026, product owner), the same rule the API enforces (brightech-jms src/common/validation/date-bounds.ts):
//   - 'future' = a PLAN (needed-by, expected delivery / arrival / return, valid-until, holiday): today or later;
//   - 'past'   = a RECORD of something that happened (received, dated, delivered, paid, acknowledged, invoiced…): today or earlier.
// A date that is not clearly a plan is a record, so 'past' is the default of the kit DateField. "Today" / "now" are India time.
export type DateBound = 'past' | 'future' | 'none';

const ist = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', hourCycle: 'h23', ...opts });

/** Today in India, YYYY-MM-DD (a date input's value format). */
export function todayIst(): string {
  return ist({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Now in India to the minute, YYYY-MM-DDTHH:mm (a datetime-local input's value format). */
export function nowIstMinute(): string {
  const p = Object.fromEntries(ist({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const edge = (withTime?: boolean) => (withTime ? nowIstMinute() : todayIst());
const later = (a?: string, b?: string) => (!a ? b : !b ? a : a > b ? a : b);
const earlier = (a?: string, b?: string) => (!a ? b : !b ? a : a < b ? a : b);

/** min / max for a date input: the bound, tightened by any extra min / max the screen passes (e.g. "after dispatch"). */
export function dateLimits(bound: DateBound, withTime?: boolean, extra: { min?: string; max?: string } = {}): { min?: string; max?: string } {
  if (bound === 'future') return { min: later(edge(withTime), extra.min), max: extra.max };
  if (bound === 'past') return { min: extra.min, max: earlier(edge(withTime), extra.max) };
  return { min: extra.min, max: extra.max };
}

/** Plain message when a typed value breaks the bound (the picker itself already greys those days out), else null. */
export function dateBoundError(value: unknown, bound: DateBound, withTime?: boolean): string | null {
  if (typeof value !== 'string' || !value || bound === 'none') return null;
  const v = withTime ? value.slice(0, 16) : value.slice(0, 10);
  const e = edge(withTime);
  if (bound === 'past' && v > e) return withTime ? "Can't be later than now." : "Can't be in the future.";
  if (bound === 'future' && v < e) return withTime ? "Can't be earlier than now." : "Can't be in the past.";
  return null;
}
