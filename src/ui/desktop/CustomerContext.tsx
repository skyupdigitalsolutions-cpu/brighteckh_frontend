// Carry-forward (14 Dec 2026): the customer as the MASTER holds it now, shown read-only wherever a role continues work on a
// record (quote builder, sales order, outward, job, support case). Nobody re-types it; a corrected phone / address / GSTIN shows
// everywhere. Pass the live `customer` object a detail read embeds (CustomerContext), or just `customerId` (GET /customers/:id).
// Issued invoices keep their own frozen GSTIN / place of supply and do NOT use this card.
import { useQuery } from '@tanstack/react-query';
import { http } from '../../api/http';
import type { components } from '../../api/schema';
import { GlassCard } from './Glass';
import { Badge } from './Badge';
import { cx } from './Icon';

export type CustomerCtx = components['schemas']['CustomerContext'];

/** GET /customers/:id mapped to the context shape (roles that may read the customer master). */
export function useCustomerContext(id: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['customer-context', id],
    enabled: !!id && enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<CustomerCtx> => {
      const c = (await http.get<Record<string, unknown>>(`/customers/${id}`)).data;
      return { ...(c as unknown as CustomerCtx), email: (c.primary_email as string | null) ?? null };
    },
  });
}

function Row({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="flex w-full items-start gap-[10px]">
      <span className="w-[120px] shrink-0 text-fg-2">{label}</span>
      <span className={cx('min-w-0 flex-1 text-fg [overflow-wrap:anywhere]', mono ? 'font-mono' : 'font-medium', !value && 'text-fg-muted')}>
        {value || '—'}
      </span>
    </div>
  );
}

export function CustomerContextCard({ customer, customerId, title = 'Customer', className, compact }: {
  customer?: CustomerCtx | null; customerId?: string | null; title?: string; className?: string; compact?: boolean;
}) {
  const q = useCustomerContext(customerId, !customer);
  const c = customer ?? q.data ?? null;
  const phone = [c?.mobile, c?.whatsapp && c.whatsapp !== c.mobile ? `WhatsApp ${c.whatsapp}` : null].filter(Boolean).join(' · ');
  const state = c?.state_code ? `${c.state_name ?? ''}${c.state_name ? ' ' : ''}(${c.state_code})` : null;
  const body = (
    <div data-testid="customer-context" className="flex w-full flex-col gap-[6px] text-[14px] leading-[20px]">
      {!c
        ? <p className="text-fg-muted">{q.isError ? 'Customer details couldn’t be loaded.' : 'Loading customer…'}</p>
        : (
          <>
            <div className="flex w-full items-center gap-[8px]">
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-fg">{c.customer_name}</span>
              {c.status !== 'APPROVED' && <Badge tone={c.status === 'PENDING_APPROVAL' ? 'progress' : 'blocked'} label={c.status === 'PENDING_APPROVAL' ? 'Pending approval' : c.status.replace(/_/g, ' ')} />}
            </div>
            <Row label="Code" value={c.customer_code} mono />
            {c.trade_name && <Row label="Trade name" value={c.trade_name} />}
            <Row label="Contact" value={c.contact_person} />
            <Row label="Phone" value={phone} mono />
            <Row label="Email" value={c.email} />
            {!compact && <Row label="Billing address" value={c.billing_address} />}
            <Row label="GSTIN" value={c.gstin} mono />
            {!compact && <Row label="State" value={state} />}
          </>
        )}
    </div>
  );
  return (
    <GlassCard strong radius="rounded-[24px]" className={cx('flex flex-col items-start gap-[10px] p-[20px]', className)}>
      <div className="flex w-full items-center gap-[8px]">
        <h2 className="min-w-px flex-1 text-[16px] font-semibold leading-[22px] text-fg">{title}</h2>
        <span className="text-[12px] text-fg-muted">From the customer master</span>
      </div>
      {body}
    </GlassCard>
  );
}
