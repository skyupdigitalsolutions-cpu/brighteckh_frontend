// Decimal helpers for BR-04 quote money. BR-04 quote amounts are `numeric` RUPEES (decimal strings in responses,
// JSON numbers in requests) — not paise. Arithmetic is done on BigInt paise so no float rounding reaches the screen.
import { formatINR, paiseToRupeesInput } from '../../../lib/format';

const DEC = /^\s*(\d+)(?:\.(\d*))?\s*$/;

/** "9500" / "9500.5" / "9500.505" -> paise (half-up on the 3rd decimal). null when not a non-negative decimal. */
export function toPaise(v: string | null | undefined): bigint | null {
  if (v == null) return null;
  const m = DEC.exec(v);
  if (!m) return null;
  const frac = m[2] ?? '';
  let p = BigInt(m[1]) * 100n + BigInt((frac + '00').slice(0, 2));
  if ((frac[2] ?? '0') >= '5') p += 1n;
  return p;
}

/** paise -> "1234.50" (decimal string accepted by formatINR) — the shared src/lib/format.ts helper. */
export const paiseToDec = (p: bigint): string => paiseToRupeesInput(p);

export const formatPaiseBig = (p: bigint | null) => (p == null ? '—' : formatINR(paiseToDec(p)));

/** qty (decimal string, up to 4 dp) × unit price (paise) -> line paise, half-up. null if qty is not a decimal. */
export function lineTotalPaise(qty: string, unitPaise: bigint | null): bigint | null {
  if (unitPaise == null) return null;
  const m = DEC.exec(qty);
  if (!m) return null;
  const q4 = BigInt(m[1]) * 10000n + BigInt(((m[2] ?? '') + '0000').slice(0, 4));
  return (q4 * unitPaise + 5000n) / 10000n;
}

/** True for a valid positive/non-negative decimal string. */
export const isDecimal = (v: string) => DEC.test(v);

/** round(qty × unit price, 2) in PAISE for two decimal strings (the BR-06 PO line value: Σ round(qty × unit_price, 2)),
 *  exact on BigInt (no float drift). Both up to 4 dp; a value that is not a decimal counts as 0. */
export function decMulPaise(qty: string | null | undefined, price: string | null | undefined): bigint {
  const q = DEC.exec(qty ?? ''); const pr = DEC.exec(price ?? '');
  if (!q || !pr) return 0n;
  const q4 = BigInt(q[1]) * 10000n + BigInt(((q[2] ?? '') + '0000').slice(0, 4));
  const p4 = BigInt(pr[1]) * 10000n + BigInt(((pr[2] ?? '') + '0000').slice(0, 4));
  return (q4 * p4 + 50_000n) / 1_000_000n; // 8 dp -> 2 dp (paise), half-up
}
