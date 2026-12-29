// Warranty / support cases register (BR-09; kit build, no Figma frames). Mounted at /s/warranty (Sales: + "Register case"),
// /p/warranty (Purchase) and /f/warranty (Finance, with the Credit-note requests sub-tab). Data: GET /support-desk/cases.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconLifebuoy, IconPlus } from '@tabler/icons-react';
import type { Role } from '../../api/types';
import { formatDate, formatDayTime } from '../../lib/format';
import { humanizeServerText } from '../../lib/serverText';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useSortControl } from '../../ui/desktop/listSort';
import {
  Button, ChoiceChips, Drawer, EmptyState, ErrorState, FilterMenu, FormErrors, Ic, LookupPicker, PageContent, PageHeader, Pagination,
  PriorityChip, SearchField, SelectField, SkeletonRows, StatusPill, TableCard, TD, TH, THead, TabLink, TextAreaField, TextInput, ToolbarCard,
  ToolbarSpacer, TR, errorBody, useRequired, useToast, type FilterOption,
  CustomerContextCard, useCustomerContext,
} from '../../ui/desktop';
import { customerPickSource } from '../billing/sources';
import { nice } from '../billing/api';
import { Two } from '../billing/ui';
import { contactError } from '../masters/api';
import {
  CASE_STATUSES, CHANNELS, COMPLAINT_TYPES, caseBase, supportApi, useCustomerJobs, useSupportCases, useSupportMutation, type CaseStatus,
} from './api';

const PAGE_SIZE = 25;
const GAP = 12;

export function FinanceWarrantyTabs() {
  return (
    <nav aria-label="Warranty" className="glass-strong flex w-full items-start gap-[32px] overflow-x-auto overflow-y-clip rounded-t-card px-[24px] py-[6px]">
      <TabLink to="/f/warranty" end label="Cases" />
      <TabLink to="/f/warranty/credit-requests" label="Credit-note requests" />
    </nav>
  );
}

type View = 'ALL' | 'UNMATCHED';

export function SupportListPage({ role }: { role: Role }) {
  const [status, setStatus] = useState<CaseStatus | 'ALL'>('ALL');
  const [view, setView] = useState<View>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const sortC = useSortControl('warranty.support-cases', { priority: true, onChange: () => setPage(1) });
  const [register, setRegister] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  const q = useSupportCases({ page, page_size: PAGE_SIZE, search: term || undefined, status: status === 'ALL' ? undefined : status, unmatched: view === 'UNMATCHED' ? 'true' : undefined, sort: sortC.sort });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const counts = q.data?.counts_by_status;
  const opts = useMemo<FilterOption<CaseStatus | 'ALL'>[]>(() => [
    { value: 'ALL', label: 'All' }, ...CASE_STATUSES.map((s) => ({ value: s, label: counts ? `${nice(s)} · ${counts[s]}` : nice(s) })),
  ], [counts]);
  const sales = role === 'SALES';
  const base = caseBase(role);
  const filtered = status !== 'ALL' || view !== 'ALL' || !!term;
  return (
    <>
      <PageHeader title="Warranty" meta={sales ? 'Customer complaints and warranty claims you registered' : role === 'FINANCE'
        ? 'Warranty cases and the credit notes they ask for' : 'Match, review, link returned units, decide and close warranty cases'}
        action={sales ? <Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRegister(true)}>Register case</Button> : undefined} />
      <PageContent>
        {role === 'FINANCE' && <FinanceWarrantyTabs />}
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Case, customer, contact, job, reference" />
          <ToolbarSpacer />
          <FilterMenu label="Show" value={view} allValue="ALL" options={[{ value: 'ALL', label: 'All' }, { value: 'UNMATCHED', label: 'Original job not found' }]} onChange={(v) => { setView(v); setPage(1); }} />
          <FilterMenu label="Status" value={status} options={opts} allValue="ALL" align="end" onChange={(v) => { setStatus(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load cases" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconLifebuoy} title={filtered ? 'No cases match' : 'No warranty cases yet'}
                body={filtered ? 'Clear the search or filters.' : sales ? 'Register a case when a customer reports a problem with a repaired unit.' : 'Cases registered by Sales appear here.'}
                action={sales && !filtered ? <Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRegister(true)}>Register case</Button> : undefined} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={150}>Case</TH><TH w={210}>Customer</TH><TH w={150}>Original job</TH><TH w={140}>Warranty</TH>
                <TH w={130}>Registered</TH><TH w={120}>Status</TH><TH grow>Next</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={8} widths={[110, 170, 110, 100, 100, 80, 220]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP} to={`${base}/${r.id}`}>
                      <TD w={150}><div className="flex min-w-0 flex-col gap-[2px]"><span className="font-mono text-[13px] font-medium leading-[18px] text-fg">{r.case_number}</span>{r.priority !== 'NORMAL' && <PriorityChip priority={r.priority} />}</div></TD>
                      <TD w={210}><Two main={r.customer_name} sub={r.contact_name} /></TD>
                      <TD w={150}><Two mono main={r.original_job_number ?? 'Not found yet'} sub={r.repeat_jobs ? `${r.repeat_jobs} returned unit${r.repeat_jobs === 1 ? '' : 's'}` : ''} /></TD>
                      <TD w={140}><div className="flex min-w-0 flex-col gap-[2px]"><StatusPill domain="warranty" value={r.warranty_status} />{r.warranty_end_date && <span className="text-[12px] leading-[16px] text-fg-2">ends {formatDate(r.warranty_end_date)}</span>}</div></TD>
                      <TD w={130}><Two main={formatDayTime(r.registered_at)} sub={r.registered_by_name ?? ''} /></TD>
                      <TD w={120}><StatusPill domain="supportCase" value={r.case_status} /></TD>
                      <TD grow kind="small">{nextText(r)}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      {sales && <RegisterCaseDrawer open={register} onClose={() => setRegister(false)} />}
    </>
  );
}

function nextText(r: { case_status: string; original_job_id: string | null; current_resolution: string | null; open_credit_note_requests: number; closure_blocker: string | null }) {
  if (r.case_status === 'CLOSED') return 'Closed';
  if (r.case_status === 'CANCELLED') return 'Cancelled';
  if (r.case_status === 'ON_HOLD') return 'On hold';
  if (!r.original_job_id) return 'Purchase to find the original job';
  if (r.case_status === 'REGISTERED') return 'Purchase to start review';
  if (r.open_credit_note_requests) return 'Credit note pending with Finance';
  if (r.current_resolution) return r.closure_blocker ? humanizeServerText(r.closure_blocker) : `Decided: ${nice(r.current_resolution)}. Ready to close`;
  return 'Under review';
}

export function RegisterCaseDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [cust, setCust] = useState<string | null>(null);
  const [type, setType] = useState<(typeof COMPLAINT_TYPES)[number] | null>(null);
  const [channel, setChannel] = useState('');
  const [contact, setContact] = useState('');
  const [detail, setDetail] = useState('');
  const [fault, setFault] = useState('');
  const [priority, setPriority] = useState<'NORMAL' | 'URGENT' | 'CRITICAL'>('NORMAL');
  const [job, setJob] = useState('');
  const [ref, setRef] = useState('');
  const jobs = useCustomerJobs({ customer_id: cust ?? undefined, page_size: 100 }, open && !!cust);
  // Carry-forward: the picked customer's contact person + mobile (else email) from the customer master fill the contact fields
  // (editable — the caller may be someone else at the customer).
  const ctx = useCustomerContext(cust, open);
  const [filledFor, setFilledFor] = useState<string | null>(null);
  if (ctx.data && cust && filledFor !== cust) {
    setFilledFor(cust);
    setContact(ctx.data.contact_person ?? '');
    setDetail(ctx.data.mobile ?? ctx.data.whatsapp ?? ctx.data.email ?? '');
  }
  const req = useRequired({
    cust: { label: 'Customer', value: cust },
    type: { label: 'Complaint type', value: type, message: 'Pick one' },
    channel: { label: 'Channel', value: channel },
    contact: { label: 'Contact name', value: contact },
    detail: { label: 'Contact phone / email', value: detail },
    fault: { label: 'Fault description', value: fault.trim().length >= 10 ? fault : '', message: 'At least 10 characters' },
  });
  const m = useSupportMutation(() => supportApi.register({
    customer_id: cust!, complaint_type: type!, channel, contact_name: contact.trim(), contact_detail: detail.trim(), fault_description: fault.trim(),
    priority, ...(job ? { original_job_id: job } : {}), ...(ref.trim() ? { customer_reference: ref.trim() } : {}),
  }));
  useEffect(() => {
    if (open) { setFilledFor(null); setCust(null); setType(null); setChannel(''); setContact(''); setDetail(''); setFault(''); setPriority('NORMAL'); setJob(''); setRef(''); req.reset(); m.reset(); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = jobs.data?.rows ?? [];
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Register warranty case" subtitle="A customer reports a problem with a repaired unit"
      missing={req.missing} width={640}
      onSubmit={() => { if (!req.ok || contactError(detail)) { req.showAll(); return; } m.mutate(undefined, { onSuccess: (c) => { onClose(); toast({ title: `Case ${c.case_number} registered` }); nav(`/s/warranty/${c.id}`); } }); }}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending} disabled={!req.ok || !!contactError(detail)}>Register case</Button>
      </>}>
      <LookupPicker label="Customer" source={customerPickSource} value={cust} onChange={(id) => { setCust(id); setJob(''); }} {...req.bind('cust')} />
      {cust && <CustomerContextCard customer={ctx.data ?? null} customerId={cust} compact />}
      <ChoiceChips label="Complaint type" required value={type} onChange={setType} error={req.error('type')} options={COMPLAINT_TYPES.map((v) => ({ value: v, label: nice(v) }))} />
      <SelectField label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="How the customer reached us" {...req.bind('channel')}>
        {CHANNELS.map((c) => <option key={c} value={c}>{nice(c)}</option>)}
      </SelectField>
      <TextInput label="Contact name" value={contact} onChange={(e) => setContact(e.target.value)} {...req.bind('contact')} />
      <TextInput label="Contact phone / email" value={detail} onChange={(e) => setDetail(e.target.value)} {...req.bind('detail')}
        {...(contactError(detail) ? { error: contactError(detail) } : {})} helper="A 10-digit mobile number or an email address" />
      <TextAreaField label="Fault description" rows={3} value={fault} onChange={(e) => setFault(e.target.value)} {...req.bind('fault')} />
      <ChoiceChips label="Priority" value={priority} onChange={setPriority} options={[{ value: 'NORMAL', label: 'Normal' }, { value: 'URGENT', label: 'Urgent' }, { value: 'CRITICAL', label: 'Critical' }]} />
      {cust && (
        <SelectField label="Original repair job (optional)" value={job} onChange={(e) => setJob(e.target.value)}
          placeholder={jobs.isPending ? 'Loading dispatched jobs…' : rows.length ? 'Not sure: Purchase will find it' : 'No dispatched jobs for this customer'}
          helper="If you can't tell which job it is, leave it: the case goes to Purchase to match.">
          {rows.map((j) => <option key={j.job_id} value={j.job_id}>{j.job_number} · {j.assembly_name}{j.serial_number ? ` · S/N ${j.serial_number}` : ''} · {j.warranty_status === 'IN_WARRANTY' ? 'in warranty' : j.warranty_status === 'OUT_OF_WARRANTY' ? 'out of warranty' : 'not delivered'}</option>)}
        </SelectField>
      )}
      <TextInput label="Customer reference (optional)" placeholder="Their complaint no., old DC no., …" value={ref} onChange={(e) => setRef(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}
