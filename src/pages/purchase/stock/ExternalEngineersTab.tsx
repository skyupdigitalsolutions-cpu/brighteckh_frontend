// Stock › External engineers (/p/stock/external-engineers), client demo 23 Dec 2026 (C1). Kit build, no Figma frame.
// The Purchase-managed list of external / subcontract engineers: name, mobile, email, skills and the service-subcontractor vendor they
// work for (Supplier Master, "Service subcontractor" flag). They appear on the "External engineers" tab of the assign drawer; assigning
// one sends the job to their vendor (job-work challan, Outsourced tab). They have no login.
// Data: GET /external-engineers (active, search, paging) · POST /external-engineers · PATCH /external-engineers/:id. PURCHASE writes.
import { useEffect, useState } from 'react';
import { IconCheck, IconPlus, IconSearch, IconUsers } from '@tabler/icons-react';
import { useMe } from '../../../auth/AuthProvider';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import {
  Badge, Button, Drawer, EmptyState, ErrorState, FilterMenu, FormErrors, Ic, InlineAlert, LookupPicker, PageContent, Pagination, SearchField,
  SkeletonRows, TD, TH, TR, TableCard, TextInput, ToolbarCard, ToolbarSpacer, errorBody, useRequired, useToast, type FilterOption,
} from '../../../ui/desktop';
import { subcontractorSource, useExternalEngineerSave, useExternalEngineers, type ExternalEngineer } from '../outsourcing/api';
import { useSortControl } from '../../../ui/desktop/listSort';
import { StockHeader, StockTabs } from './shared';

const PAGE_SIZE = 25;
const COLS = { code: 130, mobile: 140, vendor: 240, jobs: 90, status: 110 } as const;
type Active = 'ACTIVE' | 'INACTIVE' | 'ALL';
const MOBILE_RE = /^(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}$/;

export function ExternalEngineersTab() {
  const canWrite = useMe().role === 'PURCHASE';
  const [active, setActive] = useState<Active>('ACTIVE');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim());
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<ExternalEngineer | 'new' | null>(null);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('stock.external-engineers', { onChange: () => setPage(1) });
  const q = useExternalEngineers({ page, page_size: PAGE_SIZE, sort: sortC.sort, ...(active === 'ALL' ? {} : { active: active === 'ACTIVE' }), ...(search ? { search } : {}) });
  const rows = q.data?.rows ?? [];
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const options: FilterOption<Active>[] = [{ value: 'ACTIVE', label: 'Active' }, { value: 'INACTIVE', label: 'Inactive' }, { value: 'ALL', label: 'All' }];

  return (
    <>
      <StockHeader
        group="masters"
        meta="External / subcontract engineers a job can be sent to"
        action={canWrite ? <Button kind="primary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setEditing('new')}>New external engineer</Button> : undefined}
      />
      <PageContent className="flex-1">
        <StockTabs group="masters" />
        <ToolbarCard className="pl-[20px]">
          <p className="whitespace-nowrap text-[14px] leading-[20px] text-fg-2">{!q.data ? '…' : `${total} engineer${total === 1 ? '' : 's'}`}</p>
          <ToolbarSpacer />
          <SearchField value={text} onChange={(v) => { setText(v); setPage(1); }} placeholder="Search name, code, mobile or vendor" />
          <FilterMenu label="Status" value={active} options={options} allValue="ALL" align="end" onChange={(v) => { setActive(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          <div role="row" className="flex w-full gap-[12px] px-[16px] py-[12px]">
            <TH w={COLS.code}>Code</TH>
            <TH grow>Name</TH>
            <TH w={COLS.mobile}>Mobile</TH>
            <TH w={COLS.vendor}>Vendor</TH>
            <TH w={COLS.jobs} align="right">Open jobs</TH>
            <TH w={COLS.status}>Status</TH>
          </div>
          {q.isPending ? <SkeletonRows rows={6} widths={[100, 200, 110, 180, 30, 70]} /> : q.isError ? (
            <ErrorState title="Couldn't load external engineers" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
          ) : rows.length === 0 ? (
            <EmptyState
              icon={search ? IconSearch : IconUsers}
              title={search ? `No engineers match “${search}”` : 'No external engineers yet'}
              body={search ? 'Search covers name, code, mobile and vendor.' : 'Add the subcontract engineers your service vendors send. Mark the vendor as a service subcontractor in Suppliers first.'}
            />
          ) : rows.map((r) => (
            <TR key={r.id} gap={12} onClick={canWrite ? () => setEditing(r) : undefined}>
              <TD w={COLS.code} kind="id">{r.engineer_code}</TD>
              <TD grow>
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{r.full_name}</span>
                  {(r.skills || r.email) && <span className="truncate text-[12px] leading-[16px] text-fg-2">{[r.skills, r.email].filter(Boolean).join(' · ')}</span>}
                </div>
              </TD>
              <TD w={COLS.mobile} kind="text">{r.mobile}</TD>
              <TD w={COLS.vendor}>
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-[14px] leading-[20px] text-fg">{r.vendor_name}</span>
                  {!r.vendor_ok && <span className="truncate text-[12px] leading-[16px] text-st-blocked-fg">Vendor no longer an active service subcontractor</span>}
                </div>
              </TD>
              <TD w={COLS.jobs} align="right" kind="number">{r.open_jobs}</TD>
              <TD w={COLS.status}><Badge tone={r.is_active ? 'success' : 'neutral'} label={r.is_active ? 'Active' : 'Inactive'} /></TD>
            </TR>
          ))}
          {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto" />}
        </TableCard>
      </PageContent>
      {canWrite && <EngineerDrawer value={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function EngineerDrawer({ value, onClose }: { value: ExternalEngineer | 'new' | null; onClose: () => void }) {
  const toast = useToast();
  const open = value !== null;
  const row = value && value !== 'new' ? value : null;
  const save = useExternalEngineerSave();
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [skills, setSkills] = useState('');
  const [vendor, setVendor] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);
  useEffect(() => {
    if (!open) return;
    setName(row?.full_name ?? ''); setMobile(row?.mobile ?? ''); setEmail(row?.email ?? ''); setSkills(row?.skills ?? '');
    setVendor(row?.vendor_id ?? null); setIsActive(row?.is_active ?? true); req.reset(); save.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, row?.id]);
  const req = useRequired({
    name: { label: 'Name', value: name, message: 'Enter the engineer’s name.' },
    mobile: { label: 'Mobile', value: MOBILE_RE.test(mobile.trim()) ? mobile : null, message: 'Enter a valid 10-digit mobile number.' },
    vendor: { label: 'Vendor', value: vendor, message: 'Choose the service-subcontractor vendor they work for.' },
  });
  const submit = () => {
    if (!req.ok || !vendor) { req.showAll(); return; }
    // create: blanks are left out; edit: a blank email / skills is sent as null so the old value is cleared (server accepts null)
    const opt = (v: string) => (v.trim() ? v.trim() : row ? null : undefined);
    const body = { full_name: name.trim(), mobile: mobile.trim(), vendor_id: vendor, email: opt(email), skills: opt(skills) };
    save.mutate(row ? { id: row.id, body: { ...body, is_active: isActive } } : { body }, {
      onSuccess: (r) => { toast({ tone: 'success', title: row ? 'External engineer updated' : `${r.engineer_code} added`, body: r.full_name }); onClose(); },
    });
  };
  return (
    <Drawer
      open={open}
      onClose={onClose}
      busy={save.isPending}
      bodyGap={16}
      title={row ? `${row.engineer_code} · ${row.full_name}` : 'New external engineer'}
      subtitle={row ? 'Edit the details or mark them inactive' : 'Code XENG-###### is assigned when you save'}
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={save.isPending} disabled={!req.ok} icon={<Ic icon={IconCheck} size={18} />}>{row ? 'Save' : 'Add engineer'}</Button>
        </>
      )}
    >
      <TextInput label="Name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} {...req.bind('name')} />
      <TextInput label="Mobile" value={mobile} inputMode="tel" onChange={(e) => setMobile(e.target.value)} placeholder="98450 12345" {...req.bind('mobile')} />
      <TextInput label="Email (optional)" value={email} type="email" onChange={(e) => setEmail(e.target.value)} />
      <LookupPicker
        label="Vendor"
        helper="Active suppliers marked as service subcontractor"
        placeholder={row ? row.vendor_name : 'Search service subcontractors'}
        value={vendor}
        onChange={(id) => setVendor(id)}
        source={subcontractorSource}
        {...req.bind('vendor')}
      />
      <TextInput label="Skills (optional)" value={skills} maxLength={300} onChange={(e) => setSkills(e.target.value)} placeholder="Servo drives, PLC cards" />
      {row && (
        <label className="flex w-full items-center gap-[10px] text-[14px] leading-[20px] text-fg">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-[16px] w-[16px] accent-brand" />
          Active (can be given new jobs)
        </label>
      )}
      {row && row.open_jobs > 0 && !isActive && (
        <InlineAlert tone="neutral" title={`${row.open_jobs} job${row.open_jobs === 1 ? ' is' : 's are'} still with this engineer`}>Those send-outs carry on; only new jobs are stopped.</InlineAlert>
      )}
      <FormErrors error={save.error} title="The engineer wasn't saved" />
    </Drawer>
  );
}
