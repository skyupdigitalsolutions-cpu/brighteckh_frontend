// F · Receipts (BR-08 customer payments, FINANCE; kit build, no Figma frames).
//   /f/receipts              GET /payments: receipts with unallocated amount. "Record receipt" drawer.
//   /f/receipts/:receiptId   GET /payments/:id: allocations (repair AND product invoices) + "Allocate" drawer (POST /payments/:id/allocations).
// RecordPaymentDrawer is also opened from a repair invoice (that invoice pre-picked). An allocation can't exceed the receipt's
// unallocated amount or the invoice balance (server rule). A repair invoice reaching PAID closes its jobs.
import { PrintLink } from '../../print/PrintLink';
import { printHref } from '../../print/href';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IconCash, IconPlus } from '@tabler/icons-react';
import { formatDate, formatDateTime, formatPaise, paiseOr0, paiseToRupeesInput, rupeesToPaise } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  Button, DateField, Drawer, EmptyState, ErrorState, FormErrors, Ic, LookupPicker, PageContent, PageHeader, Pagination, SearchField,
  SelectField, SkeletonRows, StatusPill, TableCard, TD, TH, THead, TextInput, ToolbarCard, ToolbarSpacer, TR, errorBody, useRequired, useToast,
} from '../../ui/desktop';
import { Card, H2, MiniHead, MiniRow, Muted, Td, Th, TId, TNum, TText } from '../supply/order/ui';
import { Facts } from '../returns/ui';
import { todayIst } from '../returns/helpers';
import { billingApi, useBillingMutation, useInvoiceRegister, useReceipt, useReceipts, type ReceiptDetail } from './api';
import { invoiceHref } from './api';
import { customerPickSource } from './sources';
import { DetailFrame, Two } from './ui';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const GAP = 12;
const MODES = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'CASH', 'OTHER'];

export function ReceiptsListPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rec, setRec] = useState(false);
  const term = useDebouncedValue(search.trim(), 300);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('billing.receipts', { onChange: () => setPage(1) });
  const q = useReceipts({ page, page_size: PAGE_SIZE, sort: sortC.sort, search: term || undefined });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  return (
    <>
      <PageHeader title="Receipts" meta="Customer payments and how they are allocated to invoices"
        action={<Button icon={<Ic icon={IconPlus} size={18} />} onClick={() => setRec(true)}>Record receipt</Button>} />
      <PageContent>
        <ToolbarCard>
          <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Customer, reference" />
          <ToolbarSpacer />
          {sortC.control}
        </ToolbarCard>
        <TableCard fill>
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load receipts" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={IconCash} title={term ? 'No receipts match' : 'No receipts yet'} body={term ? 'Clear the search.' : 'Record a customer payment to allocate it to invoices.'} />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={110}>Received</TH><TH w={240}>Customer</TH><TH w={170}>Mode · reference</TH>
                <TH w={140} align="right">Amount</TH><TH w={140} align="right">Unallocated</TH><TH grow>Recorded</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={8} widths={[80, 180, 120, 90, 90, 160]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => (
                    <TR key={r.id} gap={GAP} to={`/f/receipts/${r.id}`}>
                      <TD w={110} kind="text">{formatDate(r.received_on)}</TD>
                      <TD w={240}><Two main={r.customer_name} sub={r.customer_code} /></TD>
                      <TD w={170}><Two main={r.payment_mode} sub={r.payment_reference ?? ''} /></TD>
                      <TD w={140} kind="number" align="right">{formatPaise(r.amount_paise)}</TD>
                      <TD w={140} kind="number" align="right">{formatPaise(r.unallocated_paise)}</TD>
                      <TD grow kind="small">{formatDateTime(r.recorded_at)}{r.recorded_by_name ? ` · ${r.recorded_by_name}` : ''}</TD>
                    </TR>
                  ))}
                </div>
              )}
              <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto pt-[16px]" />
            </>
          )}
        </TableCard>
      </PageContent>
      <RecordPaymentDrawer open={rec} onClose={() => setRec(false)} />
    </>
  );
}

/** Open invoices of one customer (repair + product), for allocation pickers. */
function useOpenInvoices(customerId: string | null) {
  return useInvoiceRegister({ customer_id: customerId ?? undefined, open: 'true', page_size: 100 }, !!customerId);
}

export function RecordPaymentDrawer({ open, onClose, customer, invoice }: {
  open: boolean; onClose: () => void; customer?: { id: string; name: string }; invoice?: { id: string; number: string; balance: string };
}) {
  const nav = useNavigate();
  const toast = useToast();
  const [cust, setCust] = useState<string | null>(customer?.id ?? null);
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState(todayIst());
  const [mode, setMode] = useState('');
  const [ref, setRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [inv, setInv] = useState('');
  const [alloc, setAlloc] = useState('');
  const invoices = useOpenInvoices(cust);
  const paise = rupeesToPaise(amount);
  const allocPaise = alloc.trim() ? rupeesToPaise(alloc) : null;
  const req = useRequired({
    cust: { label: 'Customer', value: cust },
    amount: { label: 'Amount', value: paise && paise > 0 ? amount : '' , message: 'Enter an amount in rupees' },
    on: { label: 'Received on', value: on },
    mode: { label: 'Payment mode', value: mode },
    alloc: { label: 'Amount to allocate', value: allocPaise && allocPaise > 0 ? alloc : '', when: !!inv, message: 'Enter the amount for this invoice' },
  });
  const m = useBillingMutation(() => billingApi.recordPayment({
    customer_id: cust!, amount_paise: paise!, received_on: on, payment_mode: mode,
    ...(ref.trim() ? { payment_reference: ref.trim() } : {}), ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
    ...(inv && allocPaise ? { allocations: [{ invoice_id: inv, amount_paise: allocPaise }] } : {}),
  }));
  useEffect(() => {
    if (!open) return;
    setCust(customer?.id ?? null); setAmount(invoice ? paiseToRupeesInput(invoice.balance) : ''); setOn(todayIst()); setMode(''); setRef('');
    setRemarks(''); setInv(invoice?.id ?? ''); setAlloc(invoice ? paiseToRupeesInput(invoice.balance) : ''); req.reset(); m.reset();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = invoices.data?.rows ?? [];
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record receipt" subtitle={invoice ? `For ${invoice.number}` : 'Customer payment'}
      missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate(undefined, { onSuccess: (r) => { onClose(); toast({ title: 'Receipt recorded' }); if (!invoice) nav(`/f/receipts/${r.id}`); } });
      }}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending} disabled={!req.ok}>Record receipt</Button>
      </>}>
      {customer ? <TextInput label="Customer" value={customer.name} readOnly disabled /> : (
        <LookupPicker label="Customer" source={customerPickSource} value={cust} onChange={(id) => { setCust(id); setInv(''); setAlloc(''); }} {...req.bind('cust')} />
      )}
      <TextInput label="Amount received (₹)" inputMode="decimal" placeholder="e.g. 25,000.00" value={amount} onChange={(e) => setAmount(e.target.value)} {...req.bind('amount')} />
      <DateField label="Received on" value={on} max={todayIst()} onChange={(e) => setOn(e.target.value)} {...req.bind('on')} />
      <SelectField label="Payment mode" value={mode} onChange={(e) => setMode(e.target.value)} placeholder="Pick one" {...req.bind('mode')}>
        {MODES.map((x) => <option key={x} value={x}>{x}</option>)}
      </SelectField>
      <TextInput label="Bank / UTR / cheque reference (optional)" value={ref} onChange={(e) => setRef(e.target.value)} />
      <TextInput label="Remarks (optional)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
      {cust && (
        <SelectField label="Allocate to invoice (optional)" value={inv} disabled={!!invoice} onChange={(e) => {
          setInv(e.target.value);
          const r = rows.find((x) => x.id === e.target.value);
          setAlloc(r ? paiseToRupeesInput(r.balance_paise) : '');
        }} placeholder={invoices.isPending ? 'Loading open invoices…' : rows.length ? 'Leave unallocated' : 'No open invoices'}
          helper="You can also allocate later from the receipt.">
          {invoice && !rows.some((r) => r.id === invoice.id) && <option value={invoice.id}>{invoice.number} · balance {formatPaise(invoice.balance)}</option>}
          {rows.map((r) => <option key={r.id} value={r.id}>{r.invoice_number} · balance {formatPaise(r.balance_paise)}</option>)}
        </SelectField>
      )}
      {inv && <TextInput label="Amount to allocate (₹)" inputMode="decimal" value={alloc} onChange={(e) => setAlloc(e.target.value)} {...req.bind('alloc')} />}
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function ReceiptDetailPage() {
  const { receiptId = '' } = useParams();
  const q = useReceipt(receiptId);
  return (
    <DetailFrame title="Receipt" q={q} backTo="/f/receipts" backLabel="Back to receipts">
      {() => <ReceiptDetailView r={q.data!} />}
    </DetailFrame>
  );
}

function ReceiptDetailView({ r }: { r: ReceiptDetail }) {
  const [alloc, setAlloc] = useState(false);
  const left = paiseOr0(r.unallocated_paise);
  return (
    <>
      <PageHeader title={`Receipt · ${formatPaise(r.amount_paise)}`} meta={`${r.customer_name ?? ''} · received ${formatDate(r.received_on)}`}
        action={<div className="flex items-center gap-[8px]"><PrintLink to={printHref.receipt(r.id)} />{left > 0n && <Button onClick={() => setAlloc(true)}>Allocate</Button>}</div>} />
      <PageContent>
        <Card>
          <H2>Receipt</H2>
          <Facts items={[
            { label: 'Customer', value: r.customer_name ?? '—' },
            { label: 'Mode', value: `${r.payment_mode}${r.payment_reference ? ` · ${r.payment_reference}` : ''}` },
            { label: 'Amount', value: formatPaise(r.amount_paise) },
            { label: 'Allocated', value: formatPaise(r.allocated_paise) },
            { label: 'Unallocated', value: formatPaise(r.unallocated_paise) },
            { label: 'Recorded', value: `${formatDateTime(r.recorded_at)}${r.recorded_by_name ? ` · ${r.recorded_by_name}` : ''}` },
            ...(r.remarks ? [{ label: 'Remarks', value: r.remarks }] : []),
          ]} />
        </Card>
        <Card>
          <H2>Allocations</H2>
          {r.allocations.length === 0 ? <Muted>Nothing allocated yet.</Muted> : (
            <>
              <MiniHead size="draft"><Th w={190}>Invoice</Th><Th w={130}>Kind</Th><Th w={140}>Status</Th><Th w={160}>When</Th><Th grow right>Amount</Th></MiniHead>
              {r.allocations.map((a) => (
                <MiniRow key={a.id} size="draft">
                  <Td w={190}><Link className="underline-offset-2 hover:underline" to={invoiceHref(a.invoice_id, a.invoice_type ?? 'REPAIR')}><TId>{a.invoice_number}</TId></Link></Td>
                  <Td w={130}><TText>{a.allocation_kind === 'CREDIT_NOTE_REVERSAL' ? 'Credit note reversal' : 'Allocation'}</TText></Td>
                  <Td w={140}><StatusPill domain="invoiceStatus" value={a.invoice_status} /></Td>
                  <Td w={160}><TText>{formatDateTime(a.allocated_at)}</TText></Td>
                  <Td grow right><TNum>{formatPaise(a.amount_paise)}</TNum></Td>
                </MiniRow>
              ))}
            </>
          )}
        </Card>
      </PageContent>
      <AllocateDrawer open={alloc} onClose={() => setAlloc(false)} r={r} />
    </>
  );
}

function AllocateDrawer({ open, onClose, r }: { open: boolean; onClose: () => void; r: ReceiptDetail }) {
  const toast = useToast();
  const invoices = useOpenInvoices(open ? r.customer_id : null);
  const [inv, setInv] = useState('');
  const [amount, setAmount] = useState('');
  const paise = rupeesToPaise(amount);
  const rows = useMemo(() => invoices.data?.rows ?? [], [invoices.data]);
  const req = useRequired({
    inv: { label: 'Invoice', value: inv },
    amount: { label: 'Amount', value: paise && paise > 0 ? amount : '', message: 'Enter an amount in rupees' },
  });
  const m = useBillingMutation(() => billingApi.allocate(r.id, { invoice_id: inv, amount_paise: paise! }));
  useEffect(() => { if (open) { setInv(''); setAmount(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string) => {
    setInv(id);
    const row = rows.find((x) => x.id === id);
    if (row) {
      const b = paiseOr0(row.balance_paise); const u = paiseOr0(r.unallocated_paise);
      setAmount(paiseToRupeesInput((b < u ? b : u).toString()));
    }
  };
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Allocate receipt" subtitle={`Unallocated ${formatPaise(r.unallocated_paise)}`}
      missing={req.missing}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Allocated' }); } }); }}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending} disabled={!req.ok}>Allocate</Button>
      </>}>
      <SelectField label="Invoice" value={inv} onChange={(e) => pick(e.target.value)} placeholder={invoices.isPending ? 'Loading open invoices…' : rows.length ? 'Pick an open invoice' : 'This customer has no open invoices'} {...req.bind('inv')}>
        {rows.map((x) => <option key={x.id} value={x.id}>{x.invoice_number} · {x.invoice_type === 'REPAIR' ? 'repair' : 'product'} · balance {formatPaise(x.balance_paise)}</option>)}
      </SelectField>
      <TextInput label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} {...req.bind('amount')}
        helper="Up to the receipt's unallocated amount and the invoice balance." />
      <FormErrors error={m.error} />
    </Drawer>
  );
}
