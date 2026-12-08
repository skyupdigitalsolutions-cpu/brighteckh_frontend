// Suppliers (BR-01C Supplier Master = fdn_suppliers; backend migration 036). Kit build, no Figma frame.
// Purchase creates + edits pending / returned suppliers; the configured approver (Settings › Authorisers › New supplier approval;
// BR-01C proposes Management, not confirmed) approves -> ACTIVE or returns it for changes (-> DRAFT). Only an ACTIVE supplier
// counts as the canonical supplier for BR-13 formal claims. The table is global (both companies share it).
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
import { ApproverNotice, DecisionBox, Facts, StatusBadge, StatusStrip } from './parts';
import {
  EMAIL_RE, GSTIN_RE, GST_STATES, PAN_RE, PHONE_RE, mdApi, useMasterConfig, useMdMutation, useSupplier, useSuppliers,
  type Supplier, type SupplierBody, type SupplierStatus,
} from './api';

const PAGE_SIZE = 25;
const GAP = 12;
const STATUSES: { value: SupplierStatus; label: string }[] = [
  { value: 'PENDING', label: 'Pending approval' }, { value: 'ACTIVE', label: 'Active' }, { value: 'DRAFT', label: 'Returned' },
  { value: 'SUSPENDED', label: 'Suspended' },
];

export function SuppliersPage() {
  const cfg = useMasterConfig().data;
  const [status, setStatus] = useState<SupplierStatus | ''>('PENDING');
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
        meta="Supplier master · Purchase adds suppliers, they are approved before they count as the canonical supplier"
        action={cfg?.can_create_suppliers
          ? <Button kind="primary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setCreating(true)}>New supplier</Button>
          : undefined}
      />
      <PageContent className="flex-1">
        <MastersTabs />
        <ApproverNotice noun="supplier" role={cfg ? cfg.supplier_approver_role : undefined} canApprove={!!cfg?.can_approve_suppliers} />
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
                <EmptyState icon={IconTruck} title={search ? 'No supplier matches' : status === 'PENDING' ? 'Nothing waiting for approval' : 'No suppliers'}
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
          toast({ tone: 'success', title: `${s.supplier_code} saved`, body: 'It now waits for approval.' }); setStatus('PENDING'); setOpenId(s.id);
        }} />
      )}
      <SupplierDetail id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function SupplierDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const cfg = useMasterConfig().data;
  const q = useSupplier(id);
  const [editing, setEditing] = useState(false);
  const toast = useToast();
  const decide = useMdMutation(({ approve, text }: { approve: boolean; text?: string }) => mdApi.decideSupplier(id!, approve, text));
  const s = q.data;
  const canEdit = !!cfg?.can_create_suppliers && !!s && (s.status === 'PENDING' || s.status === 'DRAFT');
  const canDecide = !!cfg?.can_approve_suppliers && s?.status === 'PENDING';
  return (
    <>
      <Drawer
        open={!!id && !editing}
        onClose={() => { decide.reset(); onClose(); }}
        busy={decide.isPending}
        width={600}
        title={s ? s.legal_name : 'Supplier'}
        subtitle={s ? <span className="font-mono">{s.supplier_code}</span> : undefined}
        footer={(
          <>
            <Button kind="secondary" onClick={onClose}>Close</Button>
            {canEdit && <Button kind="primary" onClick={() => setEditing(true)}>{s?.status === 'DRAFT' ? 'Fix & resubmit' : 'Edit'}</Button>}
          </>
        )}
      >
        {q.isError ? <ErrorState title="Couldn't load the supplier" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
          : !s ? <SkeletonRows rows={6} widths={[140, 260]} /> : (
            <>
              <div className="flex items-center gap-[8px]"><StatusBadge status={s.status} />
                {s.decided_at && <span className="text-[12px] leading-[16px] text-fg-2">Decided {formatDateTime(s.decided_at)}{s.decided_by_name ? ` by ${s.decided_by_name}` : ''}</span>}
              </div>
              {s.decision_note && <p className="text-[14px] leading-[20px] text-fg">{s.status === 'DRAFT' ? 'Returned: ' : 'Note: '}{s.decision_note}</p>}
              <Facts rows={[
                ['Trade name', s.display_name], ['Role', s.supplier_role === 'SUPPLIER_CUSTOMER' ? 'Supplier and customer' : 'Supplier'],
                ['Contact person', s.contact_person], ['Mobile', s.mobile], ['WhatsApp', s.whatsapp], ['Email', s.email], ['Address', s.address],
                ['GSTIN', s.gstin ? <span className="font-mono">{s.gstin}</span> : null],
                ['State', s.state_code ? `${s.state_code}${s.state_name ? ` · ${s.state_name}` : ''}` : null],
                ['PAN', s.pan ? <span className="font-mono">{s.pan}</span> : null], ['Material / service scope', s.material_scope],
                ['Payment terms', s.payment_terms], ['Lead time', s.lead_time_days != null ? `${s.lead_time_days} days` : null],
                ['Duplicate review', s.duplicate_review_note],
                ['Added', `${formatDateTime(s.created_at)}${s.created_by_name ? ` by ${s.created_by_name}` : ''}`],
              ]} />
              {canDecide && (
                <DecisionBox noun="supplier" rejectLabel="Return for changes" busy={decide.isPending} error={decide.error}
                  onDecide={(approve, text) => decide.mutate({ approve, text }, {
                    onSuccess: (r) => toast({ tone: approve ? 'success' : 'neutral', title: `${r.supplier_code} ${approve ? 'approved' : 'returned for changes'}` }),
                  })} />
              )}
            </>
          )}
      </Drawer>
      {editing && s && <SupplierForm existing={s} onClose={() => setEditing(false)} onSaved={() => toast({ tone: 'success', title: 'Supplier saved', body: 'It waits for approval.' })} />}
    </>
  );
}

type Form = Record<'legal_name' | 'display_name' | 'contact_person' | 'mobile' | 'whatsapp' | 'email' | 'address' | 'gstin' | 'state_code'
  | 'pan' | 'payment_terms' | 'material_scope' | 'lead_time_days' | 'duplicate_review_note' | 'supplier_role', string>;

function SupplierForm({ existing, onClose, onSaved }: { existing?: Supplier; onClose: () => void; onSaved: (s: Supplier) => void }) {
  const e0 = existing;
  const [f, setF] = useState<Form>({
    legal_name: e0?.legal_name ?? '', display_name: e0?.display_name ?? '', contact_person: e0?.contact_person ?? '',
    mobile: e0?.mobile ?? '', whatsapp: e0?.whatsapp ?? '', email: e0?.email ?? '', address: e0?.address ?? '', gstin: e0?.gstin ?? '',
    state_code: e0?.state_code ?? '', pan: e0?.pan ?? '', payment_terms: e0?.payment_terms ?? '', material_scope: e0?.material_scope ?? '',
    lead_time_days: e0?.lead_time_days != null ? String(e0.lead_time_days) : '', duplicate_review_note: e0?.duplicate_review_note ?? '',
    supplier_role: e0?.supplier_role ?? 'SUPPLIER',
  });
  const [confirmed, setConfirmed] = useState(false);
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const gstin = f.gstin.trim().toUpperCase();
  const gstinOk = GSTIN_RE.test(gstin);
  const state = gstinOk ? gstin.slice(0, 2) : f.state_code;
  const fmt: Partial<Record<keyof Form, string>> = {};
  if (gstin && !gstinOk) fmt.gstin = 'GSTIN must be 15 characters, like 29AABCB1234C1Z5';
  if (f.pan.trim() && !PAN_RE.test(f.pan.trim().toUpperCase())) fmt.pan = 'PAN must be 10 characters, like AABCB1234C';
  if (f.mobile.trim() && !PHONE_RE.test(f.mobile.trim())) fmt.mobile = 'Enter a phone number (7 to 15 digits)';
  if (f.whatsapp.trim() && !PHONE_RE.test(f.whatsapp.trim())) fmt.whatsapp = 'Enter a phone number (7 to 15 digits)';
  if (f.email.trim() && !EMAIL_RE.test(f.email.trim())) fmt.email = 'Enter a valid email address';
  if (f.lead_time_days.trim() && !/^\d{1,3}$/.test(f.lead_time_days.trim())) fmt.lead_time_days = 'Whole days, 0 to 365';
  const fmtBad = Object.keys(fmt).length > 0;

  const dupKey = useMemo(() => {
    const parts = [f.legal_name.trim().length >= 3 ? f.legal_name.trim() : '', gstinOk ? gstin : '',
      PHONE_RE.test(f.mobile.trim()) ? f.mobile.trim() : '', EMAIL_RE.test(f.email.trim()) ? f.email.trim() : ''];
    return parts.some(Boolean) ? parts.join('|') : '';
  }, [f.legal_name, gstin, gstinOk, f.mobile, f.email]);
  const dup = useDuplicateCheck(dupKey, () => mdApi.supplierDuplicates({
    ...(f.legal_name.trim().length >= 3 ? { legal_name: f.legal_name.trim() } : {}), ...(gstinOk ? { gstin } : {}),
    ...(PHONE_RE.test(f.mobile.trim()) ? { mobile: f.mobile.trim() } : {}), ...(EMAIL_RE.test(f.email.trim()) ? { email: f.email.trim() } : {}),
    ...(existing ? { exclude_id: existing.id } : {}),
  }));
  const req = useRequired({
    legal_name: { label: 'Legal name', value: f.legal_name, message: 'Enter the registered legal name' },
    duplicate_review_note: { label: 'Duplicate review note', value: f.duplicate_review_note, message: 'Say what you checked and why this is a new supplier' },
    confirm: { label: 'Confirm it is a different supplier', value: confirmed ? 'yes' : null, when: dup.sameName && !dup.blocking },
  });
  const m = useMdMutation((b: SupplierBody) => (existing ? mdApi.updateSupplier(existing.id, b) : mdApi.createSupplier(b)));

  function submit() {
    if (!req.ok || fmtBad || dup.blocking) { req.showAll(); return; }
    const opt = (v: string) => (v.trim() ? v.trim() : existing ? null : undefined);
    m.mutate({
      legal_name: f.legal_name.trim(), display_name: opt(f.display_name), supplier_role: f.supplier_role, contact_person: opt(f.contact_person),
      mobile: opt(f.mobile), whatsapp: opt(f.whatsapp), email: opt(f.email), address: opt(f.address),
      pan: f.pan.trim() ? f.pan.trim().toUpperCase() : (existing ? null : undefined), payment_terms: opt(f.payment_terms),
      material_scope: opt(f.material_scope), lead_time_days: f.lead_time_days.trim() ? Number(f.lead_time_days) : (existing ? null : undefined),
      ...(gstin ? { gstin } : existing?.gstin ? { clear_gstin: true } : {}),
      ...(gstin ? {} : { state_code: state || (existing ? null : undefined) }),
      duplicate_review_note: f.duplicate_review_note.trim(),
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
      title={existing ? `Edit ${existing.supplier_code}` : 'New supplier'}
      subtitle={existing ? (existing.status === 'DRAFT' ? 'Saving sends it back for approval' : 'Pending approval') : 'Code SUP-##### is assigned when you save · it then waits for approval'}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || fmtBad || dup.blocking} icon={<Ic icon={IconCheck} size={18} />}>
            {existing ? 'Save changes' : 'Save supplier'}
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
        <TextInput label="Mobile" type="tel" value={f.mobile} maxLength={30} onChange={(e) => set('mobile')(e.target.value)} error={fmt.mobile} />
        <TextInput label="WhatsApp" type="tel" value={f.whatsapp} maxLength={30} onChange={(e) => set('whatsapp')(e.target.value)} error={fmt.whatsapp} />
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
      <DuplicateReview noun="supplier" matches={dup.matches} checking={dup.checking} confirmed={confirmed} onConfirm={setConfirmed} />
      {req.error('confirm') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Tick the box to confirm this is a different supplier</p>}
      <TextAreaField label="Duplicate review note" rows={2} value={f.duplicate_review_note} maxLength={1000}
        placeholder="e.g. Searched name, GSTIN and phone: no existing supplier" onChange={(e) => set('duplicate_review_note')(e.target.value)} {...req.bind('duplicate_review_note')} />
      <FormErrors error={m.error} title="The supplier wasn't saved" />
    </Drawer>
  );
}
