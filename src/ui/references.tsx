// Carry-forward of reference numbers (backend 057, 29 Dec 2026). A customer PO / DC no., a supplier reference or a part number
// is typed ONCE at the step that owns it; every later screen READS it from the server (live, so a correction shows everywhere)
// and shows it read-only with where it came from. Never ask for one of these again on a downstream screen.
import type { ReactNode } from 'react';

/** Where a part number was entered (server `part_source` / `requested_part_source`). */
export const PART_SOURCE_LABEL: Record<string, string> = {
  QUOTE: 'quote line',
  ENQUIRY: 'Sales enquiry',
  SUPPLIER_QUOTE: 'supplier quote',
  ENGINEER_REQUEST: "engineer's request",
  ITEM_MASTER: 'Item Master',
};

export const partSourceLabel = (src?: string | null) => (src ? PART_SOURCE_LABEL[src] ?? src.toLowerCase() : null);

/** "P/N 6ES7-214 · from Item Master" (nothing when the server has no part number anywhere). */
export function PartNo({ part, source, prefix = 'P/N', className }: {
  part?: string | null; source?: string | null; prefix?: string; className?: string;
}) {
  if (!part) return null;
  const from = partSourceLabel(source);
  return (
    <span className={className ?? 'text-[12px] leading-[16px] text-fg-2'} data-testid="part-no" title={from ? `Entered on the ${from}` : undefined}>
      {prefix} <span className="font-mono text-fg">{part}</span>{from ? ` · from ${from}` : ''}
    </span>
  );
}

/** One read-only reference fact: "Customer PO  PO-4471  (from the sales order)". `value` null = shows an em dash. */
export function RefFact({ label, value, source, testId }: { label: string; value?: ReactNode; source?: string | null; testId?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-[2px]" data-testid={testId}>
      <span className="text-[12px] leading-[16px] text-fg-2">{label}</span>
      <span className="truncate font-mono text-[14px] leading-[20px] text-fg">{value || '—'}</span>
      {value && source ? <span className="text-[11px] leading-[14px] text-fg-2">from {source}</span> : null}
    </div>
  );
}

/** Distinct non-empty values joined for display ("SQ-1, SQ-2"); null when there is none. */
export const joinRefs = (xs: (string | null | undefined)[] | null | undefined) => {
  const v = [...new Set((xs ?? []).filter((x): x is string => !!x && !!x.trim()))];
  return v.length ? v.join(', ') : null;
};

/** "Supplier ref ACK-1 · supplier quote SQ-9" (null when Purchase recorded neither yet). */
export const supplierRefLine = (reference?: string | null, quoteRefs?: string[] | null) =>
  [reference ? `supplier ref ${reference}` : null, joinRefs(quoteRefs) ? `supplier quote ${joinRefs(quoteRefs)}` : null].filter(Boolean).join(' · ') || null;

type OrderRef = { customer_order_ref?: string | null; reference?: string | null; source_reference?: string | null };
/**
 * "Customer DC 4471 · customer PO PO-88" for an invoice header. DC numbers come live from the inward receipts
 * (`customer_dc_refs`); PO numbers from the invoice's own frozen `customer_order_refs` snapshot (legal copy, never re-read).
 */
export function customerRefsLine(dcRefs?: { customer_dc_number?: string | null }[] | null, orderRefs?: unknown) {
  const dc = joinRefs((dcRefs ?? []).map((r) => r.customer_dc_number));
  const po = joinRefs((Array.isArray(orderRefs) ? orderRefs as (OrderRef | string)[] : []).map((r) =>
    typeof r === 'string' ? r : r?.customer_order_ref ?? r?.reference ?? r?.source_reference ?? null));
  return [dc ? `customer DC ${dc}` : null, po ? `customer PO ${po}` : null].filter(Boolean).join(' · ') || null;
}

/** Supplier name + the PO's supplier references (acknowledgement ref, quote no.) Purchase recorded: read-only, live from the PO. */
export function SupplierRefsCell({ name, po, reference, quoteRefs }: { name: string; po?: string | null; reference?: string | null; quoteRefs?: string[] | null }) {
  const refs = [po ? `PO ${po}` : null, reference ? `ref ${reference}` : null, joinRefs(quoteRefs) ? `quote ${joinRefs(quoteRefs)}` : null].filter(Boolean).join(' · ');
  return (
    <div className="flex min-w-0 flex-col items-start gap-[2px] overflow-clip whitespace-nowrap">
      <p className="w-full truncate text-[14px] font-medium leading-[20px] text-fg">{name}</p>
      {refs && <p className="w-full truncate font-mono text-[12px] leading-[16px] text-fg-2" data-testid="supplier-refs" title={refs}>{refs}</p>}
    </div>
  );
}
