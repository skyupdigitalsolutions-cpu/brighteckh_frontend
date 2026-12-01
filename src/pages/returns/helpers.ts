// Plain helpers shared by the BR-12 / BR-13 screens (kept out of the component files for fast refresh).
import type { Role } from '../../api/types';

/** Small "who did it": the API returns employee ids only (no names on these reads). */
/**
 * Actor name from the case read's `employee_names` map (id -> full name, resolved server-side, own company only).
 * "(you)" is appended for the signed-in employee; an id the server could not resolve shows as "unknown employee".
 */
export const who = (names: Record<string, string>, id: string | null | undefined, meId?: string) =>
  (!id ? '—' : `${names[id] ?? 'unknown employee'}${id === meId ? ' (you)' : ''}`);

/** Parse a positive quantity input (4 dp max, as the DTOs). null = invalid. */
export function parseQty(v: string): number | null {
  if (!/^\d+(\.\d{1,4})?$/.test(v.trim())) return null;
  const n = Number(v);
  return n > 0 ? n : null;
}

/** "₹1,234.50" input -> integer paise, or null. Accepts digits with up to 2 decimals. */
export function rupeesToPaise(v: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim().replace(/,/g, ''));
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
}

/** Today as YYYY-MM-DD in IST (the API's business dates). */
export function todayIst(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/** A fresh Idempotency-Key for one write attempt (retries of the same drawer submit reuse it). */
export const newKey = () => `ui-${crypto.randomUUID()}`;

/** Case list base path per role shell (BR-12). */
export const caseBase = (role: Role) => (role === 'SALES' ? '/s/returns' : role === 'FINANCE' ? '/f/returns' : '/p/returns');
/** Supplier return list base path per role shell (BR-13). */
export const srBase = (role: Role) => (role === 'FINANCE' ? '/f/supplier-ap/returns' : '/p/returns/supplier');
