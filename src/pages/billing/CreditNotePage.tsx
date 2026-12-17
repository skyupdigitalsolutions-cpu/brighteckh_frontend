// F · Credit note (BR-08, FINANCE / MANAGEMENT read; kit build). /f/credit-notes/:creditNoteId. Data: GET /credit-notes/:id
// (full cancellation of one invoice; payments reversed back to the receipts). Sales-return partial credit notes keep their own
// page under Returns & credits.
import { PrintLink } from '../../print/PrintLink';
import { printHref } from '../../print/href';
import { Link, useParams } from 'react-router-dom';
import { formatDate, formatDateTime, formatPaise } from '../../lib/format';
import { InlineAlert, PageContent, PageHeader } from '../../ui/desktop';
import { Card, H2, KVBox, MiniHead, MiniRow, Muted, Td, Th, TNum, TText } from '../supply/order/ui';
import { Facts } from '../returns/ui';
import { useCreditNote } from './api';
import { invoiceHref } from './api';
import { DetailFrame } from './ui';

export function CreditNotePage() {
  const { creditNoteId = '' } = useParams();
  const q = useCreditNote(creditNoteId);
  return (
    <DetailFrame title="Credit note" q={q} backTo="/f/repair-invoices/register" backLabel="Back to invoices">
      {() => {
        const c = q.data!;
        const reasonLabel = c.reason_code === 'WARRANTY_FAILURE' ? 'Warranty failure' : c.reason_code === 'INVOICE_CORRECTION' ? 'Invoice correction' : 'Sales return';
        return (
          <>
            <PageHeader title={c.credit_note_number} meta={`${reasonLabel} · ${c.customer_name ?? ''} · issued ${formatDateTime(c.issued_at)}${c.issued_by_name ? ` by ${c.issued_by_name}` : ''}`}
              action={<PrintLink to={printHref.creditNote(c.id)} />} />
            <PageContent>
              {c.reason_code !== 'SALES_RETURN' && <InlineAlert tone="neutral" title="Full cancellation">The invoice is cancelled and its jobs can be invoiced again. Reversed payments stay on the receipts as unallocated customer credit.</InlineAlert>}
              <Card>
                <H2>Credit note</H2>
                <Facts items={[
                  { label: 'Invoice', value: <Link className="underline" to={invoiceHref(c.invoice_id, c.invoice_type ?? 'REPAIR')}>{c.invoice_number ?? 'Open invoice'}</Link> },
                  { label: 'Date', value: formatDate(c.credit_note_date) },
                  { label: 'Reason type', value: reasonLabel },
                  ...(c.failed_job_number ? [{ label: 'Failed job', value: c.failed_job_number }] : []),
                  ...(c.warranty_end_date ? [{ label: 'Warranty', value: `${formatDate(c.warranty_start_date)} to ${formatDate(c.warranty_end_date)}` }] : []),
                  ...(c.warranty_return_job_number ? [{ label: 'Warranty return job', value: c.warranty_return_job_number }] : []),
                ]} />
                <KVBox rows={[{ label: 'Reason', value: c.reason }]} />
                <KVBox rows={[
                  { label: 'Taxable', value: formatPaise(c.sub_total_paise), mono: true },
                  { label: 'CGST', value: formatPaise(c.cgst_paise), mono: true },
                  { label: 'SGST', value: formatPaise(c.sgst_paise), mono: true },
                  { label: 'IGST', value: formatPaise(c.igst_paise), mono: true },
                  { label: 'Total', value: formatPaise(c.total_paise), mono: true },
                  { label: 'Payments reversed', value: formatPaise(c.payments_reversed_paise), mono: true },
                ]} />
              </Card>
              <Card>
                <H2>Payment reversals</H2>
                {c.payment_reversals.length === 0 ? <Muted>Nothing had been paid on the invoice.</Muted> : (
                  <>
                    <MiniHead size="draft"><Th w={220}>Receipt</Th><Th grow>When</Th><Th w={140} right>Amount</Th></MiniHead>
                    {c.payment_reversals.map((a) => (
                      <MiniRow key={a.id} size="draft">
                        <Td w={220}><Link className="underline-offset-2 hover:underline" to={`/f/receipts/${a.receipt_id}`}><TText>Open receipt</TText></Link></Td>
                        <Td grow><TText>{formatDateTime(a.allocated_at)}</TText></Td>
                        <Td w={140} right><TNum>{formatPaise(String(a.amount_paise).replace('-', ''))}</TNum></Td>
                      </MiniRow>
                    ))}
                  </>
                )}
              </Card>
            </PageContent>
          </>
        );
      }}
    </DetailFrame>
  );
}
