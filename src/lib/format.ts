// Presentation-only formatting (Figma 00 · Foundations → "Numbers, currency and dates").
// The API returns decimals and bigints as STRINGS; never route them through JS floats.

const IST = 'Asia/Kolkata';

/** Indian digit grouping on an integer string: 12345678 -> 1,23,45,678 */
function groupIndian(intPart: string): string {
  const neg = intPart.startsWith('-');
  const d = neg ? intPart.slice(1) : intPart;
  if (d.length <= 3) return (neg ? '-' : '') + d;
  const last3 = d.slice(-3);
  const rest = d.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (neg ? '-' : '') + rest + ',' + last3;
}

/** Rupee DECIMAL (numeric rupee columns: BR-04 quotes, BR-06 PO prices) "124500.0000" -> "₹1,24,500.00" (2 dp, half-up on the string).
 *  Paise columns (*_paise) use formatPaise. */
export function formatINR(value: string | null | undefined): string {
  if (value == null || value === '') return '—';
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!m) return value;
  const [, sign, int, frac = ''] = m;
  let cents = BigInt(int) * 100n + BigInt((frac + '00').slice(0, 2));
  if ((frac[2] ?? '0') >= '5') cents += 1n;
  const i = (cents / 100n).toString();
  const f = (cents % 100n).toString().padStart(2, '0');
  return `${sign}₹${groupIndian(i)}.${f}`;
}

/** API paise (string / number / bigint) -> bigint, or null when missing or not an integer (a stale API, a half-loaded read,
 *  a 401 that left the query empty). NEVER throws: use this, not a raw BigInt(), on any value read from the API. */
export function paiseOrNull(v: unknown): bigint | null {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? BigInt(Math.trunc(v)) : null;
  if (typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) return BigInt(v.trim());
  return null;
}
/** Same, with 0n for a missing value: only for sums / comparisons where "nothing" really means zero. */
export const paiseOr0 = (v: unknown): bigint => paiseOrNull(v) ?? 0n;

/** THE money display formatter for paise. Integer paise (number, bigint or string) -> "₹1,24,500.00" (Indian grouping). */
export function formatPaise(paise: string | number | bigint | null | undefined): string {
  const p = paiseOrNull(paise);
  if (p == null) return '—';
  const neg = p < 0n;
  const a = neg ? -p : p;
  return `${neg ? '-' : ''}₹${groupIndian((a / 100n).toString())}.${(a % 100n).toString().padStart(2, '0')}`;
}

/** Integer paise -> "₹25,000" when whole rupees, else "₹25,000.50" (header lines drawn without paise, e.g. "Advance ₹25,000"). */
export function formatPaiseShort(paise: string | number | bigint | null | undefined): string {
  const p = paiseOrNull(paise);
  if (p == null) return '—';
  const a = p < 0n ? -p : p;
  const f = a % 100n;
  return `${p < 0n ? '-' : ''}₹${groupIndian((a / 100n).toString())}${f === 0n ? '' : `.${f.toString().padStart(2, '0')}`}`;
}

// ------------------------------------------------------------------ money INPUTS (rupees on screen, paise on the wire)
// The single place a rupee amount typed by a user becomes paise, and paise become an editable rupee value. Inputs always
// show / accept rupees ("25,000.50", "₹ 1000"); the API gets integer paise. Never show paise in an input.

/** Rupee text ("25,000.50", "₹1000", "7400.5") -> integer paise, without floats. null when not a valid amount (≤ 2 dp). */
export function rupeesToPaise(input: string): number | null {
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(input.replace(/[,\s₹]/g, ''));
  if (!m) return null;
  const p = BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0') || '0');
  return p > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(p);
}

/** Integer paise -> plain rupee text for an input's value / prefill: 100050 -> "1000.50" (no ₹, no grouping). */
export function paiseToRupeesInput(paise: string | number | bigint | null | undefined): string {
  const p = paiseOrNull(paise);
  if (p == null) return '';
  const a = p < 0n ? -p : p;
  return `${p < 0n ? '-' : ''}${a / 100n}.${(a % 100n).toString().padStart(2, '0')}`;
}

/** "7.0000" + "NOS" -> "7 NOS"; "2.5000" + "M" -> "2.5 M" (trim trailing zeros, keep grouping). */
export function formatQty(value: string | number | null | undefined, uom?: string | null): string {
  if (value == null || value === '') return '—';
  const s = String(value);
  const m = /^(-?\d+)(?:\.(\d*?))?0*$/.exec(s);
  const out = m ? groupIndian(m[1]) + (m[2] ? '.' + m[2] : '') : s;
  return uom ? `${out} ${uom}` : out;
}

const dtf = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});
const tf = new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: false });
const df = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric' });

/** ISO -> "04 Nov 2026, 10:42" in IST */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dtf.format(d); // en-GB: "04 Nov 2026, 10:42"
}
/** Format an API timestamp with an Intl formatter WITHOUT throwing: Intl.format(new Date('garbage')) throws RangeError
 *  ("Invalid time value") and would crash the screen. null / '' -> `empty`; an unparseable value is shown as given. */
export function fmtIso(f: Intl.DateTimeFormat, iso: string | null | undefined, empty = '—'): string {
  if (iso == null || iso === '') return empty;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : f.format(d);
}
export const formatTime = (iso: string | null | undefined) => fmtIso(tf, iso);
export const formatDate = (iso: string | null | undefined) => fmtIso(df, iso);

const dmtf = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});
const myf = new Intl.DateTimeFormat('en-GB', { timeZone: IST, month: 'short', year: 'numeric' });
const dmf = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short' });

/** Plain date "2026-11-10" (no time, no zone) -> "10 Nov". Read as a calendar date, never shifted by a timezone. */
export function formatDayMonth(date: string | null | undefined): string {
  if (!date) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? dmf.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))) : date;
}

/** ISO -> "05 Nov, 09:20" in IST (desktop register "Received" column, Figma 177:102734). */
export function formatDayTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return dmtf.format(d);
}
/** ISO / Date -> "Nov 2026" in IST (desktop date filter label). */
export const formatMonthYear = (d: string | Date) => (typeof d === 'string' ? fmtIso(myf, d) : Number.isNaN(d.getTime()) ? '—' : myf.format(d));

/** seconds -> "01:24:37" */
export function formatDuration(totalSeconds: number | string | null | undefined): string {
  const n = Math.max(0, Math.floor(Number(totalSeconds ?? 0)) || 0);
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
}

/** AWAITING_ASSIGNMENT -> "AWAITING ASSIGNMENT" (badge label rule). */
export const enumLabel = (v: string) => v.replace(/_/g, ' ');

/**
 * Inspection report versions are 0-based in the API (version_no 0 = the first version); Figma and users count from 1
 * ("version 1", "Return for v2"). Display only — always send / compare the API's version_no.
 */
export const displayVersion = (versionNo: number) => versionNo + 1;
