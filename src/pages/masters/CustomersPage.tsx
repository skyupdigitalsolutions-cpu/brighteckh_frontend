// Customers (BR-01C Customer Master; backend migration 036). Kit build, no Figma frame. Mounted on every desk that may need it
// (chrome.tsx): Sales creates + edits pending / rejected customers; the company's configured approver (Settings › Authorisers ›
// New customer approval) approves or rejects; everyone else views. Data: GET /customers (+ counts_by_status), GET
// /customers/:id, POST /customers, PATCH /customers/:id, POST /customers/:id/approve|reject, GET /master-data/config.
import { useState } from 'react';
import { IconPlus, IconUsers } from '@tabler/icons-react';
import {
  Button, Drawer, EmptyState, ErrorState, Ic, PageContent, Pagination, SearchField, SkeletonRows, StateCard, TD, TH, THead, TR,
  TableCard, ToolbarCard, ToolbarSpacer, errorBody, useToast,
} from '../../ui/desktop';
import { formatDate, formatDateTime } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { CustomerDrawer } from './CustomerDrawer';
import { MastersHeader, MastersTabs } from './chrome';
import { ApproverNotice, DecisionBox, Facts, StatusBadge, StatusStrip } from './parts';
import { mdApi, useCustomer, useCustomers, useMasterConfig, useMdMutation, type CustomerStatus } from './api';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const GAP = 12;
const STATUSES: { value: CustomerStatus; label: string }[] = [
  { value: 'PENDING_APPROVAL', label: 'Pending approval' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' },
];

export function CustomersPage() {
  const cfg = useMasterConfig().data;
  const [status, setStatus] = useState<CustomerStatus | ''>('PENDING_APPROVAL');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim());
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('masters.customers', { onChange: () => setPage(1) });
  const toast = useToast();
  const q = useCustomers({ page, page_size: PAGE_SIZE, sort: sortC.sort, ...(status ? { status } : {}), ...(search ? { search } : {}) });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <MastersHeader
        meta="Customer master · Sales adds customers, they are approved before quotes, orders and invoices"
        action={cfg?.can_create_customers
          ? <Button kind="primary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setCreating(true)}>New customer</Button>
          : undefined}
      />
      <PageContent className="flex-1">
        <MastersTabs />
        <ApproverNotice noun="customer" role={cfg ? cfg.customer_approver_role : undefined} canApprove={!!cfg?.can_approve_customers} />
        <ToolbarCard className="pl-[20px]">
          <StatusStrip value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} counts={q.data?.counts_by_status} />
          <ToolbarSpacer />
          <SearchField value={text} onChange={(v) => { setText(v); setPage(1); }} placeholder="Search name, code, GSTIN, phone or email" />
          {sortC.control}
        </ToolbarCard>
        {q.isError ? (
          <StateCard><ErrorState title="Couldn't load customers" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard>
        ) : (
          <TableCard fill>
            <THead gap={GAP}>
              <TH w={150}>Code</TH><TH grow>Customer</TH><TH w={170}>GSTIN</TH><TH w={150}>Phone</TH><TH w={150}>Status</TH><TH w={160}>Added</TH>
            </THead>
            {q.isPending ? <SkeletonRows rows={8} widths={[120, 260, 140, 110, 110, 120]} /> : q.data.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState
                  icon={IconUsers}
                  title={search ? 'No customer matches' : status === 'PENDING_APPROVAL' ? 'Nothing waiting for approval' : 'No customers'}
                  body={search ? 'Try another name, code, GSTIN or phone.' : cfg?.can_create_customers ? 'Add one with "New customer".' : 'New customers appear here once Sales adds them.'}
                />
              </div>
            ) : q.data.rows.map((c) => (
              <TR key={c.id} gap={GAP} onClick={() => setOpenId(c.id)} selected={openId === c.id}>
                <TD w={150} kind="id">{c.customer_code}</TD>
                <TD grow>
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{c.customer_name}</span>
                    {(c.trade_name || c.contact_person) && (
                      <span className="truncate text-[12px] leading-[16px] text-fg-2">{[c.trade_name, c.contact_person].filter(Boolean).join(' · ')}</span>
                    )}
                  </div>
                </TD>
                <TD w={170} kind="id">{c.gstin ?? 'Not registered'}</TD>
                <TD w={150} kind="small">{c.mobile ?? c.whatsapp ?? '—'}</TD>
                <TD w={150}><StatusBadge status={c.status} /></TD>
                <TD w={160} kind="small">{formatDate(c.created_at)}{c.created_by_name ? ` · ${c.created_by_name}` : ''}</TD>
              </TR>
            ))}
          </TableCard>
        )}
        {pages > 1 && <Pagination page={page} pages={pages} onChange={setPage} />}
      </PageContent>
      <CustomerDrawer
        open={creating}
        onClose={() => setCreating(false)}
        approverRole={cfg?.customer_approver_role}
        onSaved={(c) => { toast({ tone: 'success', title: `${c.customer_code} saved`, body: 'It now waits for approval.' }); setStatus('PENDING_APPROVAL'); setOpenId(c.id); }}
        onUseExisting={(d) => setOpenId(d.id)}
      />
      <CustomerDetail id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function CustomerDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const cfg = useMasterConfig().data;
  const q = useCustomer(id);
  const [editing, setEditing] = useState(false);
  const toast = useToast();
  const decide = useMdMutation(({ approve, text }: { approve: boolean; text?: string }) => mdApi.decideCustomer(id!, approve, text));
  const c = q.data;
  const canEdit = !!cfg?.can_create_customers && !!c && (c.status === 'PENDING_APPROVAL' || c.status === 'REJECTED');
  const canDecide = !!cfg?.can_approve_customers && c?.status === 'PENDING_APPROVAL';
  return (
    <>
      <Drawer
        open={!!id && !editing}
        onClose={() => { decide.reset(); onClose(); }}
        busy={decide.isPending}
        width={600}
        title={c ? c.customer_name : 'Customer'}
        subtitle={c ? <span className="font-mono">{c.customer_code}</span> : undefined}
        footer={(
          <>
            <Button kind="secondary" onClick={onClose}>Close</Button>
            {canEdit && <Button kind="primary" onClick={() => setEditing(true)}>{c?.status === 'REJECTED' ? 'Fix & resubmit' : 'Edit'}</Button>}
          </>
        )}
      >
        {q.isError ? <ErrorState title="Couldn't load the customer" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
          : !c ? <SkeletonRows rows={6} widths={[140, 260]} /> : (
            <>
              <div className="flex items-center gap-[8px]"><StatusBadge status={c.status} />
                {c.decided_at && <span className="text-[12px] leading-[16px] text-fg-2">{c.status === 'REJECTED' ? 'Rejected' : 'Decided'} {formatDateTime(c.decided_at)}{c.decided_by_name ? ` by ${c.decided_by_name}` : ''}</span>}
              </div>
              {c.decision_note && <p className="text-[14px] leading-[20px] text-fg">{c.status === 'REJECTED' ? 'Reason: ' : 'Note: '}{c.decision_note}</p>}
              {c.status === 'PENDING_APPROVAL' && (
                <p className="text-[14px] leading-[20px] text-fg-2">Pending customers can be used on a job inward; product quotes, sales orders and invoices need it approved.</p>
              )}
              <Facts rows={[
                ['Trade name', c.trade_name], ['Contact person', c.contact_person], ['Mobile', c.mobile], ['WhatsApp', c.whatsapp],
                ['Email', c.primary_email], ['Billing address', c.billing_address],
                ['GSTIN', c.gstin ? <span className="font-mono">{c.gstin}</span> : 'Not GST-registered (cash bill)'],
                ['State', c.state_code ? `${c.state_code}${c.state_name ? ` · ${c.state_name}` : ''}` : null],
                ['PAN', c.pan ? <span className="font-mono">{c.pan}</span> : null], ['Credit days', c.credit_days],
                // shown only when an older record has one (the note is no longer asked for, B-140)
                ...(c.duplicate_review_note ? [['Duplicate review', c.duplicate_review_note] as [string, string]] : []),
                ['Added', `${formatDateTime(c.created_at)}${c.created_by_name ? ` by ${c.created_by_name}` : ''}`],
              ]} />
              {canDecide && (
                <DecisionBox
                  noun="customer"
                  busy={decide.isPending}
                  error={decide.error}
                  onDecide={(approve, text) => decide.mutate({ approve, text }, {
                    onSuccess: (r) => toast({ tone: approve ? 'success' : 'neutral', title: `${r.customer_code} ${approve ? 'approved' : 'rejected'}` }),
                  })}
                />
              )}
            </>
          )}
      </Drawer>
      <CustomerDrawer
        open={editing}
        existing={c}
        onClose={() => setEditing(false)}
        onSaved={() => toast({ tone: 'success', title: 'Customer saved', body: 'It waits for approval.' })}
      />
    </>
  );
}
