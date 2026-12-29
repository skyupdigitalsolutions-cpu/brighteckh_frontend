// P · Dispatch batch detail (BR-08, kit build). /p/dispatch/:batchId. Data: GET /dispatch-batches/:id (jobs, challan, POD).
//   DRAFT       -> "Dispatch" drawer (carrier reference) = POST /:id/dispatch: issues the Job Work delivery challan in the same step.
//   DISPATCHED  -> "Record delivery" drawer = POST /:id/proof-of-delivery (received by, when, optional signed POD upload, remarks).
//   Challan     -> /print/dispatch-challan/:batchId (shell-free print view).
// Nothing is posted to stock: this is customer-owned equipment going back.
import { printHref } from '../../print/href';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconPrinter, IconTruckDelivery } from '@tabler/icons-react';
import { useMe } from '../../auth/AuthProvider';
import { minuteInputToIso } from '../../lib/datetime';
import { formatDate, formatDateTime } from '../../lib/format';
import {
  Button, ButtonLink, DateField, Drawer, FormErrors, Ic, InlineAlert, PageContent, PageHeader, StatusPill, TextAreaField, TextInput,
  useRequired, useToast,
} from '../../ui/desktop';
import { useEvidence } from '../supply/order/evidence';
import { Card, EvidenceUpload, H2, KVBox, MiniHead, MiniRow, Muted, Td, Th, TId, TStrong, TText } from '../supply/order/ui';
import { Facts } from '../returns/ui';
import { billingApi, useBatch, useBillingMutation, type BatchDetail } from './api';
import { DetailFrame } from './ui';
import { EvidenceLink } from '../../ui/desktop/Evidence';

export function BatchDetailPage() {
  const { batchId = '' } = useParams();
  const q = useBatch(batchId);
  return (
    <DetailFrame title="Dispatch batch" q={q} backTo="/p/dispatch/batches" backLabel="Back to batches">
      {() => <Detail b={q.data!} />}
    </DetailFrame>
  );
}

function Detail({ b }: { b: BatchDetail }) {
  const me = useMe();
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [podOpen, setPodOpen] = useState(false);
  const dc = b.delivery_challan;
  const pod = b.proof_of_delivery;
  const stage = pod ? 'DELIVERED' : b.batch_status;
  const purchase = me.role === 'PURCHASE';
  const action = !purchase ? undefined : b.batch_status === 'DRAFT'
    ? <Button icon={<Ic icon={IconTruckDelivery} size={18} />} onClick={() => setDispatchOpen(true)}>Dispatch</Button>
    : !pod ? <Button onClick={() => setPodOpen(true)}>Record delivery</Button> : undefined;

  return (
    <>
      <PageHeader title={dc?.challan_number ?? 'Dispatch batch (draft)'} meta={`${b.customer_name ?? 'Customer'} · ${b.jobs.length} job${b.jobs.length === 1 ? '' : 's'}`} action={action} />
      <PageContent>
        {b.batch_status === 'DRAFT' && (
          <InlineAlert tone="neutral" title="Not dispatched yet">
            Dispatching issues the delivery challan and fixes the batch. Jobs cannot be added or removed afterwards.
          </InlineAlert>
        )}
        <Card>
          <H2 right={<StatusPill domain="dispatchStage" value={stage} />}>Batch</H2>
          <Facts items={[
            { label: 'Customer', value: b.customer_name ?? '—' },
            { label: 'Carrier', value: `${b.carrier_name}${b.carrier_reference ? ` · ${b.carrier_reference}` : ''}` },
            { label: 'Created', value: `${formatDateTime(b.created_at)}${b.created_by_name ? ` · ${b.created_by_name}` : ''}` },
            { label: 'Dispatched', value: b.dispatched_at ? `${formatDateTime(b.dispatched_at)}${b.dispatched_by_name ? ` · ${b.dispatched_by_name}` : ''}` : '—' },
          ]} />
          <KVBox rows={[{ label: 'Destination', value: b.destination_address }]} />
        </Card>
        <Card>
          <H2>Jobs</H2>
          <MiniHead size="draft"><Th w={150}>Job</Th><Th grow>Equipment</Th><Th w={140}>Job status</Th><Th w={200}>Billing</Th></MiniHead>
          {b.jobs.map((j) => (
            <MiniRow key={j.id} size="draft">
              <Td w={150}>{purchase ? <Link to={`/p/jobs/${j.job_id}/repair-test`} className="underline-offset-2 hover:underline"><TId>{j.job_number}</TId></Link> : <TId>{j.job_number}</TId>}</Td>
              <Td grow>
                <span className="flex min-w-px flex-col">
                  <TStrong>{[j.assembly_name, j.serial_number && `S/N ${j.serial_number}`].filter(Boolean).join(' · ') || '—'}</TStrong>
                  {/* 057: customer DC / PO, read live from the inward receipt and the customer's authorisation */}
                  {(j.customer_dc_number || j.customer_order_ref) && (
                    <span className="truncate font-mono text-[12px] leading-[16px] text-fg-2" data-testid="batch-job-refs">
                      {[j.customer_dc_number && `Customer DC ${j.customer_dc_number}`, j.customer_order_ref && `PO ${j.customer_order_ref}`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              </Td>
              <Td w={140}>{j.job_status ? <StatusPill domain="job" value={j.job_status} /> : <TText>—</TText>}</Td>
              <Td w={200}><TText>{j.invoice_number ? `Invoice ${j.invoice_number}` : j.waived ? 'No-charge (waived)' : b.batch_status === 'DISPATCHED' ? 'Waiting for Finance' : 'Invoiced after dispatch'}</TText></Td>
            </MiniRow>
          ))}
        </Card>
        {dc && (
          <Card>
            <H2 right={<ButtonLink kind="secondary" to={printHref.dispatchChallan(b.id)} icon={<Ic icon={IconPrinter} size={18} />}>Print challan</ButtonLink>}>Delivery challan</H2>
            <Facts items={[
              { label: 'Challan no.', value: <span className="font-mono">{dc.challan_number}</span> },
              { label: 'Type', value: 'Job work (returned after repair)' },
              { label: 'Date', value: formatDate(dc.challan_date) },
            ]} />
          </Card>
        )}
        {b.batch_status === 'DISPATCHED' && (
          <Card>
            <H2>Proof of delivery</H2>
            {pod ? (
              <Facts items={[
                { label: 'Received by', value: pod.received_by_name },
                { label: 'Received at', value: formatDateTime(pod.received_at) },
                { label: 'Delivered on', value: formatDate(pod.delivered_on) },
                { label: 'Signed copy', value: pod.pod_document_uri ? <EvidenceLink fileUri={pod.pod_document_uri}>Open</EvidenceLink> : 'Not attached' },
                ...(pod.remarks ? [{ label: 'Remarks', value: pod.remarks }] : []),
              ]} />
            ) : <Muted>Not recorded yet. The warranty period of each job starts from the delivery date.</Muted>}
          </Card>
        )}
      </PageContent>
      <DispatchDrawer open={dispatchOpen} onClose={() => setDispatchOpen(false)} b={b} />
      <PodDrawer open={podOpen} onClose={() => setPodOpen(false)} b={b} />
    </>
  );
}

function DispatchDrawer({ open, onClose, b }: { open: boolean; onClose: () => void; b: BatchDetail }) {
  const toast = useToast();
  const [ref, setRef] = useState('');
  const m = useBillingMutation(() => billingApi.dispatch(b.id, ref.trim() || undefined));
  useEffect(() => { if (open) { setRef(b.carrier_reference ?? ''); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Dispatch batch" subtitle={`${b.customer_name ?? ''} · ${b.jobs.length} job(s)`}
      onSubmit={() => m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Dispatched', body: 'Delivery challan issued.' }); } })}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending}>Dispatch and issue challan</Button>
      </>}>
      <InlineAlert tone="neutral" title="This issues the delivery challan">
        The challan number is taken from the company series and cannot be undone. Finance invoices the jobs after dispatch.
      </InlineAlert>
      <TextInput label="Carrier reference (optional)" placeholder="AWB / LR / vehicle no." value={ref} onChange={(e) => setRef(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

const nowLocalMinute = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function PodDrawer({ open, onClose, b }: { open: boolean; onClose: () => void; b: BatchDetail }) {
  const toast = useToast();
  const [by, setBy] = useState('');
  const [at, setAt] = useState('');
  const [remarks, setRemarks] = useState('');
  const doc = useEvidence();
  const req = useRequired({
    by: { label: 'Received by', value: by },
    at: { label: 'Received at', value: at },
  });
  const m = useBillingMutation(() => billingApi.pod(b.id, {
    received_by_name: by.trim(), received_at: minuteInputToIso(at)!,
    ...(doc.uri ? { pod_document_uri: doc.uri } : {}), ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
  }));
  useEffect(() => { if (open) { setBy(''); setAt(nowLocalMinute()); setRemarks(''); doc.clear(); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok && !doc.busy;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record proof of delivery" subtitle={b.delivery_challan?.challan_number ?? ''}
      missing={req.missing}
      onSubmit={() => { if (!ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Delivery recorded' }); } }); }}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending} disabled={!ok}>Record delivery</Button>
      </>}>
      <TextInput label="Received by" placeholder="Name of the person who signed" value={by} onChange={(e) => setBy(e.target.value)} {...req.bind('by')} />
      <DateField label="Received at" withTime value={at} max={nowLocalMinute()} onChange={(e) => setAt(e.target.value)} {...req.bind('at')}
        helper="Not before the dispatch and not in the future." />
      <EvidenceUpload label="Signed delivery copy (optional)" prompt="Upload the signed challan or POD" evidence={doc} />
      <TextAreaField label="Remarks (optional)" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}
