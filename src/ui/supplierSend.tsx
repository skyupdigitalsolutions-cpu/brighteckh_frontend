// "Send to supplier" kit (058, 29 Dec 2026): ONE pattern for asking suppliers for a quotation, used by the repair RFQ
// (/p/rfqs/:id, POST /rfqs/:id/supplier-invites) and the sales buy-to-order enquiry (/p/supply/enquiries/:id,
// POST /sales-enquiries/:id/supplier-rfq).
//   - SupplierMasterPicker: search + tick ACTIVE Supplier Master suppliers (no typed supplier name). Suppliers already asked are
//     shown ticked and locked.
//   - SendChannel: Email / WhatsApp.
//   - SendHowItWorks: the same explanation on both screens.
//   - QuoteRequestLine: "Sent to <supplier> · Email · 29 Dec, 14:05" + whether it really went out.
//   - sentSummary(): the toast after sending.
// Automatic sending is not live: the server logs each request to the notification outbox (SUPPRESSED while external messages are
// switched off) and the flow continues as if sent. Purchase talks to the supplier and records the quotation by hand.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { http } from '../api/http';
import { formatDayTime } from '../lib/format';
import { useDebouncedValue } from '../lib/useDebouncedValue';
import type { Page, Supplier } from '../pages/masters/api';
import { ChoiceChips, InlineAlert, SearchField, cx } from './desktop';
import { useState } from 'react';

export type SendChannelValue = 'EMAIL' | 'WHATSAPP';

export const CHANNEL_LABEL: Record<string, string> = { EMAIL: 'Email', WHATSAPP: 'WhatsApp' };

/** Latest quotation request on an invitation (QuoteRequestRow). */
export type QuoteRequest = {
  channel: string | null; status: string; status_reason?: string | null; requested_at: string; requested_by_name?: string | null;
  requests_count?: number;
};
/** One request logged by a send (SupplierQuoteRequestResult). */
export type QuoteRequestResult = { supplier_name: string; channel: string; status: string; will_send: boolean; blockers: string[] };

export function SupplierMasterPicker({ open, asked, picked, onToggle, disabled }: {
  open: boolean; asked: Set<string>; picked: Record<string, string>; onToggle: (s: Supplier) => void; disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim(), 250);
  const q = useQuery({
    queryKey: ['md', 'suppliers', 'rfq-pick', search],
    queryFn: () => http.get<Page<Supplier>>('/suppliers', { params: { page_size: 50, status: 'ACTIVE', ...(search ? { search } : {}) } }).then((r) => r.data),
    enabled: open, placeholderData: keepPreviousData,
  });
  const rows = q.data?.rows ?? [];
  return (
    <>
      <SearchField value={text} onChange={setText} width={472} placeholder="Search Supplier Master" label="Search suppliers" />
      <div role="group" aria-label="Suppliers" data-testid="supplier-picker" className="flex max-h-[340px] w-full flex-col gap-[6px] overflow-y-auto">
        {q.isPending ? <p className="text-[14px] text-fg-2">Loading suppliers…</p>
          : rows.length === 0 ? <p className="text-[14px] text-fg-2">No active supplier matches. Add suppliers in Stock › Suppliers.</p>
            : rows.map((s) => {
              const already = asked.has(s.id);
              const on = already || !!picked[s.id];
              return (
                <label key={s.id} className={cx('flex w-full cursor-pointer items-center gap-[12px] rounded-[14px] border px-[14px] py-[10px]',
                  on ? 'border-brand-border bg-brand-subtle' : 'border-line bg-surface hover:bg-subtle', already && 'cursor-default opacity-70')}>
                  <input type="checkbox" checked={on} disabled={already || disabled} onChange={() => onToggle(s)} className="h-[16px] w-[16px] accent-brand"
                    aria-label={s.display_name || s.legal_name} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{s.display_name || s.legal_name}</span>
                    <span className="truncate text-[12px] leading-[16px] text-fg-2">
                      {[s.supplier_code, s.contact_person, s.email || s.whatsapp || s.mobile].filter(Boolean).join(' · ')}{already ? ' · already asked' : ''}
                    </span>
                  </span>
                </label>
              );
            })}
      </div>
    </>
  );
}

/** Picked suppliers state for SupplierMasterPicker. */
export function usePickedSuppliers() {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const toggle = (s: Supplier) => setPicked((p) => {
    const n = { ...p };
    if (n[s.id]) delete n[s.id]; else n[s.id] = s.display_name || s.legal_name;
    return n;
  });
  return { picked, toggle, ids: Object.keys(picked), clear: () => setPicked({}) };
}

export function SendChannel({ value, onChange }: { value: SendChannelValue; onChange: (v: SendChannelValue) => void }) {
  return (
    <ChoiceChips label="Request the quotation by" value={value} onChange={onChange}
      options={[{ value: 'EMAIL', label: 'Email' }, { value: 'WHATSAPP', label: 'WhatsApp' }]} />
  );
}

export function SendHowItWorks() {
  return (
    <InlineAlert tone="neutral" title="How this works">
      Each supplier you tick is asked for a quotation by the channel you choose. Automatic sending isn't switched on yet, so the
      request is logged and the enquiry carries on as sent. Call or message the supplier, then record their quote here.
    </InlineAlert>
  );
}

const DELIVERED = new Set(['SENT']);

/** "Sent to <supplier> · Email · 29 Dec, 14:05" + "logged only" while nothing actually went out. */
export function QuoteRequestLine({ supplier, request, className }: { supplier: string; request: QuoteRequest | null | undefined; className?: string }) {
  if (!request) return <span className={cx('text-[12px] leading-[16px] text-fg-2', className)}>Asked before quotation requests were logged</span>;
  const how = request.channel ? CHANNEL_LABEL[request.channel] ?? request.channel : 'Email';
  const delivered = DELIVERED.has(request.status);
  return (
    <span className={cx('text-[12px] leading-[16px] text-fg-2', className)} data-testid="quote-request"
      title={delivered ? undefined : request.status_reason ?? 'Automatic sending is not switched on yet.'}>
      Sent to {supplier} · {how} · {formatDayTime(request.requested_at)}
      {(request.requests_count ?? 1) > 1 ? ` · asked ${request.requests_count} times` : ''}
      {delivered ? '' : ' · logged (automatic sending off)'}
    </span>
  );
}

/** Toast text after a send. */
export function sentSummary(requests: QuoteRequestResult[], channel: SendChannelValue) {
  const names = requests.map((r) => r.supplier_name);
  const who = names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
  const live = requests.some((r) => r.will_send);
  return {
    title: `Sent to ${who || 'the suppliers'}`,
    body: live
      ? `Quotation request queued by ${CHANNEL_LABEL[channel]}. Record each supplier's quote when it arrives.`
      : `Quotation request logged (${CHANNEL_LABEL[channel]}; automatic sending is off). Call or message them, then record each quote here.`,
  };
}
