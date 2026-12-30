// PQ0 · Start quote drawer (PURCHASE). Not drawn in PS-D: Purchase must create the quote from an enquiry
// (POST /sales-quotes {enquiry_id, validity_until, payment_terms?, delivery_terms?, warranty_terms?, tax_terms?,
// currency_code?}) before PQ1 can price it. Built from the kit drawer + the PQ1 "Revision terms" fields (238:45661).
// Enquiry picker = RECEIVED enquiries from GET /sales-supply/enquiries?status=RECEIVED&search=.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconCheck } from '@tabler/icons-react';
import { enumLabel } from '../../../lib/format';
import { Button, DateField, Drawer, FieldRow, FormErrors, Ic, LookupPicker, TextInput, useRequired, type LookupSource } from '../../../ui/desktop';
import { supplyApi, useEnquiries, useSupplyMutation, type CreateQuoteBody, type EnquiryRow } from '../api';
import { todayIst } from '../../returns/helpers';

const enquirySource: LookupSource<EnquiryRow> = {
  useSearch: (search, enabled) => useEnquiries({ status: ['RECEIVED'], page_size: 25, ...(search ? { search } : {}) }, enabled),
  // a pre-set enquiry (alert deep link) is resolved from the received-enquiries list (the list API has no ids filter)
  useResolve: (ids) => {
    const q = useEnquiries({ status: ['RECEIVED'], page_size: 100 }, ids.length > 0);
    const data = Object.fromEntries((q.data?.rows ?? []).filter((r) => ids.includes(r.id)).map((r) => [r.id, r]));
    return { data, isPending: ids.length > 0 && q.isPending, isFetching: q.isFetching, isError: q.isError, error: q.error, refetch: q.refetch };
  },
  getId: (r) => r.id,
  getLabel: (r) => `${r.enquiry_number} · ${r.customer_name}`,
  getSub: (r) => `${r.line_count} line${r.line_count === 1 ? '' : 's'} · ${enumLabel(r.enquiry_channel)}`,
  noun: 'received enquiries',
};

export function StartQuoteDrawer({ open, onClose, initialEnquiry }: { open: boolean; onClose: () => void; initialEnquiry?: string | null }) {
  const nav = useNavigate();
  const [enquiry, setEnquiry] = useState<string | null>(initialEnquiry ?? null);
  // opened from an alert deep link: the enquiry is already chosen
  useEffect(() => { if (open && initialEnquiry) setEnquiry(initialEnquiry); }, [open, initialEnquiry]);
  const [validity, setValidity] = useState('');
  const [payment, setPayment] = useState('');
  const [delivery, setDelivery] = useState('');
  const [warranty, setWarranty] = useState('');
  const [tax, setTax] = useState('');
  const m = useSupplyMutation((b: CreateQuoteBody) => supplyApi.createQuote(b));
  // Mandatory (CreateSalesQuoteDto): enquiry + valid until. Terms are optional text.
  const req = useRequired({
    enquiry: { label: 'Enquiry', value: enquiry, message: 'Choose the enquiry to price.' },
    // mandatory upfront (29 Dec 2026): not in the past (the server refuses it; issue would refuse an expired quote anyway)
    validity: { label: 'Valid until', value: validity && validity >= todayIst() ? validity : null,
      message: validity && validity < todayIst() ? "Valid until can't be in the past." : 'Enter the date the quote is valid until.' },
  });
  const reset = () => { setEnquiry(null); setValidity(''); setPayment(''); setDelivery(''); setWarranty(''); setTax(''); req.reset(); m.reset(); };
  const close = () => { reset(); onClose(); };
  const submit = () => {
    if (!req.ok || !enquiry) { req.showAll(); return; }
    m.mutate({
      enquiry_id: enquiry,
      validity_until: validity,
      currency_code: 'INR',
      ...(payment.trim() ? { payment_terms: payment.trim() } : {}),
      ...(delivery.trim() ? { delivery_terms: delivery.trim() } : {}),
      ...(warranty.trim() ? { warranty_terms: warranty.trim() } : {}),
      ...(tax.trim() ? { tax_terms: tax.trim() } : {}),
    }, { onSuccess: (qd) => { reset(); onClose(); nav(`/p/supply/quotes/${qd.id}`); } });
  };
  return (
    <Drawer
      open={open}
      onClose={close}
      busy={m.isPending}
      bodyGap={16}
      title="Start quote"
      subtitle="Number SQ-BLR-###### is assigned when you save · revision 0 starts as DRAFT"
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} icon={<Ic icon={IconCheck} size={18} />}>Start quote</Button>
        </>
      )}
    >
      <LookupPicker
        label="Enquiry"
        helper="RECEIVED enquiries from Sales"
        placeholder="Search enquiry number or customer"
        value={enquiry}
        onChange={(id) => setEnquiry(id)}
        source={enquirySource}
        {...req.bind('enquiry')}
      />
      <DateField bound="future" label="Valid until" min={todayIst()} value={validity} onChange={(e) => setValidity(e.target.value)} {...req.bind('validity')} />
      <FieldRow gap={12}>
        <TextInput label="Payment terms" value={payment} onChange={(e) => setPayment(e.target.value)} placeholder="30 days from invoice" />
        <TextInput label="Delivery terms" value={delivery} onChange={(e) => setDelivery(e.target.value)} placeholder="Ex-works Bengaluru · 5 days" />
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="Warranty" value={warranty} onChange={(e) => setWarranty(e.target.value)} placeholder="6 months" />
        <TextInput label="Tax terms" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="GST extra as applicable" />
      </FieldRow>
      <FormErrors error={m.error} title="The quote wasn't started" />
    </Drawer>
  );
}
