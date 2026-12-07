// BR-12 · Register a customer return (SALES). Kit drawer (P1 520 → 640 wide for the line table).
// 1. Pick the ORIGINAL BR-11 sales order (GET /sales-supply/orders, verified / delivered only, searchable).
// 2. Its lines load from GET /sales-orders/:id: only POD-delivered lines can be returned; qty <= delivered (the server also
//    subtracts quantity already authorised on other RMAs and refuses with its own text).
// 3. Case type, channel, complaint summary, optional request evidence (POST /uploads) → POST /return-cases.
// The customer is the sales order's customer (never typed): the server refuses a mismatch.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconFileSearch } from '@tabler/icons-react';
import { formatPaise, formatQty } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  Button, ChoiceChips, Drawer, EmptyState, FormErrors, InlineAlert, SearchField, SkeletonRows, TextAreaField, cx,
} from '../../ui/desktop';
import { useEvidence } from '../supply/order/evidence';
import { CompactInput, EvidenceUpload, MiniHead, MiniRow, Td, Th, TId, TNum, TStrong, TText } from '../supply/order/ui';
import { num, returnsApi, useOrderSearch, useReturnMutation, useSalesOrder, type RegisterBody } from './api';
import { parseQty } from './helpers';

const CASE_TYPES = ['CUSTOMER_RETURN', 'WRONG_SUPPLY', 'DAMAGED_DELIVERY', 'DEFECTIVE', 'DELIVERY_REFUSAL', 'OTHER'] as const;
const CHANNELS = ['EMAIL', 'WHATSAPP', 'PHONE', 'WEB', 'WALK_IN', 'OTHER'] as const;
const label = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

type LineInput = { qty: string; reason: string; serial: string };
const EMPTY: LineInput = { qty: '', reason: '', serial: '' };
/** The order-lines view types its key as nullable (a SQL view); real rows always carry it. */
const lid = (l: { sales_order_line_id: string | null }) => l.sales_order_line_id ?? '';

export function RegisterReturnDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search.trim(), 300);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [lines, setLines] = useState<Record<string, LineInput>>({});
  const [caseType, setCaseType] = useState<(typeof CASE_TYPES)[number] | null>(null);
  const [channel, setChannel] = useState<(typeof CHANNELS)[number] | null>(null);
  const [summary, setSummary] = useState('');
  const [touched, setTouched] = useState(false);
  const evidence = useEvidence();
  const orders = useOrderSearch(term, open && !orderId);
  const order = useSalesOrder(orderId);
  const m = useReturnMutation((b: RegisterBody) => returnsApi.register(b));

  useEffect(() => {
    if (!open) return;
    setSearch(''); setOrderId(null); setLines({}); setCaseType(null); setChannel(null); setSummary(''); setTouched(false);
    evidence.clear(); m.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const returnable = useMemo(() => (order.data?.lines ?? []).filter((l) => lid(l) !== '' && num(l.delivered_qty) > 0), [order.data]);
  const picked = returnable.filter((l) => (lines[lid(l)]?.qty ?? '').trim() !== '');
  const lineErrors = Object.fromEntries(picked.map((l) => {
    const v = lines[lid(l)];
    const q = parseQty(v.qty);
    const err = q == null ? 'Enter a quantity > 0' : q > num(l.delivered_qty) ? `Max ${formatQty(l.delivered_qty)} delivered` : !v.reason.trim() ? 'Reason required' : null;
    return [lid(l), err];
  }));
  const valid = !!order.data && picked.length > 0 && Object.values(lineErrors).every((e) => !e) && caseType && channel && summary.trim()
    && evidence.ev?.state !== 'uploading' && evidence.ev?.state !== 'failed';

  const set = (id: string, patch: Partial<LineInput>) => setLines((s) => ({ ...s, [id]: { ...EMPTY, ...s[id], ...patch } }));

  const submit = () => {
    setTouched(true);
    if (!valid || !order.data || !caseType || !channel) return;
    m.mutate({
      customer_id: order.data.customer_id,
      sales_order_id: order.data.id,
      case_type: caseType,
      source_channel: channel,
      complaint_summary: summary.trim(),
      ...(evidence.uri ? { source_evidence_uri: evidence.uri } : {}),
      lines: picked.map((l) => {
        const v = lines[lid(l)];
        return { sales_order_line_id: lid(l), qty: parseQty(v.qty)!, reason: v.reason.trim(), ...(v.serial.trim() ? { serial: v.serial.trim() } : {}) };
      }),
    }, { onSuccess: (c) => { onClose(); nav(`/s/returns/${c.id}`); } });
  };

  const chosen = orders.data?.rows.find((o) => o.id === orderId);
  return (
    <Drawer
      open={open} onClose={onClose} width={640} busy={m.isPending} onSubmit={submit}
      title="Register customer return"
      subtitle={order.data ? `${order.data.sales_order_number ?? 'Sales order'} · ${chosen?.customer_name ?? ''}` : 'Against the original BR-11 sales order'}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending}>Register return</Button>
      </>}
    >
      {!orderId ? (
        <div className="flex w-full flex-col gap-[10px]">
          <p className="text-[14px] font-medium leading-[20px] text-fg">Original sales order</p>
          <SearchField value={search} onChange={setSearch} width="full" placeholder="Search SO number, customer" autoFocus />
          {orders.isPending ? <SkeletonRows rows={4} widths={[110, 200, 80]} /> : orders.isError ? (
            <FormErrors error={orders.error} title="Couldn't load sales orders" />
          ) : orders.data.rows.length === 0 ? (
            <EmptyState icon={IconFileSearch} title="No delivered sales orders" body="Only verified or delivered orders can take a return." />
          ) : (
            <div className="flex w-full flex-col">
              <MiniHead size="draft"><Th w={150}>Order</Th><Th grow>Customer</Th><Th w={130}>Status</Th></MiniHead>
              {orders.data.rows.map((o) => (
                <MiniRow key={o.id} size="draft" onClick={() => setOrderId(o.id)}>
                  <Td w={150}><TId>{o.sales_order_number}</TId></Td>
                  <Td grow><TStrong>{o.customer_name}</TStrong></Td>
                  <Td w={130}><TText>{label(o.status)}</TText></Td>
                </MiniRow>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="flex w-full items-center gap-[10px]">
            <p className="min-w-px flex-1 text-[14px] leading-[20px] text-fg-2">
              Customer is taken from the order — it can&apos;t be changed.
            </p>
            <Button kind="ghost" onClick={() => { setOrderId(null); setLines({}); }} disabled={m.isPending}>Change order</Button>
          </div>
          {order.isPending ? <SkeletonRows rows={3} widths={[200, 60, 80]} /> : order.isError ? (
            <FormErrors error={order.error} title="Couldn't load the order" />
          ) : returnable.length === 0 ? (
            <InlineAlert tone="blocked" title="Nothing delivered on this order">Only quantity with a proof of delivery can be returned.</InlineAlert>
          ) : (
            <div className="flex w-full flex-col gap-[8px]">
              <p className="text-[14px] font-medium leading-[20px] text-fg">Lines to return</p>
              <p className="text-[12px] leading-[16px] text-fg-2">Leave the quantity empty for lines that are not coming back.</p>
              {returnable.map((l) => {
                const v = lines[lid(l)] ?? EMPTY;
                const err = touched ? lineErrors[lid(l)] : null;
                return (
                  <div key={lid(l)} className={cx('flex w-full flex-col gap-[8px] rounded-[16px] bg-subtle px-[16px] py-[12px]', err && 'ring-inside-danger')}>
                    <div className="flex w-full items-center gap-[10px]">
                      <span className="min-w-px flex-1 truncate text-[14px] font-medium leading-[20px] text-fg">{l.line_no}. {l.description_snapshot}</span>
                      <TNum>{formatQty(l.delivered_qty, l.uom)} delivered</TNum>
                      <TText>{formatPaise(l.unit_price_paise)}/{l.uom}</TText>
                    </div>
                    <div className="flex w-full flex-wrap items-start gap-[10px]">
                      <CompactInput label="Return qty" mono inputMode="decimal" className="w-[110px] shrink-0" value={v.qty} onChange={(e) => set(lid(l), { qty: e.target.value })} />
                      <CompactInput label="Reason" className="min-w-[160px] flex-1" value={v.reason} onChange={(e) => set(lid(l), { reason: e.target.value })} placeholder="e.g. bulged can on arrival" />
                      <CompactInput label="Serial (optional)" className="w-[150px] shrink-0" value={v.serial} onChange={(e) => set(lid(l), { serial: e.target.value })} />
                    </div>
                    {err && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{err}</p>}
                  </div>
                );
              })}
              {touched && picked.length === 0 && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Enter a quantity on at least one line.</p>}
            </div>
          )}
          <ChoiceChips label="Return type" value={caseType} onChange={setCaseType} options={CASE_TYPES.map((v) => ({ value: v, label: label(v) }))} error={touched && !caseType ? 'Pick one' : null} />
          <ChoiceChips label="Received via" value={channel} onChange={setChannel} options={CHANNELS.map((v) => ({ value: v, label: label(v) }))} error={touched && !channel ? 'Pick one' : null} />
          <TextAreaField label="Complaint summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} error={touched && !summary.trim() ? 'Required' : null} />
          <EvidenceUpload label="Request evidence (optional)" prompt="Attach the customer's email / chat export" evidence={evidence} />
        </>
      )}
      <FormErrors error={m.error} />
    </Drawer>
  );
}
