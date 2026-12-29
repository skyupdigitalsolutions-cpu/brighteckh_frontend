// P · Dispatch (BR-08, PURCHASE; kit build, no Figma frames).
//   /p/dispatch           Ready to dispatch: BR-07 dispatch-released jobs not yet in a batch (GET /dispatch/ready-jobs). Tick jobs of
//                         ONE customer -> "Create batch" drawer (carrier, destination prefilled from the billing address).
//   /p/dispatch/batches   Batch register (GET /dispatch-batches): stage DRAFT / DISPATCHED / DELIVERED, challan, invoiced / waived jobs.
// Rules stay server-side (one customer per batch, release required, a job in only one batch ever); refusals show as plain text.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconPlus, IconTruckDelivery } from '@tabler/icons-react';
import { formatDate, formatDayTime } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  Button, Drawer, EmptyState, ErrorState, FilterMenu, FormErrors, Ic, InlineAlert, PageContent, PageHeader, Pagination, PriorityChip,
  SearchField, SkeletonRows, StatusPill, TableCard, TD, TH, THead, TextAreaField, TextInput, ToolbarCard, ToolbarSpacer, TR, errorBody,
  useRequired, useToast, type FilterOption,
} from '../../ui/desktop';
import { BATCH_STAGES, billingApi, billingText, nice, useBatches, useBillingMutation, useReadyJobs, type BatchStage, type ReadyJob } from './api';
import { Check, DispatchTabs, Two } from './ui';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const GAP = 12;

// ------------------------------------------------------------------ ready to dispatch
export function DispatchReadyPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Record<string, ReadyJob>>({});
  const [create, setCreate] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  // list sort (server-side, remembered per user): jobs have a priority
  const sortC = useSortControl('billing.dispatch-ready', { priority: true, onChange: () => setPage(1) });
  const q = useReadyJobs({ page, page_size: PAGE_SIZE, sort: sortC.sort, search: term || undefined });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const sel = Object.values(picked);
  const customer = sel[0]?.customer_id ?? null;
  const toggle = (r: ReadyJob, on: boolean) => setPicked((p) => {
    const n = { ...p };
    if (on) n[r.job_id] = r; else delete n[r.job_id];
    return n;
  });

  return (
    <>
      <PageHeader
        title="Dispatch"
        meta="Released jobs go back to the customer on a delivery challan. One customer per batch."
        action={<Button icon={<Ic icon={IconPlus} size={18} />} disabled={sel.length === 0} onClick={() => setCreate(true)}>
          {sel.length ? `Create batch · ${sel.length} job${sel.length === 1 ? '' : 's'}` : 'Create batch'}
        </Button>}
      />
      <PageContent>
        <DispatchTabs />
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Job, JIN, customer, serial" />
          <ToolbarSpacer />
          {sel.length > 0 && <p className="whitespace-nowrap text-[14px] leading-[20px] text-fg-2">Selected for {sel[0].customer_name}</p>}
          {sel.length > 0 && <Button kind="ghost" onClick={() => setPicked({})}>Clear</Button>}
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load released jobs" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconTruckDelivery} title={term ? 'No released jobs match' : 'Nothing waiting for dispatch'}
                body={term ? 'Clear the search.' : 'A job appears here once Purchase releases it for dispatch on its Repair / Test tab.'} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={28}>{' '}</TH><TH w={150}>Job</TH><TH w={220}>Customer</TH><TH grow>Equipment</TH>
                <TH w={140}>Released</TH><TH w={90}>Priority</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={6} widths={[16, 110, 170, 260, 100, 60]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => {
                    const other = !!customer && customer !== r.customer_id;
                    return (
                      <TR key={r.job_id} gap={GAP} selected={!!picked[r.job_id]} onClick={other ? undefined : () => toggle(r, !picked[r.job_id])}>
                        <TD w={28}><Check label={`Select ${r.job_number}`} checked={!!picked[r.job_id]} disabled={other} onChange={(v) => toggle(r, v)} /></TD>
                        {/* 057: the customer's DC no. from the inward, read live (shown so dispatch matches the customer's paperwork) */}
                        <TD w={150}><Two mono main={r.job_number} sub={[r.jin_number, r.customer_dc_number && `DC ${r.customer_dc_number}`, r.customer_order_ref && `PO ${r.customer_order_ref}`].filter(Boolean).join(' · ')} /></TD>
                        <TD w={220}><Two main={r.customer_name} sub={other ? 'Different customer: make a separate batch' : r.customer_code} /></TD>
                        <TD grow><Two main={r.assembly_name} sub={[r.serial_number && `S/N ${r.serial_number}`, r.waived && 'No-charge (waived)'].filter(Boolean).join(' · ')} /></TD>
                        <TD w={140}><Two main={formatDayTime(r.released_at)} sub={r.released_by_name ?? ''} /></TD>
                        <TD w={90}><PriorityChip priority={r.priority} /></TD>
                      </TR>
                    );
                  })}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      <CreateBatchDrawer open={create} onClose={() => setCreate(false)} jobs={sel} onCreated={() => setPicked({})} />
    </>
  );
}

function CreateBatchDrawer({ open, onClose, jobs, onCreated }: { open: boolean; onClose: () => void; jobs: ReadyJob[]; onCreated: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [carrier, setCarrier] = useState('');
  const [ref, setRef] = useState('');
  const [dest, setDest] = useState('');
  const req = useRequired({
    carrier: { label: 'Carrier', value: carrier },
    dest: { label: 'Destination address', value: dest },
  });
  const m = useBillingMutation(() => billingApi.createBatch({
    customer_id: jobs[0].customer_id, carrier_name: carrier.trim(), destination_address: dest.trim(),
    job_ids: jobs.map((j) => j.job_id), ...(ref.trim() ? { carrier_reference: ref.trim() } : {}),
  }));
  useEffect(() => {
    if (open) { setCarrier(''); setRef(''); setDest(jobs[0]?.billing_address ?? ''); req.reset(); m.reset(); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!jobs.length) return null;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Create dispatch batch" subtitle={`${jobs[0].customer_name} · ${jobs.length} job${jobs.length === 1 ? '' : 's'}`}
      missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate(undefined, {
          onSuccess: (r) => {
            onCreated(); onClose();
            toast({ title: 'Batch created', body: 'Check the jobs, then dispatch it to issue the delivery challan.' });
            nav(`/p/dispatch/${r.id}`);
          },
        });
      }}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending} disabled={!req.ok}>Create batch</Button>
      </>}>
      <InlineAlert tone="neutral" title="A job can be on only one batch">
        There is no way to remove a job from a batch or cancel a batch later. Check the list before you create it.
      </InlineAlert>
      <ul className="flex flex-col gap-[6px]">
        {jobs.map((j) => (
          <li key={j.job_id} className="flex items-center gap-[10px] text-[14px] leading-[20px]">
            <span className="font-mono text-[13px] font-medium text-fg">{j.job_number}</span>
            <span className="truncate text-fg-2">{j.assembly_name}{j.serial_number ? ` · S/N ${j.serial_number}` : ''}</span>
          </li>
        ))}
      </ul>
      <TextInput label="Carrier" placeholder="Courier, transporter or own vehicle" value={carrier} onChange={(e) => setCarrier(e.target.value)} {...req.bind('carrier')} />
      <TextInput label="Carrier reference (optional)" placeholder="AWB / LR / vehicle no. (can be added at dispatch)" value={ref} onChange={(e) => setRef(e.target.value)} />
      <TextAreaField label="Destination address" rows={3} value={dest} onChange={(e) => setDest(e.target.value)} {...req.bind('dest')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ batch register
const STAGE_OPTIONS: FilterOption<BatchStage | 'ALL'>[] = [{ value: 'ALL', label: 'All' }, ...BATCH_STAGES.map((s) => ({ value: s, label: nice(s) }))];

export function DispatchBatchesPage() {
  const [stage, setStage] = useState<BatchStage | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebouncedValue(search.trim(), 300);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('billing.dispatch-batches', { onChange: () => setPage(1) });
  const q = useBatches({ page, page_size: PAGE_SIZE, sort: sortC.sort, stage: stage === 'ALL' ? undefined : stage, search: term || undefined });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const counts = q.data?.counts_by_stage;
  const opts = useMemo(() => STAGE_OPTIONS.map((o) => (o.value !== 'ALL' && counts ? { ...o, label: `${o.label} · ${counts[o.value]}` } : o)), [counts]);
  return (
    <>
      <PageHeader title="Dispatch" meta="Batches, delivery challans and proof of delivery" />
      <PageContent>
        <DispatchTabs />
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Challan, job, customer, carrier ref" />
          <ToolbarSpacer />
          <FilterMenu label="Stage" value={stage} options={opts} allValue="ALL" align="end" onChange={(v) => { setStage(v); setPage(1); }} />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load batches" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconTruckDelivery} title={term || stage !== 'ALL' ? 'No batches match' : 'No dispatch batches yet'}
                body={term || stage !== 'ALL' ? 'Clear the search or stage filter.' : 'Create one from Ready to dispatch.'} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={190}>Challan</TH><TH w={220}>Customer</TH><TH w={160}>Carrier</TH><TH w={90} align="right">Jobs</TH>
                <TH w={140}>Dispatched</TH><TH w={140}>Delivered</TH><TH w={110}>Stage</TH><TH grow>Billing</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={6} widths={[150, 170, 120, 40, 100, 100, 70, 160]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP} to={`/p/dispatch/${r.id}`}>
                      <TD w={190}><Two mono main={r.challan_number ?? 'Not dispatched'} sub={`created ${formatDate(r.created_at)}`} /></TD>
                      <TD w={220}><Two main={r.customer_name} sub={r.customer_code} /></TD>
                      <TD w={160}><Two main={r.carrier_name} sub={r.carrier_reference ?? ''} /></TD>
                      <TD w={90} kind="number" align="right">{r.jobs_count}</TD>
                      <TD w={140} kind="text">{r.dispatched_at ? formatDayTime(r.dispatched_at) : '—'}</TD>
                      <TD w={140}><Two main={r.delivered_on ? formatDate(r.delivered_on) : '—'} sub={r.received_by_name ?? ''} /></TD>
                      <TD w={110}><StatusPill domain="dispatchStage" value={r.stage} /></TD>
                      <TD grow kind="small">{billingText(r.jobs_count, r.invoiced_jobs, r.waived_jobs)}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
    </>
  );
}
