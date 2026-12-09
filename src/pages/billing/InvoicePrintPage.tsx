// F · Invoice / cash bill print (BR-08; kit build). /f/repair-invoices/:invoiceId/print. Data: GET /invoices/:id/print ->
// { copies ORIGINAL / DUPLICATE / TRIPLICATE, document_title TAX INVOICE | CASH BILL, show_tax, document }. One sheet per copy,
// page break between them; printed with the browser. show_tax false = no GSTIN / place of supply / GST rows.
import { useParams } from 'react-router-dom';
import { IconPrinter } from '@tabler/icons-react';
import { formatDate, formatPaise, formatQty } from '../../lib/format';
import { Button, Ic, PageContent, PageHeader } from '../../ui/desktop';
import { rupeeTextToPaise, useInvoicePrint } from './api';
import { DetailFrame, PrintSheet } from './ui';

const COPY_LABEL: Record<string, string> = { ORIGINAL: 'Original for recipient', DUPLICATE: 'Duplicate for transporter', TRIPLICATE: 'Triplicate for supplier' };

export function InvoicePrintPage() {
  const { invoiceId = '' } = useParams();
  const q = useInvoicePrint(invoiceId);
  return (
    <DetailFrame title="Invoice print" q={q} backTo={`/f/repair-invoices/${invoiceId}`} backLabel="Back to the invoice">
      {() => {
        const p = q.data!;
        const d = p.document;
        const tax = p.show_tax;
        const lines = (d.lines ?? []) as { id: string; line_no: number; description: string; hsn_sac: string; quantity: string; uom: string; unit_price: string; taxable_paise: string; line_total_paise: string }[];
        const jobs = (d.jobs ?? []) as { job_number: string; challan_number?: unknown }[];
        return (
          <>
            <PageHeader className="print:hidden" title={d.invoice_number} meta={`${p.document_title} · ${p.copies.length} copies`}
              action={<Button icon={<Ic icon={IconPrinter} size={18} />} onClick={() => window.print()}>Print</Button>} />
            <PageContent>
              {p.copies.map((copy) => (
                <PrintSheet key={copy} title={p.document_title} copy={COPY_LABEL[copy] ?? copy} subtitle={d.invoice_number}>
                  <div className="grid grid-cols-2 gap-[24px] text-[13px] leading-[18px]">
                    <div className="flex flex-col gap-[2px]">
                      <p className="text-[12px] text-fg-2">Supplier</p>
                      <p className="font-semibold">{d.supplier_legal_name}</p>
                      <p className="whitespace-pre-line">{d.supplier_address}</p>
                      <p>GSTIN {d.supplier_gstin} · {d.supplier_state_name} ({d.supplier_state_code})</p>
                    </div>
                    <div className="flex flex-col gap-[2px]">
                      <p className="text-[12px] text-fg-2">Bill to</p>
                      <p className="font-semibold">{d.customer_name}</p>
                      {d.customer_address && <p className="whitespace-pre-line">{d.customer_address}</p>}
                      {tax && <p>GSTIN {d.customer_gstin ?? '—'}</p>}
                      {tax && d.place_of_supply_state_code && <p>Place of supply {d.place_of_supply_state_name} ({d.place_of_supply_state_code})</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-[32px] gap-y-[6px] text-[13px] leading-[18px]">
                    <span>Date <b>{formatDate(d.invoice_date)}</b></span>
                    <span>Due <b>{formatDate(d.due_date)}</b> ({d.credit_days} days)</span>
                    {jobs.length > 0 && <span>Jobs <b>{jobs.map((j) => j.job_number).join(', ')}</b></span>}
                    {jobs[0]?.challan_number != null && <span>Challan <b>{String(jobs[0].challan_number)}</b></span>}
                  </div>
                  <table className="w-full border-collapse text-[13px] leading-[18px]">
                    <thead><tr className="border-b border-line-strong text-left text-fg-2">
                      <th className="py-[6px] pr-[8px]">#</th><th className="pr-[8px]">Description</th>{tax && <th className="pr-[8px]">HSN/SAC</th>}
                      <th className="pr-[8px] text-right">Qty</th><th className="pr-[8px] text-right">Rate</th><th className="text-right">Taxable</th>
                    </tr></thead>
                    <tbody>
                      {lines.map((l) => (
                        <tr key={l.id} className="border-b border-line">
                          <td className="py-[6px] pr-[8px]">{l.line_no}</td>
                          <td className="pr-[8px]">{l.description}</td>
                          {tax && <td className="pr-[8px] font-mono">{l.hsn_sac}</td>}
                          <td className="pr-[8px] text-right">{formatQty(l.quantity, l.uom)}</td>
                          <td className="pr-[8px] text-right font-mono">{formatPaise(rupeeTextToPaise(l.unit_price))}</td>
                          <td className="text-right font-mono">{formatPaise(l.taxable_paise)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="ml-auto flex w-[320px] flex-col gap-[4px] text-[13px] leading-[18px]">
                    <Row k="Taxable value" v={formatPaise(d.sub_total_paise)} />
                    {tax && d.tax_regime === 'INTRA_STATE' && <><Row k="CGST" v={formatPaise(d.cgst_paise)} /><Row k="SGST" v={formatPaise(d.sgst_paise)} /></>}
                    {tax && d.tax_regime === 'INTER_STATE' && <Row k="IGST" v={formatPaise(d.igst_paise)} />}
                    <Row k="Total" v={formatPaise(d.total_paise)} strong />
                  </div>
                  <p className="text-[12px] leading-[16px] text-fg-2">{d.total_in_words}</p>
                  <div className="grid grid-cols-2 gap-[24px] pt-[24px] text-[12px] leading-[16px] text-fg-2">
                    <p>Customer's signature</p><p className="text-right">For {d.supplier_legal_name}</p>
                  </div>
                </PrintSheet>
              ))}
            </PageContent>
          </>
        );
      }}
    </DetailFrame>
  );
}

const Row = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className="flex justify-between gap-[16px]"><span className="text-fg-2">{k}</span><span className={strong ? 'font-mono font-semibold' : 'font-mono'}>{v}</span></div>
);
