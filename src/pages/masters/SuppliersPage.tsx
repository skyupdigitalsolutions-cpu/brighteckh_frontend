// Suppliers (BR-01C Supplier Master = fdn_suppliers; backend migrations 036 + 037). Kit build, no Figma frame.
// Purchase owns suppliers end to end (product owner, 8 Dec 2026): a supplier Purchase saves is ACTIVE at once, with no
// approval step (ACTIVE is what BR-13 formal claims need). Create form keeps the duplicate review + mandatory fields.
// There is no edit path for a saved supplier yet (OPEN_CLIENT_DECISIONS B-92). The table is global (both companies share it).
import { useMemo, useState } from 'react';
import { IconCheck, IconPlus, IconTruck } from '@tabler/icons-react';
import {
  Button, Drawer, EmptyState, ErrorState, FieldRow, FormErrors, Ic, NumberInput, PageContent, Pagination, SearchField, SelectField,
  SkeletonRows, StateCard, TD, TH, THead, TR, TableCard, TextAreaField, TextInput, ToolbarCard, ToolbarSpacer, errorBody, useRequired,
  useToast,
} from '../../ui/desktop';
import { formatDate, formatDateTime } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { MastersHeader, MastersTabs } from './chrome';
import { DuplicateReview } from './DuplicateReview';
import { useDuplicateCheck } from './useDuplicateCheck';
import { Facts, StatusBadge, StatusStrip } from './parts';
import {
  EMAIL_RE, GSTIN_RE, GST_STATES, PAN_RE, isIndianMobile, MOBILE_ERROR, MOBILE_MAX_LENGTH, mdApi, useMasterConfig, useMdMutation, useSupplier, useSuppliers,
  type SupplierBody, type SupplierStatus,
} from './api';

const PAGE_SIZE = 25;
const GAP = 12;
// DRAFT / PENDING exist only on legacy rows (no screen moves a supplier there any more), so they are not tabs.
const STATUSES: { value: SupplierStatus; label: string }[] = [{ value: 'ACTIVE', label: 'Active' }, { value: 'SUSPENDED', label: 'Suspended' }];

export function SuppliersPage() {
  const cfg = useMasterConfig().data;
  const [status, setStatus] = useState<SupplierStatus | ''>('ACTIVE');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim());
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const toast = useToast();
  const q = useSuppliers({ page, page_size: PAGE_SIZE, ...(status ? { status } : {}), ...(search ? { search } : {}) });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  return (
    <>
      <MastersHeader
        meta="Supplier master · Purchase adds suppliers; a saved supplier is active at once"
        action={cfg?.can_create_suppliers
          ? <Button kind="primary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setCreating(true)}>New supplier</Button>
          : undefined}
      />
      <PageContent className="flex-1">
        <MastersTabs />
        <ToolbarCard className="pl-[20px]">
          <StatusStrip value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} counts={q.data?.counts_by_status} />
          <ToolbarSpacer />
          <SearchField value={text} onChange={(v) => { setText(v); setPage(1); }} placeholder="Search name, code, GSTIN, phone or scope" />
        </ToolbarCard>
        {q.isError ? (
          <StateCard><ErrorState title="Couldn't load suppliers" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard>
        ) : (
          <TableCard fill>
            <THead gap={GAP}>
              <TH w={120}>Code</TH><TH grow>Supplier</TH><TH w={170}>GSTIN</TH><TH w={200}>Scope</TH><TH w={160}>Status</TH><TH w={160}>Added</TH>
            </THead>
            {q.isPending ? <SkeletonRows rows={8} widths={[90, 260, 140, 160, 110, 120]} /> : q.data.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={IconTruck} title={search ? 'No supplier matches' : 'No suppliers'}
                  body={search ? 'Try another name, code or GSTIN.' : cfg?.can_create_suppliers ? 'Add one with "New supplier".' : 'New suppliers appear here once Purchase adds them.'} />
              </div>
            ) : q.data.rows.map((s) => (
              <TR key={s.id} gap={GAP} onClick={() => setOpenId(s.id)} selected={openId === s.id}>
                <TD w={120} kind="id">{s.supplier_code}</TD>
                <TD grow>
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{s.legal_name}</span>
                    {(s.display_name || s.contact_person) && <span className="truncate text-[12px] leading-[16px] text-fg-2">{[s.display_name, s.contact_person].filter(Boolean).join(' · ')}</span>}
                  </div>
                </TD>
                <TD w={170} kind="id">{s.gstin ?? '—'}</TD>
                <TD w={200} kind="small">{s.material_scope ?? '—'}</TD>
                <TD w={160}><StatusBadge status={s.status} /></TD>
                <TD w={160} kind="small">{formatDate(s.created_at)}{s.created_by_name ? ` · ${s.created_by_name}` : ''}</TD>
              </TR>
            ))}
          </TableCard>
        )}
        {pages > 1 && <Pagination page={page} pages={pages} onChange={setPage} />}
      </PageContent>
      {creating && (
        <SupplierForm onClose={() => setCreating(false)} onSaved={(s) => {
          toast({ tone: 'success', title: `${s.supplier_code} saved`, body: 'It is active and can be used on purchase orders.' }); setStatus('ACTIVE'); setOpenId(s.id);
        }} />
      )}
      <SupplierDetail id={openId} onClose={() => setOpenId(null)} canEdit={!!cfg?.can_create_suppliers} />
    </>
  );
}

function SupplierDetail({ id, onClose, canEdit }: { id: string | null; onClose: () => void; canEdit: boolean }) {
  const q = useSupplier(id);
  const s = q.data;
  // 052: Purchase marks a supplier as a service subcontractor (an external vendor repair jobs can be sent to). Audited.
  const sub = useMdMutation((on: boolean) => mdApi.setServiceSubcontractor(id!, on));
  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      width={600}
      title={s ? s.legal_name : 'Supplier'}
      subtitle={s ? <span className="font-mono">{s.supplier_code}</span> : undefined}
      footer={<Button kind="secondary" onClick={onClose}>Close</Button>}
    >
      {q.isError ? <ErrorState title="Couldn't load the supplier" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
        : !s ? <SkeletonRows rows={6} widths={[140, 260]} /> : (
          <>
            <div className="flex items-center gap-[8px]"><StatusBadge status={s.status} /></div>
            <Facts rows={[
              ['Trade name', s.display_name], ['Role', s.supplier_role === 'SUPPLIER_CUSTOMER' ? 'Supplier and customer' : 'Supplier'],
              ['Contact person', s.contact_person], ['Mobile', s.mobile], ['WhatsApp', s.whatsapp], ['Email', s.email], ['Address', s.address],
              ['GSTIN', s.gstin ? <span className="font-mono">{s.gstin}</span> : null],
              ['State', s.state_code ? `${s.state_code}${s.state_name ? ` · ${s.state_name}` : ''}` : null],
              ['PAN', s.pan ? <span className="font-mono">{s.pan}</span> : null], ['Material / service scope', s.material_scope],
              ['Payment terms', s.payment_terms], ['Lead time', s.lead_time_days != null ? `${s.lead_time_days} days` : null],
              ['Service subcontractor', s.is_service_subcontractor ? 'Yes: repair jobs can be sent to this vendor' : 'No'],
              ['Duplicate review', s.duplicate_review_note],
              ['Added', `${formatDateTime(s.created_at)}${s.created_by_name ? ` by ${s.created_by_name}` : ''}`],
            ]} />
            {canEdit && s.status === 'ACTIVE' && (
              <div className="flex flex-col items-start gap-[8px]">
                <Button kind="secondary" busy={sub.isPending} data-testid="supplier-subcontractor-toggle"
                  onClick={() => sub.mutate(!s.is_service_subcontractor)}>
                  {s.is_service_subcontractor ? 'Stop using as an external repair vendor' : 'Mark as service subcontractor'}
                </Button>
                <FormErrors error={sub.error} title="The supplier wasn't updated" />
              </div>
            )}
          </>
        )}
    </Drawer>
  );
}

type Form = Record<'legal_name' | 'display_name' | 'contact_person' | 'mobile' | 'whatsapp' | 'email' | 'address' | 'gstin' | 'state_code'
  | 'pan' | 'payment_terms' | 'material_scope' | 'lead_time_days' | 'duplicate_review_note' | 'supplier_role' | 'subcontractor', string>;

function SupplierForm({ onClose, onSaved }: { onClose: () => void; onSaved: (s: { id: string; supplier_code: string }) => void }) {
  const [f, setF] = useState<Form>({
    legal_name: '', display_name: '', contact_person: '', mobile: '', whatsapp: '', email: '', address: '', gstin: '', state_code: '',
    pan: '', payment_terms: '', material_scope: '', lead_time_days: '', duplicate_review_note: '', supplier_role: 'SUPPLIER', subcontractor: 'no',
  });
  const [confirmed, setConfirmed] = useState(false);
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const gstin = f.gstin.trim().toUpperCase();
  const gstinOk = GSTIN_RE.test(gstin);
  const state = gstinOk ? gstin.slice(0, 2) : f.state_code;
  const fmt: Partial<Record<keyof Form, string>> = {};
  if (gstin && !gstinOk) fmt.gstin = 'GSTIN must be 15 characters, like 29AABCB1234C1Z5';
  if (f.pan.trim() && !PAN_RE.test(f.pan.trim().toUpperCase())) fmt.pan = 'PAN must be 10 characters, like AABCB1234C';
  if (f.mobile.trim() && !isIndianMobile(f.mobile.trim())) fmt.mobile = MOBILE_ERROR;
  if (f.whatsapp.trim() && !isIndianMobile(f.whatsapp.trim())) fmt.whatsapp = MOBILE_ERROR;
  if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) fmt.email = 'Enter a valid email address';
  if (f.lead_time_days.trim() && !/^\d{1,3}$/.test(f.lead_time_days.trim())) fmt.lead_time_days = 'Whole days, 0 to 365';
  const fmtBad = Object.keys(fmt).length > 0;

  const dupKey = useMemo(() => {
    const parts = [f.legal_name.trim().length >= 3 ? f.legal_name.trim() : '', gstinOk ? gstin : '',
      isIndianMobile(f.mobile.trim()) ? f.mobile.trim() : '', EMAIL_RE.test(f.email.trim()) ? f.email.trim() : ''];
    return parts.some(Boolean) ? parts.join('|') : '';
  }, [f.legal_name, gstin, gstinOk, f.mobile, f.email]);
  const dup = useDuplicateCheck(dupKey, () => mdApi.supplierDuplicates({
    ...(f.legal_name.trim().length >= 3 ? { legal_name: f.legal_name.trim() } : {}), ...(gstinOk ? { gstin } : {}),
    ...(isIndianMobile(f.mobile.trim()) ? { mobile: f.mobile.trim() } : {}), ...(EMAIL_RE.test(f.email.trim()) ? { email: f.email.trim() } : {}),
  }));
  const req = useRequired({
    legal_name: { label: 'Legal name', value: f.legal_name, message: 'Enter the registered legal name' },
    mobile: { label: 'Mobile', value: f.mobile, message: 'Enter a 10-digit mobile number' },
    duplicate_review_note: { label: 'Duplicate review note', value: f.duplicate_review_note, message: 'Say what you checked and why this is a new supplier' },
    confirm: { label: 'Confirm it is a different supplier', value: confirmed ? 'yes' : null, when: dup.sameName && !dup.blocking },
  });
  const m = useMdMutation((b: SupplierBody) => mdApi.createSupplier(b));

  function submit() {
    if (!req.ok || fmtBad || dup.blocking) { req.showAll(); return; }
    const opt = (v: string) => (v.trim() ? v.trim() : undefined);
    m.mutate({
      legal_name: f.legal_name.trim(), display_name: opt(f.display_name), supplier_role: f.supplier_role, contact_person: opt(f.contact_person),
      mobile: f.mobile.trim(), whatsapp: opt(f.whatsapp), email: opt(f.email), address: opt(f.address),
      pan: f.pan.trim() ? f.pan.trim().toUpperCase() : undefined, payment_terms: opt(f.payment_terms),
      material_scope: opt(f.material_scope), lead_time_days: f.lead_time_days.trim() ? Number(f.lead_time_days) : undefined,
      ...(gstin ? { gstin } : { state_code: state || undefined }),
      duplicate_review_note: f.duplicate_review_note.trim(),
      is_service_subcontractor: f.subcontractor === 'yes',
      ...(confirmed ? { confirm_not_duplicate: true } : {}),
    }, { onSuccess: (s) => { onSaved(s); onClose(); } });
  }

  return (
    <Drawer
      open
      onClose={onClose}
      busy={m.isPending}
      width={640}
      bodyGap={16}
      title="New supplier"
      subtitle="Code SUP-##### is assigned when you save · the supplier is active at once"
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || fmtBad || dup.blocking} icon={<Ic icon={IconCheck} size={18} />}>
            Save supplier
          </Button>
        </>
      )}
    >
      <TextInput label="Legal name" helper="Registered legal name" value={f.legal_name} maxLength={200} onChange={(e) => set('legal_name')(e.target.value)} {...req.bind('legal_name')} />
      <FieldRow gap={12}>
        <TextInput label="Trade name" value={f.display_name} maxLength={150} onChange={(e) => set('display_name')(e.target.value)} />
        <SelectField label="Party role" value={f.supplier_role} onChange={(e) => set('supplier_role')(e.target.value)}>
          <option value="SUPPLIER">Supplier</option>
          <option value="SUPPLIER_CUSTOMER">Supplier and customer</option>
        </SelectField>
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="Contact person" value={f.contact_person} maxLength={150} onChange={(e) => set('contact_person')(e.target.value)} />
        <TextInput label="Email" type="email" value={f.email} maxLength={254} onChange={(e) => set('email')(e.target.value)} error={fmt.email} />
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="Mobile" type="tel" inputMode="tel" autoComplete="tel" placeholder="98450 12345" value={f.mobile} maxLength={MOBILE_MAX_LENGTH} onChange={(e) => set('mobile')(e.target.value)} {...req.bind('mobile')} error={fmt.mobile ?? req.error('mobile')} />
        <TextInput label="WhatsApp" type="tel" inputMode="tel" autoComplete="tel" placeholder="98450 12345" value={f.whatsapp} maxLength={MOBILE_MAX_LENGTH} onChange={(e) => set('whatsapp')(e.target.value)} error={fmt.whatsapp} />
      </FieldRow>
      <TextAreaField label="Address" rows={2} value={f.address} maxLength={1000} onChange={(e) => set('address')(e.target.value)} />
      <FieldRow gap={12}>
        <TextInput label="GSTIN" mono value={f.gstin} maxLength={15} onChange={(e) => set('gstin')(e.target.value.toUpperCase())} error={fmt.gstin} />
        <SelectField label="State" value={state} disabled={gstinOk} onChange={(e) => set('state_code')(e.target.value)} placeholder="Select state" helper={gstinOk ? 'Taken from the GSTIN' : undefined}>
          {GST_STATES.map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
        </SelectField>
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="PAN" mono value={f.pan} maxLength={10} onChange={(e) => set('pan')(e.target.value.toUpperCase())} error={fmt.pan} />
        <NumberInput label="Lead time (days)" value={f.lead_time_days} onChange={(e) => set('lead_time_days')(e.target.value)} error={fmt.lead_time_days} />
      </FieldRow>
      <FieldRow gap={12}>
        <TextInput label="Material / service scope" value={f.material_scope} maxLength={300} onChange={(e) => set('material_scope')(e.target.value)} />
        <TextInput label="Payment terms" value={f.payment_terms} maxLength={60} onChange={(e) => set('payment_terms')(e.target.value)} />
      </FieldRow>
      <SelectField label="Service subcontractor" value={f.subcontractor} onChange={(e) => set('subcontractor')(e.target.value)}
        helper="Yes = Purchase can send repair jobs to this vendor when in-house workload is exceeded">
        <option value="no">No</option>
        <option value="yes">Yes: external repair vendor</option>
      </SelectField>
      <DuplicateReview noun="supplier" matches={dup.matches} checking={dup.checking} confirmed={confirmed} onConfirm={setConfirmed} />
      {req.error('confirm') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Tick the box to confirm this is a different supplier</p>}
      <TextAreaField label="Duplicate review note" rows={2} value={f.duplicate_review_note} maxLength={1000}
        placeholder="e.g. Searched name, GSTIN and phone: no existing supplier" onChange={(e) => set('duplicate_review_note')(e.target.value)} {...req.bind('duplicate_review_note')} />
      <FormErrors error={m.error} title="The supplier wasn't saved" />
    </Drawer>
  );
}
