// F · Preview + issue a repair invoice / cash bill for one dispatch batch (BR-08, FINANCE; kit build).
// /f/repair-invoices/new/:batchId. Data: GET /dispatch-batches/:id (jobs still to bill) -> POST /invoices/preview (server lines,
// GST, totals; bill kind picked from the customer's GSTIN when not chosen) -> POST /invoices (issue; numbers from the FY series).
// Lines are the accepted quote lines: Finance cannot edit amounts. Credit days default to the customer's, overridable here.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { formatDate, formatQty } from '../../lib/format';
import { Badge, Button, ChoiceChips, ErrorState, FormErrors, InlineAlert, PageContent, PageHeader, TextInput, errorBody } from '../../ui/desktop';
import { Card, H2, Muted } from '../supply/order/ui';
import { Facts } from '../returns/ui';
import { InvoiceLinesTable, TaxTotals, type InvoiceLineView } from '../supply/outward/invoice/parts';
import { billingApi, rupeeTextToPaise, useBatch, useBillingMutation, type BillKind, type InvoiceBody } from './api';
import { Check, DetailFrame } from './ui';
import { useQuery } from '@tanstack/react-query';
import { customerRefsLine } from '../../ui/references';

type PreviewLine = {
  line_no: number; job_id: string; description: string; hsn_sac: string; quantity: string | number; uom: string; unit_price: string | number;
  part_number?: string | null; part_source?: string | null;
  taxable_paise: number | string; cgst_rate: string | number; sgst_rate: string | number; igst_rate: string | number;
};

export function RepairInvoicePreviewPage() {
  const { batchId = '' } = useParams();
  const q = useBatch(batchId);
  return (
    <DetailFrame title="New repair invoice" q={q} backTo="/f/repair-invoices" backLabel="Back to the queue">
      {() => <Preview batchId={batchId} />}
    </DetailFrame>
  );
}

function Preview({ batchId }: { batchId: string }) {
  const nav = useNavigate();
  const b = useBatch(batchId).data!;
  const open = b.jobs.filter((j) => !j.invoice_id && !j.waived);
  const [picked, setPicked] = useState<string[]>(() => open.map((j) => j.job_id));
  const [kind, setKind] = useState<BillKind | null>(null);
  const [days, setDays] = useState('');
  const daysNum = days.trim() === '' ? undefined : /^\d{1,3}$/.test(days.trim()) ? Number(days.trim()) : NaN;
  const body: InvoiceBody = useMemo(() => ({
    job_ids: picked, ...(kind ? { bill_kind: kind } : {}), ...(daysNum !== undefined && !Number.isNaN(daysNum) ? { credit_days: daysNum } : {}),
  }), [picked, kind, daysNum]);
  const pq = useQuery({
    queryKey: ['billing', 'preview', body], queryFn: () => billingApi.preview(body),
    enabled: picked.length > 0 && !Number.isNaN(daysNum), retry: false, refetchOnWindowFocus: false,
  });
  // The first preview (no kind chosen) tells us the kind the customer's GSTIN allows; then it is sent explicitly on issue.
  useEffect(() => { if (!kind && pq.data) setKind(pq.data.bill_kind); }, [kind, pq.data]);
  const issue = useBillingMutation(() => billingApi.issue({ ...body, bill_kind: kind ?? pq.data?.bill_kind ?? 'TAX_INVOICE' }));
  const p = pq.data;
  const lines: InvoiceLineView[] = ((p?.lines ?? []) as unknown as PreviewLine[]).map((l) => ({
    key: `${l.job_id}-${l.line_no}`, description: l.description, hsn: l.hsn_sac, qty: formatQty(String(l.quantity), l.uom), part: l.part_number, partSource: l.part_source,
    rate: rupeeTextToPaise(String(l.unit_price)), taxable: String(l.taxable_paise), cgstRate: String(l.cgst_rate), sgstRate: String(l.sgst_rate),
    igstRate: String(l.igst_rate),
  }));
  const cust = (p?.customer ?? {}) as { name?: string; gstin?: string | null };
  const pos = (p?.place_of_supply ?? {}) as { state_code?: string | null; state_name?: string | null };
  const missing = [picked.length === 0 && 'At least one job', Number.isNaN(daysNum) && 'Credit days (whole days)'].filter(Boolean) as string[];
  const canIssue = !!p && !pq.isFetching && missing.length === 0;

  return (
    <>
      <PageHeader title="New repair invoice" meta={[b.customer_name ?? '', `challan ${b.delivery_challan?.challan_number ?? '—'}`, customerRefsLine(p?.customer_dc_refs, p?.customer_order_refs)].filter(Boolean).join(' · ')}
        action={<Button busy={issue.isPending} disabled={!canIssue}
          onClick={() => issue.mutate(undefined, { onSuccess: (inv) => nav(`/f/repair-invoices/${inv.id}`, { state: { issued: true } }) })}>
          {kind === 'CASH_BILL' ? 'Issue cash bill' : 'Issue invoice'}
        </Button>} />
      <PageContent>
        {open.length === 0 && <InlineAlert tone="neutral" title="Nothing left to bill on this batch">Every job is already invoiced or waived.</InlineAlert>}
        {missing.length > 0 && open.length > 0 && <p className="text-[14px] leading-[20px] text-st-blocked-fg">Still needed: {missing.join(', ')}</p>}
        <Card>
          <H2>Jobs on this invoice</H2>
          <div className="flex flex-col gap-[8px]">
            {open.map((j) => (
              <label key={j.job_id} className="flex items-center gap-[10px] text-[14px] leading-[20px] text-fg">
                <Check label={`Include ${j.job_number}`} checked={picked.includes(j.job_id)}
                  onChange={(v) => setPicked((s) => (v ? [...s, j.job_id] : s.filter((x) => x !== j.job_id)))} />
                <span className="font-mono text-[13px] font-medium">{j.job_number}</span>
                <span className="text-fg-2">{[j.assembly_name, j.serial_number && `S/N ${j.serial_number}`].filter(Boolean).join(' · ')}</span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-start gap-[24px]">
            <ChoiceChips label="Bill as" value={kind} onChange={setKind} options={[{ value: 'TAX_INVOICE', label: 'Tax invoice (GST)' }, { value: 'CASH_BILL', label: 'Cash bill (no GST)' }]}
              helper="A customer without a GSTIN gets a cash bill; a customer with one gets a tax invoice." />
            <TextInput className="w-[200px]" label="Credit days" placeholder={p ? String(p.credit_days) : 'Customer default'} value={days}
              onChange={(e) => setDays(e.target.value)} error={Number.isNaN(daysNum) ? 'Whole days, e.g. 30' : null} helper="Empty = the customer's terms" />
          </div>
        </Card>
        <Card>
          <H2 right={p ? <Badge tone="neutral" label={p.bill_kind === 'CASH_BILL' ? 'CASH BILL · NON-GST' : p.tax_regime === 'INTER_STATE' ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'} /> : undefined}>Preview</H2>
          {pq.isError ? (
            <ErrorState title="The server refused this invoice" body={errorBody(pq.error)} onRetry={() => pq.refetch()} retrying={pq.isFetching} />
          ) : !p ? <Muted>{picked.length ? 'Preparing the preview…' : 'Tick at least one job.'}</Muted> : (
            <>
              <Facts items={[
                { label: 'Bill to', value: cust.name ?? b.customer_name ?? '—' },
                { label: 'GSTIN', value: p.bill_kind === 'CASH_BILL' ? 'Not registered' : cust.gstin ?? '—' },
                { label: 'Place of supply', value: pos.state_code ? `${pos.state_name ?? ''} (${pos.state_code})` : '—' },
                { label: 'Invoice date', value: formatDate(p.invoice_date) },
                { label: 'Due', value: `${formatDate(p.due_date)} · ${p.credit_days} days` },
              ]} />
              <InvoiceLinesTable lines={lines} codeLabel="SAC" />
              <TaxTotals regime={p.bill_kind === 'CASH_BILL' ? null : p.tax_regime} lines={lines} sub={String(p.sub_total_paise)} cgst={String(p.cgst_paise)}
                sgst={String(p.sgst_paise)} igst={String(p.igst_paise)} total={String(p.total_paise)} words={p.total_in_words} />
            </>
          )}
          <FormErrors error={issue.error} />
        </Card>
      </PageContent>
    </>
  );
}
