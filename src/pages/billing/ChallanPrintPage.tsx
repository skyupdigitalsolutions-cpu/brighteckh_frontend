// Delivery challan print view (BR-08 Job Work DC, kit build). /p/dispatch/:batchId/challan. Data: GET /dispatch-batches/:id ->
// GET /delivery-challans/:id (consignor / consignee / carrier / lines snapshots frozen at dispatch). Printed with the browser.
import { useParams } from 'react-router-dom';
import { IconPrinter } from '@tabler/icons-react';
import { formatDate } from '../../lib/format';
import { Button, Ic, PageContent, PageHeader } from '../../ui/desktop';
import { useBatch, useChallan } from './api';
import { DetailFrame, PrintSheet } from './ui';

type Party = { legal_name?: string; name?: string; gstin?: string | null; state_code?: string | null; state_name?: string | null; address?: string | null; customer_code?: string };
type Line = { line_no: number; job_number: string; assembly_code?: string; assembly_name?: string; serial_number?: string | null; quantity: number; uom: string; nature?: string };

export function ChallanPrintPage() {
  const { batchId = '' } = useParams();
  const bq = useBatch(batchId);
  const cq = useChallan(bq.data?.delivery_challan?.id);
  const q = bq.isError || !bq.data?.delivery_challan ? bq : cq;
  return (
    <DetailFrame title="Delivery challan" q={{ ...q, isPending: bq.isPending || (!!bq.data?.delivery_challan && cq.isPending) }} backTo={`/p/dispatch/${batchId}`} backLabel="Back to the batch">
      {() => {
        const dc = cq.data;
        if (!dc) return <><PageHeader title="Delivery challan" /><PageContent><p className="text-[14px] text-fg-2">This batch has not been dispatched, so it has no challan yet.</p></PageContent></>;
        const from = dc.consignor_snapshot as unknown as Party;
        const to = dc.consignee_snapshot as unknown as Party;
        const carrier = dc.carrier_snapshot as unknown as { carrier_name?: string; carrier_reference?: string | null };
        const lines = dc.lines_snapshot as unknown as Line[];
        return (
          <>
            <PageHeader className="print:hidden" title={dc.challan_number} meta="Delivery challan · job work"
              action={<Button icon={<Ic icon={IconPrinter} size={18} />} onClick={() => window.print()}>Print</Button>} />
            <PageContent>
              <PrintSheet title="DELIVERY CHALLAN" subtitle="Job work: customer-owned equipment returned after repair. Not a sale.">
                <div className="grid grid-cols-2 gap-[24px] text-[13px] leading-[18px]">
                  <PartyBox title="From" p={from} name={from.legal_name} />
                  <PartyBox title="To" p={to} name={to.name} />
                </div>
                <div className="flex flex-wrap gap-x-[32px] gap-y-[6px] text-[13px] leading-[18px]">
                  <span>Challan no. <b className="font-mono">{dc.challan_number}</b></span>
                  <span>Date <b>{formatDate(dc.challan_date)}</b></span>
                  <span>Carrier <b>{carrier.carrier_name ?? '—'}</b>{carrier.carrier_reference ? ` · ${carrier.carrier_reference}` : ''}</span>
                </div>
                <table className="w-full border-collapse text-[13px] leading-[18px]">
                  <thead><tr className="border-b border-line-strong text-left text-fg-2">
                    <th className="py-[6px] pr-[8px]">#</th><th className="pr-[8px]">Job</th><th className="pr-[8px]">Equipment</th><th className="pr-[8px]">Serial</th><th className="text-right">Qty</th>
                  </tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.line_no} className="border-b border-line">
                        <td className="py-[6px] pr-[8px]">{l.line_no}</td>
                        <td className="pr-[8px] font-mono">{l.job_number}</td>
                        <td className="pr-[8px]">{[l.assembly_code, l.assembly_name].filter(Boolean).join(' · ')}</td>
                        <td className="pr-[8px]">{l.serial_number ?? '—'}</td>
                        <td className="text-right">{l.quantity} {l.uom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="grid grid-cols-2 gap-[24px] pt-[32px] text-[12px] leading-[16px] text-fg-2">
                  <p>Receiver's signature and date</p><p className="text-right">For {from.legal_name ?? ''}</p>
                </div>
              </PrintSheet>
            </PageContent>
          </>
        );
      }}
    </DetailFrame>
  );
}

function PartyBox({ title, p, name }: { title: string; p: Party; name?: string }) {
  return (
    <div className="flex flex-col gap-[2px]">
      <p className="text-[12px] text-fg-2">{title}</p>
      <p className="font-semibold text-fg">{name ?? '—'}</p>
      {p.address && <p className="whitespace-pre-line text-fg">{p.address}</p>}
      <p className="text-fg">GSTIN {p.gstin ?? 'not registered'}{p.state_code ? ` · State ${p.state_name ?? ''} (${p.state_code})` : ''}</p>
    </div>
  );
}
