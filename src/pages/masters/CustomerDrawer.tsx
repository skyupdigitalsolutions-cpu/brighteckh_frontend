// New / edit customer (BR-01C Customer Master; backend migration 036). Kit build, no Figma frame.
// Sales creates; the customer starts PENDING APPROVAL and the company's configured approver approves it (Settings >
// Authorisers > New customer approval). A pending customer can be used on a JIN; product quotes, sales orders and invoices
// need it APPROVED. Used from the Customers page and inline from "New enquiry" (+ New customer).
// Mandatory (server CreateCustomerDto): customer name + duplicate review note. GSTIN optional (cash bill when absent); when
// given it fixes the state (first two digits). Formats are checked here and again by the API.
import { useMemo, useState } from 'react';
import { IconCheck } from '@tabler/icons-react';
import {
  Button, Drawer, FieldRow, FormErrors, Ic, NumberInput, SelectField, TextAreaField, TextInput, useRequired,
} from '../../ui/desktop';
import { DuplicateReview } from './DuplicateReview';
import { useDuplicateCheck } from './useDuplicateCheck';
import {
  EMAIL_RE, GSTIN_RE, GST_STATES, PAN_RE, isIndianMobile, MOBILE_ERROR, MOBILE_MAX_LENGTH, duplicateOf, mdApi, useMdMutation, type Customer, type CustomerBody,
  type DuplicateMatch,
} from './api';

type Form = {
  customer_name: string; trade_name: string; contact_person: string; mobile: string; whatsapp: string; primary_email: string;
  billing_address: string; gstin: string; state_code: string; pan: string; credit_days: string; duplicate_review_note: string;
};
const EMPTY: Form = {
  customer_name: '', trade_name: '', contact_person: '', mobile: '', whatsapp: '', primary_email: '', billing_address: '',
  gstin: '', state_code: '', pan: '', credit_days: '30', duplicate_review_note: '',
};
const fromCustomer = (c: Customer): Form => ({
  customer_name: c.customer_name, trade_name: c.trade_name ?? '', contact_person: c.contact_person ?? '', mobile: c.mobile ?? '',
  whatsapp: c.whatsapp ?? '', primary_email: c.primary_email ?? '', billing_address: c.billing_address ?? '', gstin: c.gstin ?? '',
  state_code: c.state_code ?? '', pan: c.pan ?? '', credit_days: String(c.credit_days ?? 30), duplicate_review_note: c.duplicate_review_note ?? '',
});

/** Format problems (only for filled fields): message per field. */
function formatErrors(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  const gstin = f.gstin.trim().toUpperCase();
  if (gstin && !GSTIN_RE.test(gstin)) e.gstin = 'GSTIN must be 15 characters, like 29AABCB1234C1Z5';
  if (f.pan.trim() && !PAN_RE.test(f.pan.trim().toUpperCase())) e.pan = 'PAN must be 10 characters, like AABCB1234C';
  if (f.mobile.trim() && !isIndianMobile(f.mobile.trim())) e.mobile = MOBILE_ERROR;
  if (f.whatsapp.trim() && !isIndianMobile(f.whatsapp.trim())) e.whatsapp = MOBILE_ERROR;
  if (f.primary_email.trim() && !EMAIL_RE.test(f.primary_email.trim())) e.primary_email = 'Enter a valid email address';
  const cd = f.credit_days.trim();
  if (cd && !(/^\d{1,3}$/.test(cd) && Number(cd) <= 365)) e.credit_days = '0 to 365 days';
  return e;
}

export function CustomerDrawer({ open, onClose, existing, onSaved, approverRole, onUseExisting }: {
  open: boolean; onClose: () => void; existing?: Customer | null; onSaved?: (c: Customer) => void;
  /** Returning customer: the user picked an existing match instead of creating a duplicate (drawer closes). */
  onUseExisting?: (m: DuplicateMatch) => void;
  /** Configured approver role (null = approval not set up), for the note under the title. */
  approverRole?: string | null;
}) {
  // Remount the form per open / record so it starts from the right values.
  if (!open) return null;
  return <CustomerForm key={existing?.id ?? 'new'} onClose={onClose} existing={existing ?? null} onSaved={onSaved} approverRole={approverRole}
    onUseExisting={onUseExisting} />;
}

function CustomerForm({ onClose, existing, onSaved, approverRole, onUseExisting }: {
  onClose: () => void; existing: Customer | null; onSaved?: (c: Customer) => void; approverRole?: string | null;
  onUseExisting?: (m: DuplicateMatch) => void;
}) {
  const use = !existing && onUseExisting ? (d: DuplicateMatch) => { onUseExisting(d); onClose(); } : undefined;
  const [f, setF] = useState<Form>(existing ? fromCustomer(existing) : EMPTY);
  const [confirmed, setConfirmed] = useState(false);
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const gstin = f.gstin.trim().toUpperCase();
  const gstinOk = GSTIN_RE.test(gstin);
  const state = gstinOk ? gstin.slice(0, 2) : f.state_code;
  const fmt = formatErrors(f);
  const fmtBad = Object.keys(fmt).length > 0;

  const dupKey = useMemo(() => {
    const n = f.customer_name.trim();
    const parts = [n.length >= 3 ? n : '', gstinOk ? gstin : '', isIndianMobile(f.mobile.trim()) ? f.mobile.trim() : '',
      isIndianMobile(f.whatsapp.trim()) ? f.whatsapp.trim() : '', EMAIL_RE.test(f.primary_email.trim()) ? f.primary_email.trim() : ''];
    return parts.some(Boolean) ? parts.join('|') : '';
  }, [f.customer_name, gstin, gstinOk, f.mobile, f.whatsapp, f.primary_email]);
  const dup = useDuplicateCheck(dupKey, () => mdApi.customerDuplicates({
    ...(f.customer_name.trim().length >= 3 ? { customer_name: f.customer_name.trim() } : {}),
    ...(gstinOk ? { gstin } : {}),
    ...(isIndianMobile(f.mobile.trim()) ? { mobile: f.mobile.trim() } : {}),
    ...(isIndianMobile(f.whatsapp.trim()) ? { whatsapp: f.whatsapp.trim() } : {}),
    ...(EMAIL_RE.test(f.primary_email.trim()) ? { primary_email: f.primary_email.trim() } : {}),
    ...(existing ? { exclude_id: existing.id } : {}),
  }));

  const req = useRequired({
    customer_name: { label: 'Customer name', value: f.customer_name, message: 'Enter the legal / registered name' },
    mobile: { label: 'Mobile', value: f.mobile, message: 'Enter a 10-digit mobile number' },
    duplicate_review_note: { label: 'Duplicate review note', value: f.duplicate_review_note, message: 'Say what you checked and why this is a new customer' },
    confirm: { label: 'Confirm it is a different customer', value: confirmed ? 'yes' : null, when: dup.sameName && !dup.blocking },
  });

  const m = useMdMutation((b: CustomerBody) => (existing ? mdApi.updateCustomer(existing.id, b) : mdApi.createCustomer(b)));
  const serverDup = duplicateOf(m.error);

  function submit() {
    if (!req.ok || fmtBad || dup.blocking) { req.showAll(); return; }
    const opt = (v: string) => (v.trim() ? v.trim() : existing ? null : undefined);
    const body: CustomerBody = {
      customer_name: f.customer_name.trim(),
      trade_name: opt(f.trade_name), contact_person: opt(f.contact_person), mobile: f.mobile.trim(), whatsapp: opt(f.whatsapp),
      primary_email: opt(f.primary_email), billing_address: opt(f.billing_address), pan: f.pan.trim() ? f.pan.trim().toUpperCase() : (existing ? null : undefined),
      ...(gstin ? { gstin } : existing?.gstin ? { clear_gstin: true } : {}),
      ...(gstin ? {} : { state_code: state || (existing ? null : undefined) }),
      ...(f.credit_days.trim() ? { credit_days: Number(f.credit_days) } : {}),
      duplicate_review_note: f.duplicate_review_note.trim(),
      ...(confirmed ? { confirm_not_duplicate: true } : {}),
    };
    m.mutate(body, { onSuccess: (c) => { onSaved?.(c); onClose(); } });
  }

  const resubmit = existing?.status === 'REJECTED';
  return (
    <Drawer
      open
      onClose={onClose}
      busy={m.isPending}
      width={640}
      bodyGap={16}
      title={existing ? `Edit ${existing.customer_code}` : 'New customer'}
      subtitle={existing
        ? (resubmit ? 'Saving sends it back for approval' : 'Pending approval · changes are saved on the pending record')
        : `Code CUST-…-###### is assigned when you save · it then waits for approval${approverRole ? ` by ${approverRole.replace('_', ' ').toLowerCase()}` : ''}`}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || fmtBad || dup.blocking} icon={<Ic icon={IconCheck} size={18} />}>
            {existing ? (resubmit ? 'Save & resubmit' : 'Save changes') : 'Save customer'}
          </Button>
        </>
      )}
    >
      {resubmit && existing?.decision_note && (
        <p className="w-full rounded-t-md border border-st-blocked-bd bg-st-blocked-bg px-[12px] py-[8px] text-[14px] leading-[20px] text-st-blocked-fg">
          Rejected: {existing.decision_note}
        </p>
      )}
      <TextInput label="Customer name" helper="Legal / registered name" value={f.customer_name} maxLength={200} onChange={(e) => set('customer_name')(e.target.value)} {...req.bind('customer_name')} />
      <FieldRow gap={12}>
        <TextInput label="Trade name" value={f.trade_name} maxLength={200} onChange={(e) => set('trade_name')(e.target.value)} />
        <TextInput label="Contact person" value={f.contact_person} maxLength={150} onChange={(e) => set('contact_person')(e.target.value)} />
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="Mobile" type="tel" inputMode="tel" autoComplete="tel" placeholder="98450 12345" value={f.mobile} maxLength={MOBILE_MAX_LENGTH} onChange={(e) => set('mobile')(e.target.value)} {...req.bind('mobile')} error={fmt.mobile ?? req.error('mobile')} />
        <TextInput label="WhatsApp" type="tel" inputMode="tel" autoComplete="tel" placeholder="98450 12345" value={f.whatsapp} maxLength={MOBILE_MAX_LENGTH} onChange={(e) => set('whatsapp')(e.target.value)} error={fmt.whatsapp} />
      </FieldRow>
      <TextInput label="Email" type="email" value={f.primary_email} maxLength={254} onChange={(e) => set('primary_email')(e.target.value)} error={fmt.primary_email} />
      <TextAreaField label="Billing address" helper="Printed on invoices" rows={2} value={f.billing_address} maxLength={1000} onChange={(e) => set('billing_address')(e.target.value)} />
      <FieldRow gap={12}>
        <TextInput
          label="GSTIN"
          mono
          value={f.gstin}
          maxLength={15}
          onChange={(e) => set('gstin')(e.target.value.toUpperCase())}
          error={fmt.gstin}
          helper="Leave empty if not GST-registered (a cash bill is issued)"
        />
        <SelectField
          label="State"
          value={state}
          disabled={gstinOk}
          onChange={(e) => set('state_code')(e.target.value)}
          placeholder="Select state"
          helper={gstinOk ? 'Taken from the GSTIN' : 'Place of supply'}
        >
          {GST_STATES.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
        </SelectField>
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="PAN" mono value={f.pan} maxLength={10} onChange={(e) => set('pan')(e.target.value.toUpperCase())} error={fmt.pan} />
        <NumberInput label="Credit days" value={f.credit_days} onChange={(e) => set('credit_days')(e.target.value)} error={fmt.credit_days} helper="Invoice due date = invoice date + these days" />
      </FieldRow>
      <DuplicateReview noun="customer" matches={dup.matches} checking={dup.checking} confirmed={confirmed} onConfirm={setConfirmed} onUse={use} />
      {req.error('confirm') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Tick the box to confirm this is a different customer</p>}
      <TextAreaField
        label="Duplicate review note"
        rows={2}
        value={f.duplicate_review_note}
        maxLength={1000}
        placeholder="e.g. Searched name, GSTIN and phone: no existing customer"
        onChange={(e) => set('duplicate_review_note')(e.target.value)}
        {...req.bind('duplicate_review_note')}
      />
      {serverDup && !dup.matches.length && (
        <DuplicateReview noun="customer" matches={serverDup.matches} checking={false} confirmed={confirmed} onConfirm={setConfirmed} onUse={use} />
      )}
      <FormErrors error={m.error} title="The customer wasn't saved" />
    </Drawer>
  );
}
