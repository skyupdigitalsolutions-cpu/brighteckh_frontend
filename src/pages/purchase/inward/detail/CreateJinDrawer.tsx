// Figma "P1 · Create JIN (drawer)" 177:108243 → kit Drawer (177:108447, 520 wide).
// Body 177:108454: Customer* (picker slot) · Received at* + Declared quantity · Channel* chips · Customer DC no. +
// DC date · Priority chips · Notes. Footer: Cancel (secondary) + "Save & add equipment" (primary).
// POST /inward-receipts (CreateInwardReceiptDto). The JIN number is allocated by the DB — never sent.
// Customer = kit LookupPicker over GET /lookups/customers (customerSource: PENDING_APPROVAL + APPROVED).
// COURIER adds Courier name / Docket-AWB no.; the docket / AWB is MANDATORY for a courier receipt since 14 Dec 2026 (client
// feedback P1, API rule too; courier name stays optional). Mandatory (same rules as the API + DB): customer, received at, channel, and the
// customer DC number unless "No DC (exception)" is chosen (sent as dc_exception_status PENDING); URGENT / CRITICAL need a
// priority reason. Submit stays disabled until they are filled (src/ui/forms/required.tsx).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button, ChoiceChips, DateField, Drawer, FieldRow, FormErrors, LookupPicker, NumberInput, TextInput, useRequired,
} from '../../../../ui/desktop';
import { customerSource, useCreateReceipt, type CreateReceiptBody } from '../../api';

type Channel = CreateReceiptBody['receipt_channel'];
type Priority = NonNullable<CreateReceiptBody['priority']>;

const CHANNELS: { value: Channel; label: string }[] = [
  { value: 'WALK_IN', label: 'WALK IN' },
  { value: 'COURIER', label: 'COURIER' },
];
const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'NORMAL', label: 'NORMAL' },
  { value: 'URGENT', label: 'URGENT' },
  { value: 'CRITICAL', label: 'CRITICAL' },
];

const pad = (n: number) => String(n).padStart(2, '0');
function nowLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Form = {
  customer: string; receivedAt: string; declared: string; channel: Channel | null; dcNo: string; dcDate: string;
  priority: Priority; priorityReason: string; courierName: string; awb: string; notes: string; noDc: boolean; dcReason: string;
};
const blank = (): Form => ({
  customer: '', receivedAt: nowLocal(), declared: '', channel: null, dcNo: '', dcDate: '',
  priority: 'NORMAL', priorityReason: '', courierName: '', awb: '', notes: '', noDc: false, dcReason: '',
});

export function CreateJinDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [f, setF] = useState<Form>(blank);
  const create = useCreateReceipt();
  const navigate = useNavigate();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  const req = useRequired({
    customer: { label: 'Customer', value: f.customer, message: 'Choose the customer' },
    receivedAt: { label: 'Received at', value: f.receivedAt, message: 'Enter when the equipment was received' },
    channel: { label: 'Channel', value: f.channel, message: 'Choose how it arrived' },
    awb: { label: 'Docket / AWB no.', value: f.awb, when: f.channel === 'COURIER', message: 'Enter the courier docket / AWB number' },
    dcNo: { label: 'Customer DC no.', value: f.dcNo, when: !f.noDc, message: 'Enter the customer DC number, or choose "No DC (exception)"' },
    priorityReason: { label: 'Priority reason', value: f.priorityReason, when: f.priority !== 'NORMAL', message: 'Say why this is urgent' },
  });
  const declaredErr = f.declared.trim() && !/^\d+$/.test(f.declared.trim()) ? 'Whole number' : null;

  const close = () => { create.reset(); setF(blank()); req.reset(); onClose(); };

  const submit = () => {
    if (!req.ok || declaredErr) { req.showAll(); return; }
    const b: CreateReceiptBody = {
      customer_id: f.customer,
      receipt_at: new Date(f.receivedAt).toISOString(),
      receipt_channel: f.channel!,
      priority: f.priority,
    };
    if (f.declared.trim()) b.declared_quantity = Number(f.declared.trim());
    if (f.noDc) {
      b.dc_exception_status = 'PENDING';
      if (f.dcReason.trim()) b.dc_exception_reason = f.dcReason.trim();
    } else b.customer_dc_number = f.dcNo.trim();
    if (f.dcDate) b.dc_date = f.dcDate;
    if (f.priority !== 'NORMAL' && f.priorityReason.trim()) b.priority_reason = f.priorityReason.trim();
    if (f.channel === 'COURIER') {
      if (f.courierName.trim()) b.courier_name = f.courierName.trim();
      if (f.awb.trim()) b.courier_awb = f.awb.trim();
    }
    if (f.notes.trim()) b.notes = f.notes.trim();
    create.mutate(b, {
      onSuccess: (r) => {
        setF(blank()); req.reset(); onClose();
        navigate(`/p/inward/${r.id}`, { state: { created: r.jin_number } });
      },
    });
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      busy={create.isPending}
      title="Create inward receipt"
      subtitle="A JIN number is assigned when you save."
      onSubmit={submit}
      missing={req.missing}
      footer={
        <>
          <Button kind="secondary" onClick={close} disabled={create.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={create.isPending} disabled={!req.ok || !!declaredErr}>Save &amp; add equipment</Button>
        </>
      }
    >
      <LookupPicker
        label="Customer"
        autoFocus
        placeholder="Select customer"
        value={f.customer || null}
        onChange={(id) => set('customer', id ?? '')}
        source={customerSource}
        {...req.bind('customer')}
        helper="Search by name or customer code"
      />
      <FieldRow>
        <DateField label="Received at" withTime value={f.receivedAt} onChange={(e) => set('receivedAt', e.target.value)} {...req.bind('receivedAt')} />
        <NumberInput label="Declared quantity" inputMode="numeric" value={f.declared} onChange={(e) => set('declared', e.target.value)} error={declaredErr} />
      </FieldRow>
      <ChoiceChips label="Channel" value={f.channel} options={CHANNELS} onChange={(v) => set('channel', v)} required error={req.error('channel')} />
      {f.channel === 'COURIER' && (
        <FieldRow>
          <TextInput label="Courier" value={f.courierName} onChange={(e) => set('courierName', e.target.value)} />
          <TextInput label="Docket / AWB no." mono value={f.awb} maxLength={120} onChange={(e) => set('awb', e.target.value)} {...req.bind('awb')} />
        </FieldRow>
      )}
      <ChoiceChips
        label="Customer DC"
        value={f.noDc ? 'NONE' : 'RECEIVED'}
        options={[{ value: 'RECEIVED', label: 'DC RECEIVED' }, { value: 'NONE', label: 'NO DC (EXCEPTION)' }]}
        onChange={(v) => set('noDc', v === 'NONE')}
      />
      {!f.noDc && (
        <FieldRow>
          <TextInput label="Customer DC no." mono value={f.dcNo} onChange={(e) => set('dcNo', e.target.value)} {...req.bind('dcNo')} />
          <DateField label="DC date" value={f.dcDate} onChange={(e) => set('dcDate', e.target.value)} />
        </FieldRow>
      )}
      {f.noDc && (
        <TextInput label="Why no DC" placeholder="Optional, e.g. customer will send it by email" value={f.dcReason} onChange={(e) => set('dcReason', e.target.value)} />
      )}
      <ChoiceChips label="Priority" value={f.priority} options={PRIORITIES} onChange={(v) => set('priority', v)} />
      {f.priority !== 'NORMAL' && (
        <TextInput label="Priority reason" placeholder="Why this is urgent" value={f.priorityReason} onChange={(e) => set('priorityReason', e.target.value)} {...req.bind('priorityReason')} />
      )}
      <TextInput label="Notes" placeholder="Optional" value={f.notes} onChange={(e) => set('notes', e.target.value)} />
      <FormErrors error={create.error} />
    </Drawer>
  );
}
