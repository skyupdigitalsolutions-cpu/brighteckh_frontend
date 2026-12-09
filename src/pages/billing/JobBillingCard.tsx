// S · Job billing + no-charge waiver (BR-08, SALES; kit build). Shown on the Sales quote page for the quote's job.
// Data: GET /jobs/:id/billing (dispatch batch, challan, delivery, live invoice + balance, waiver). Action: "Close with no charge"
// = POST /jobs/:id/waiver (SALES only; refused if the job is on a live invoice). It CLOSES the job and nothing is ever billed.
import { useState } from 'react';
import { useMe } from '../../auth/AuthProvider';
import { formatDate, formatPaise } from '../../lib/format';
import { Button, InlineAlert, StatusPill, errorBody, useToast } from '../../ui/desktop';
import { Card, H2, Muted } from '../supply/order/ui';
import { Facts, ReasonDrawer } from '../returns/ui';
import { billingApi, useBillingMutation, useJobBilling } from './api';

export function JobBillingCard({ jobId, jobNumber }: { jobId: string; jobNumber?: string | null }) {
  const me = useMe();
  const toast = useToast();
  const q = useJobBilling(jobId);
  const [open, setOpen] = useState(false);
  const m = useBillingMutation((reason: string) => billingApi.waive(jobId, reason));
  const b = q.data;
  const waived = !!b?.waiver_id;
  const invoiced = !!b?.invoice_id && b.invoice_status !== 'CANCELLED';
  const closed = b?.job_status === 'CLOSED' || b?.job_status === 'CANCELLED';
  const canWaive = me.role === 'SALES' && !!b && !waived && !invoiced && !closed;
  return (
    <Card>
      <H2 right={canWaive ? <Button kind="secondary" onClick={() => setOpen(true)}>Close with no charge</Button> : b?.job_status ? <StatusPill domain="job" value={b.job_status} /> : undefined}>
        Billing{jobNumber ? ` · ${jobNumber}` : ''}
      </H2>
      {q.isPending ? <Muted>Loading billing…</Muted> : q.isError ? <Muted>{errorBody(q.error)}</Muted> : !b ? null : (
        <>
          {waived && <InlineAlert tone="neutral" title="Closed with no charge">This job was waived. Nothing will be invoiced for it.</InlineAlert>}
          <Facts items={[
            { label: 'Dispatch', value: b.challan_number ? `${b.challan_number}${b.dispatch_date ? ` · ${formatDate(b.dispatch_date)}` : ''}` : b.dispatch_batch_id ? 'Batch not dispatched yet' : 'Not dispatched' },
            { label: 'Delivered', value: b.delivered_on ? formatDate(b.delivered_on) : '—' },
            { label: 'Invoice', value: b.invoice_number ? `${b.invoice_number} · ${(b.invoice_status ?? '').replace(/_/g, ' ').toLowerCase()}` : waived ? 'Waived' : 'Not invoiced' },
            ...(b.invoice_number ? [{ label: 'Balance', value: `${formatPaise(b.balance_paise ?? '0')}${b.due_date ? ` · due ${formatDate(b.due_date)}` : ''}` }] : []),
          ]} />
        </>
      )}
      <ReasonDrawer
        open={open} onClose={() => setOpen(false)} title="Close the job with no charge" subtitle={jobNumber ?? undefined} danger
        label="Reason" placeholder="Why the customer is not being charged (goodwill, warranty repair, …)" submitLabel="Close with no charge"
        busy={m.isPending} error={m.error}
        run={(reason) => m.mutateAsync(reason).then(() => toast({ title: 'Job closed with no charge' }))}
      >
        <InlineAlert tone="blocked" title="This closes the job and it can never be invoiced">
          Use it only when the customer is not paying for this repair. It cannot be undone, and a job already on an invoice cannot be waived.
        </InlineAlert>
      </ReasonDrawer>
    </Card>
  );
}
