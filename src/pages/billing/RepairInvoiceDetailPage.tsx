// F · Repair invoice / cash bill detail (BR-08, FINANCE; kit build). /f/repair-invoices/:invoiceId. Data: GET /invoices/:id.
// Actions (FINANCE): Record payment (POST /payments with this invoice allocated), Print (3 copies), Full credit note
// (POST /invoices/:id/credit-note: WARRANTY_FAILURE needs the failed job on this invoice within its warranty window, or
// INVOICE_CORRECTION). Allocations link to their receipts; a cancelling credit note links to its page.
import { printHref } from '../../print/href';
import { SendDocumentCard } from '../../ui/desktop/SendDocument';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { IconPrinter } from '@tabler/icons-react';
import { useMe } from '../../auth/AuthProvider';
import { enumLabel, formatDate, formatDateTime, formatPaise, formatQty, paiseOr0 } from '../../lib/format';
import { NextStepCard } from '../../ui/desktop/NextStepCard';
import {
  Badge, Button, ButtonLink, ChoiceChips, Drawer, FormErrors, Ic, InlineAlert, PageContent, PageHeader, SelectField, StatusPill,
  TextAreaField, useRequired, useToast,
} from '../../ui/desktop';
import { InvoiceLinesTable, TaxTotals, type InvoiceLineView } from '../supply/outward/invoice/parts';
import { Card, H2, KVBox, MiniHead, MiniRow, Muted, Td, Th, TId, TNum, TText } from '../supply/order/ui';
import { Facts } from '../returns/ui';
import { billingApi, rupeeTextToPaise, useBillingMutation, useRepairInvoice, type InvoiceDetail } from './api';
import { DetailFrame } from './ui';
import { RecordPaymentDrawer } from './ReceiptPages';
import { customerRefsLine } from '../../ui/references';

export function RepairInvoiceDetailPage() {
  const { invoiceId = '' } = useParams();
  const q = useRepairInvoice(invoiceId);
  return (
    <DetailFrame title="Invoice" q={q} backTo="/f/repair-invoices/register" backLabel="Back to the register">
      {() => <Detail inv={q.data!} />}
    </DetailFrame>
  );
}

type Alloc = { id: string; receipt_id: string; amount_paise: string; allocation_kind: string; allocated_at: string };

function Detail({ inv }: { inv: InvoiceDetail }) {
  const me = useMe();
  const loc = useLocation();
  const nav = useNavigate();
  const [issued] = useState(() => !!(loc.state as { issued?: boolean } | null)?.issued);
  useEffect(() => { if ((loc.state as { issued?: boolean } | null)?.issued) nav(loc.pathname, { replace: true, state: null }); }, [loc.pathname, loc.state, nav]);
  const [pay, setPay] = useState(false);
  const [cn, setCn] = useState(false);
  const finance = me.role === 'FINANCE';
  const cash = inv.bill_kind === 'CASH_BILL';
  const live = inv.invoice_status !== 'CANCELLED';
  const balance = paiseOr0(inv.balance_paise);
  const lines: InvoiceLineView[] = inv.lines.map((l) => ({
    key: l.id, description: l.description, hsn: l.hsn_sac, qty: formatQty(l.quantity, l.uom), rate: rupeeTextToPaise(l.unit_price), part: l.part_number, partSource: l.part_source,
    taxable: l.taxable_paise, cgstRate: l.cgst_rate, sgstRate: l.sgst_rate, igstRate: l.igst_rate,
  }));
  const allocations = ((inv as unknown as { allocations?: Alloc[] }).allocations ?? []);
  const creditNote = (inv as unknown as { credit_note?: { id: string; credit_note_number: string } | null }).credit_note ?? null;
  const base = finance ? '/f' : '';

  return (
    <>
      <PageHeader title={inv.invoice_number} meta={[`${cash ? 'Cash bill' : 'Tax invoice'} · repair · issued ${formatDateTime(inv.issued_at)}`, customerRefsLine(inv.customer_dc_refs, inv.customer_order_refs)].filter(Boolean).join(' · ')}
        action={finance ? <div className="flex items-center gap-[8px]">
          <ButtonLink kind="secondary" to={printHref.invoice(inv.id)} icon={<Ic icon={IconPrinter} size={18} />}>Print</ButtonLink>
          {live && <Button kind="secondary" onClick={() => setCn(true)}>Credit note</Button>}
          {live && balance > 0n && <Button onClick={() => setPay(true)}>Record payment</Button>}
        </div> : undefined} />
      <PageContent>
        {/* the invoiced job's next step (payment, then closed); payment opens the drawer on this page */}
        {live && inv.jobs.find((j) => j.is_live) && (
          <NextStepCard kind="JOB" id={inv.jobs.find((j) => j.is_live)!.job_id} compact actions={finance ? { RECORD_PAYMENT: () => setPay(true) } : {}} />
        )}
        {finance && live && <SendDocumentCard kind="INVOICE" documentId={inv.id} />}
        {issued && <InlineAlert tone="success" title={`${cash ? 'Cash bill' : 'Invoice'} issued · ${inv.invoice_number}`}>When it is paid in full, its jobs close automatically.</InlineAlert>}
        {!live && <InlineAlert tone="blocked" title="Cancelled by a credit note">{creditNote ? <Link className="underline" to={`${base}/credit-notes/${creditNote.id}`}>{creditNote.credit_note_number}</Link> : 'See the credit note.'} The jobs can be invoiced again.</InlineAlert>}
        <Card>
          <H2 right={<><StatusPill domain="invoiceStatus" value={inv.invoice_status} /><Badge tone="neutral" label={cash ? 'CASH BILL · NON-GST' : enumLabel(inv.tax_regime ?? '')} /></>}>{inv.invoice_number}</H2>
          <Facts items={[
            { label: 'Bill to', value: inv.customer_name },
            { label: 'GSTIN', value: cash ? 'Not registered' : inv.customer_gstin ?? '—' },
            { label: 'Place of supply', value: cash || !inv.place_of_supply_state_code ? '—' : `${inv.place_of_supply_state_name} (${inv.place_of_supply_state_code})` },
            { label: 'Invoice date', value: formatDate(inv.invoice_date) },
            { label: 'Due', value: `${formatDate(inv.due_date)} · ${inv.credit_days} days` },
          ]} />
          <InvoiceLinesTable lines={lines} codeLabel="SAC" />
          <TaxTotals regime={cash ? null : inv.tax_regime} lines={lines} sub={inv.sub_total_paise} cgst={inv.cgst_paise} sgst={inv.sgst_paise} igst={inv.igst_paise} total={inv.total_paise} words={inv.total_in_words} />
        </Card>
        <div className="flex w-full items-start gap-[20px]">
          <Card className="min-w-px flex-1">
            <H2>Jobs</H2>
            <MiniHead size="draft"><Th w={160}>Job</Th><Th w={200}>Challan</Th><Th grow>On this invoice</Th></MiniHead>
            {inv.jobs.map((j) => (
              <MiniRow key={j.id} size="draft">
                <Td w={160}><TId>{j.job_number}</TId></Td>
                <Td w={200}><TText>{String(j.challan_number ?? '—')}</TText></Td>
                <Td grow><TText>{j.is_live ? 'Yes' : 'Released by the credit note'}</TText></Td>
              </MiniRow>
            ))}
          </Card>
          <Card className="w-[420px] shrink-0">
            <H2>Payments</H2>
            <KVBox rows={[
              { label: 'Total', value: formatPaise(inv.total_paise), mono: true },
              { label: 'Paid', value: formatPaise(inv.amount_paid_paise), mono: true },
              { label: 'Balance', value: formatPaise(inv.balance_paise), mono: true },
            ]} />
            {allocations.length === 0 ? <Muted>No payment allocated yet.</Muted> : allocations.map((a) => (
              <MiniRow key={a.id} size="side">
                <Td grow>{finance ? <Link className="underline-offset-2 hover:underline" to={`/f/receipts/${a.receipt_id}`}><TText>{a.allocation_kind === 'CREDIT_NOTE_REVERSAL' ? 'Reversed by credit note' : 'Receipt'} · {formatDate(a.allocated_at)}</TText></Link> : <TText>{formatDate(a.allocated_at)}</TText>}</Td>
                <Td w={120} right><TNum>{formatPaise(a.amount_paise)}</TNum></Td>
              </MiniRow>
            ))}
          </Card>
        </div>
      </PageContent>
      {finance && <RecordPaymentDrawer open={pay} onClose={() => setPay(false)} customer={{ id: inv.customer_id, name: inv.customer_name }}
        invoice={{ id: inv.id, number: inv.invoice_number, balance: inv.balance_paise }} />}
      {finance && <CreditNoteDrawer open={cn} onClose={() => setCn(false)} inv={inv} />}
    </>
  );
}

function CreditNoteDrawer({ open, onClose, inv }: { open: boolean; onClose: () => void; inv: InvoiceDetail }) {
  const nav = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState<'WARRANTY_FAILURE' | 'INVOICE_CORRECTION' | null>(null);
  const [job, setJob] = useState('');
  const [reason, setReason] = useState('');
  const jobs = inv.jobs.filter((j) => j.is_live);
  const req = useRequired({
    code: { label: 'Reason type', value: code, message: 'Pick one' },
    job: { label: 'Failed job', value: job, when: code === 'WARRANTY_FAILURE' },
    reason: { label: 'Reason', value: reason },
  });
  const m = useBillingMutation(() => billingApi.creditNoteCreate(inv.id, {
    reason_code: code!, reason: reason.trim(), ...(code === 'WARRANTY_FAILURE' ? { failed_job_id: job } : {}),
  }));
  useEffect(() => { if (open) { setCode(null); setJob(jobs.length === 1 ? jobs[0].job_id : ''); setReason(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Full credit note" subtitle={`${inv.invoice_number} · ${formatPaise(inv.total_paise)}`}
      missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate(undefined, { onSuccess: (r) => { onClose(); toast({ title: 'Credit note issued' }); nav(`/f/credit-notes/${r.id}`); } });
      }}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button kind="danger" type="submit" busy={m.isPending} disabled={!req.ok}>Issue credit note</Button>
      </>}>
      <InlineAlert tone="blocked" title="This cancels the whole invoice">
        Any payment allocated to it goes back to the customer's receipts as unallocated credit, and its jobs can be invoiced again.
        It cannot be undone.
      </InlineAlert>
      <ChoiceChips label="Reason type" required value={code} onChange={setCode} error={req.error('code')}
        options={[{ value: 'WARRANTY_FAILURE', label: 'Warranty failure' }, { value: 'INVOICE_CORRECTION', label: 'Invoice correction' }]} />
      {code === 'WARRANTY_FAILURE' && (
        <SelectField label="Failed job" value={job} onChange={(e) => setJob(e.target.value)} placeholder="Pick the job that failed" {...req.bind('job')}
          helper="Must be within its warranty period from the delivery date.">
          {jobs.map((j) => <option key={j.job_id} value={j.job_id}>{j.job_number}</option>)}
        </SelectField>
      )}
      <TextAreaField label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}
