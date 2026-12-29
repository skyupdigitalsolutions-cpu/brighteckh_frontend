// Drawers for the Purchase enquiry sourcing page (053, client-demo feedback 23 Dec 2026). Kit drawers, no Figma frame.
// - LinkItemDrawer      A1: link a Sales-typed new part to an Item Master item (existing, or a NEW one Purchase creates here with the
//                       normal New item drawer). POST /enquiry-lines/:id/formalise. Once linked it cannot be changed.
// - SendToSuppliersDrawer B1: pick any number of Supplier Master suppliers (no cap) -> POST /sales-enquiries/:id/supplier-rfq.
//                       Already-asked suppliers are shown ticked and locked. The system does not email them (B-132).
// - BuildQuoteDrawer    B3: per line, choose the supplier quote (lowest pre-selected), margin % or ₹ per unit, see the customer price.
//                       Creates the quotation first when there is none (validity + terms), then POST /sales-quote-revisions/:id/costed-lines.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { IconCheck, IconPlus, IconSend } from '@tabler/icons-react';
import { http } from '../../../api/http';
import { formatINR, formatPaise, formatQty, rupeesToPaise } from '../../../lib/format';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import {
  Button, ChoiceChips, DateField, Drawer, FieldRow, FormErrors, Ic, InlineAlert, LookupPicker, NumberInput, SearchField, SelectField, TextInput,
  cx, useRequired, useToast, type LookupSource,
} from '../../../ui/desktop';
import type { S } from '../../../api/types';
import { NewMasterDrawer } from '../../masters/NewMasterDrawer';
import type { Page, Supplier } from '../../masters/api';
import { supplyApi } from '../api';
import { useItems } from '../quote/data';
import { costedPrice, sourcingApi, useSourcingMutation, type CostedLineBody, type SourcingDetail, type SourcingLine, type SupplierOffer } from './api';
import { todayIst } from '../../returns/helpers';

// ------------------------------------------------------------------ link a new part to the Item Master
type ItemRow = S<'FdnItemMasterRow'>;
// A new part may be linked to a DRAFT item Purchase has just created: it must be APPROVED / ACTIVE before the quote is issued.
const LINKABLE = ['APPROVED', 'ACTIVE', 'DRAFT', 'UNDER_REVIEW'] as const;
const linkableItemSource: LookupSource<ItemRow> = {
  useSearch: (search, enabled) => useQuery({
    queryKey: ['sales-sourcing', 'items', search],
    queryFn: async () => {
      const parts = await Promise.all(LINKABLE.map((status) =>
        http.get<ItemRow[]>('/masters/items', { params: { status, ...(search ? { search } : {}) } }).then((r) => r.data)));
      const rows = parts.flat().sort((a, b) => a.item_code.localeCompare(b.item_code));
      return { rows, total: rows.length };
    },
    enabled, staleTime: 30_000, placeholderData: keepPreviousData,
  }),
  useResolve: (ids) => {
    const { map, pending, error } = useItems(ids);
    return { data: map, isPending: pending && ids.length > 0, isFetching: pending, isError: !!error, error, refetch: () => undefined };
  },
  getId: (r) => r.id,
  getLabel: (r) => `${r.item_code} · ${r.standard_name}`,
  getSub: (r) => `${r.base_uom} · ${r.status === 'APPROVED' || r.status === 'ACTIVE' ? 'approved' : 'draft: approve it before issuing the quote'}`,
  noun: 'items',
};

export function LinkItemDrawer({ line, onClose }: { line: SourcingLine | null; onClose: () => void }) {
  const toast = useToast();
  const [item, setItem] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const m = useSourcingMutation((itemId: string) => sourcingApi.formalise(line!.id, itemId));
  useEffect(() => {
    if (line) { setItem(null); m.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line?.id]);
  const req = useRequired({ item: { label: 'Item Master item', value: item, message: 'Choose the item, or create a new one.' } });
  const link = (itemId: string) => m.mutate(itemId, {
    onSuccess: () => { toast({ tone: 'success', title: 'Part linked to the Item Master' }); onClose(); },
  });
  if (!line) return null;
  return (
    <>
      <Drawer
        open={!!line && !creating}
        onClose={onClose}
        busy={m.isPending}
        bodyGap={16}
        title="Link new part"
        subtitle={`Line ${line.line_no} · ${formatQty(line.requested_qty, line.uom)}`}
        onSubmit={() => { if (!req.ok || !item) { req.showAll(); return; } link(item); }}
        missing={req.missing}
        footer={(
          <>
            <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
            <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} icon={<Ic icon={IconCheck} size={18} />}>Link item</Button>
          </>
        )}
      >
        <div className="flex w-full flex-col gap-[4px] rounded-[14px] bg-subtle px-[16px] py-[12px]">
          <span className="text-[12px] leading-[16px] text-fg-2">Sales entered</span>
          <span className="text-[14px] font-medium leading-[20px] text-fg">{line.product_description}</span>
          <span className="text-[13px] leading-[18px] text-fg-2">
            {[line.part_number && `Part no. ${line.part_number}`, line.manufacturer && `Make ${line.manufacturer}`, line.notes].filter(Boolean).join(' · ') || 'No part number given'}
          </span>
        </div>
        <LookupPicker
          label="Item Master item"
          helper="Search by code or name. Linking is permanent for this enquiry line."
          placeholder="Search item code or name"
          value={item}
          onChange={(id) => setItem(id)}
          source={linkableItemSource}
          {...req.bind('item')}
        />
        <Button kind="secondary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setCreating(true)} disabled={m.isPending}>
          Not in the Item Master? Create a new item
        </Button>
        <FormErrors error={m.error} title="The part wasn't linked" />
      </Drawer>
      {creating && (
        <NewMasterDrawer
          kind="ITEM"
          onClose={() => setCreating(false)}
          onSaved={(id) => { setCreating(false); link(id); }}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------ send the supplier enquiry
export function SendToSuppliersDrawer({ open, detail, onClose }: { open: boolean; detail: SourcingDetail; onClose: () => void }) {
  const toast = useToast();
  const asked = useMemo(() => new Set((detail.rfq?.invites ?? []).map((i) => i.supplier_id).filter(Boolean) as string[]), [detail.rfq]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim(), 250);
  const q = useQuery({
    queryKey: ['md', 'suppliers', 'rfq-pick', search],
    queryFn: () => http.get<Page<Supplier>>('/suppliers', { params: { page_size: 50, status: 'ACTIVE', ...(search ? { search } : {}) } }).then((r) => r.data),
    enabled: open, placeholderData: keepPreviousData,
  });
  const m = useSourcingMutation((v: { ids: string[]; notes: string }) => sourcingApi.sendRfq(detail.id, v.ids, v.notes.trim() || undefined));
  useEffect(() => {
    if (open) { setPicked({}); setNotes(''); setText(''); m.reset(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ids = Object.keys(picked);
  const linked = detail.lines.filter((l) => !l.provisional).length;
  const toggle = (s: Supplier) => setPicked((p) => {
    const n = { ...p };
    if (n[s.id]) delete n[s.id]; else n[s.id] = s.display_name || s.legal_name;
    return n;
  });
  const submit = () => {
    if (!ids.length) return;
    m.mutate({ ids, notes }, {
      onSuccess: (d) => {
        toast({ tone: 'success', title: `Supplier enquiry ${d.rfq?.rfq_number ?? ''} saved`, body: `${ids.length} supplier${ids.length === 1 ? '' : 's'} added. Send it to them and record each quote here.` });
        onClose();
      },
    });
  };
  const rows = q.data?.rows ?? [];
  return (
    <Drawer
      open={open}
      onClose={onClose}
      busy={m.isPending}
      bodyGap={16}
      title={detail.rfq ? 'Add suppliers' : 'Send to suppliers'}
      subtitle={`${detail.enquiry_number} · ${linked} line${linked === 1 ? '' : 's'} linked to the Item Master`}
      onSubmit={submit}
      missing={ids.length ? [] : ['Supplier']}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!ids.length || linked === 0} icon={<Ic icon={IconSend} size={18} />}>
            {ids.length ? `Ask ${ids.length} supplier${ids.length === 1 ? '' : 's'}` : 'Choose suppliers'}
          </Button>
        </>
      )}
    >
      {linked === 0 && (
        <InlineAlert tone="blocked" title="Link the new parts first">Every line must be linked to an Item Master item before suppliers are asked.</InlineAlert>
      )}
      <InlineAlert tone="neutral" title="How this works">
        Brightech usually asks 4 to 5 suppliers. The system records who was asked; send the enquiry to them by email or phone, then record
        each supplier's quote on this page.
      </InlineAlert>
      <SearchField value={text} onChange={setText} width={472} placeholder="Search Supplier Master" label="Search suppliers" />
      <div role="group" aria-label="Suppliers" className="flex max-h-[380px] w-full flex-col gap-[6px] overflow-y-auto">
        {q.isPending ? <p className="text-[14px] text-fg-2">Loading suppliers…</p>
          : rows.length === 0 ? <p className="text-[14px] text-fg-2">No active supplier matches. Add suppliers in Stock › Suppliers.</p>
            : rows.map((s) => {
              const already = asked.has(s.id);
              const on = already || !!picked[s.id];
              return (
                <label key={s.id} className={cx('flex w-full cursor-pointer items-center gap-[12px] rounded-[14px] border px-[14px] py-[10px]',
                  on ? 'border-brand-border bg-brand-subtle' : 'border-line bg-surface hover:bg-subtle', already && 'cursor-default opacity-70')}>
                  <input type="checkbox" checked={on} disabled={already || m.isPending} onChange={() => toggle(s)} className="h-[16px] w-[16px] accent-brand" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{s.display_name || s.legal_name}</span>
                    <span className="truncate text-[12px] leading-[16px] text-fg-2">
                      {[s.supplier_code, s.contact_person, s.email || s.mobile].filter(Boolean).join(' · ')}{already ? ' · already asked' : ''}
                    </span>
                  </span>
                </label>
              );
            })}
      </div>
      <TextInput label="Note for the enquiry (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery needed by month end" />
      <FormErrors error={m.error} title="The supplier enquiry wasn't saved" />
    </Drawer>
  );
}

// ------------------------------------------------------------------ build the customer quote from supplier prices
type LineIn = { include: boolean; offer: string; kind: 'PERCENT' | 'AMOUNT'; value: string; reason: string };
const eligibleOffers = (l: SourcingLine) => l.offers.filter((o) => o.eligible).sort((a, b) => (a.price_rank ?? 99) - (b.price_rank ?? 99));

export function BuildQuoteDrawer({ open, detail, onClose }: { open: boolean; detail: SourcingDetail; onClose: () => void }) {
  const toast = useToast();
  const nav = useNavigate();
  const quote = detail.quotes[0] ?? null;
  const draftRevision = quote && quote.revision_status === 'DRAFT' ? quote.latest_revision_id : null;
  const costed = new Set((quote?.lines ?? []).map((l) => l.enquiry_line_id).filter(Boolean) as string[]);
  const candidates = detail.lines.filter((l) => !l.provisional && eligibleOffers(l).length > 0 && !(draftRevision && costed.has(l.id)));
  const [lines, setLines] = useState<Record<string, LineIn>>({});
  const [validity, setValidity] = useState('');
  const [payment, setPayment] = useState('');
  const [delivery, setDelivery] = useState('');
  const [warranty, setWarranty] = useState('');
  const [tax, setTax] = useState('');
  const [step, setStep] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setLines(Object.fromEntries(candidates.map((l) => [l.id, { include: true, offer: eligibleOffers(l)[0]!.offer_line_id, kind: 'PERCENT', value: '', reason: '' }])));
    setValidity(''); setPayment(''); setDelivery(''); setWarranty(''); setTax(''); setStep(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (id: string, p: Partial<LineIn>) => setLines((s) => ({ ...s, [id]: { ...s[id]!, ...p } }));
  const offerOf = (l: SourcingLine, id: string): SupplierOffer | undefined => l.offers.find((o) => o.offer_line_id === id);

  const m = useSourcingMutation(async (body: CostedLineBody[]) => {
    let revisionId = draftRevision;
    let quoteId = quote?.quote_id ?? null;
    if (!revisionId) {
      setStep('Starting the quotation…');
      const q = await supplyApi.createQuote({
        enquiry_id: detail.id, validity_until: validity, currency_code: 'INR',
        ...(payment.trim() ? { payment_terms: payment.trim() } : {}), ...(delivery.trim() ? { delivery_terms: delivery.trim() } : {}),
        ...(warranty.trim() ? { warranty_terms: warranty.trim() } : {}), ...(tax.trim() ? { tax_terms: tax.trim() } : {}),
      });
      quoteId = q.id;
      revisionId = q.revisions[0]!.id;
    }
    setStep('Pricing the lines…');
    const r = await sourcingApi.costedLines(revisionId!, body);
    return { ...r, quote_id: quoteId ?? r.quote_id };
  });

  const included = candidates.filter((l) => lines[l.id]?.include);
  const problems: string[] = [];
  for (const l of included) {
    const v = lines[l.id]!;
    if (!v.value.trim()) problems.push(`Line ${l.line_no}: margin`);
    else if (v.kind === 'PERCENT' ? !(Number(v.value) >= 0 && Number(v.value) <= 1000) : rupeesToPaise(v.value) == null) problems.push(`Line ${l.line_no}: margin is not a valid number`);
    const o = offerOf(l, v.offer);
    if (o && !o.is_lowest && !v.reason.trim()) problems.push(`Line ${l.line_no}: reason for not using the lowest quote`);
  }
  if (!included.length) problems.push('At least one line');
  if (!draftRevision && !validity) problems.push('Valid until');
  if (!draftRevision && validity && validity < todayIst()) problems.push("Valid until (can't be in the past)");

  const submit = () => {
    if (problems.length) return;
    const body: CostedLineBody[] = included.map((l) => {
      const v = lines[l.id]!;
      const o = offerOf(l, v.offer)!;
      return {
        enquiry_line_id: l.id, offer_line_id: o.offer_line_id, margin_kind: v.kind,
        ...(v.kind === 'PERCENT' ? { margin_percent: Number(v.value) } : { margin_amount_paise: rupeesToPaise(v.value)! }),
        ...(!o.is_lowest ? { not_lowest_reason: v.reason.trim() } : {}),
      };
    });
    m.mutate(body, {
      onSuccess: (r) => {
        toast({ tone: 'success', title: `${r.lines.length} line${r.lines.length === 1 ? '' : 's'} priced`, body: 'Check the quote, then issue it for Sales to send.' });
        onClose();
        nav(`/p/supply/quotes/${r.quote_id}`);
      },
      onSettled: () => setStep(null),
    });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      busy={m.isPending}
      bodyGap={16}
      width={640}
      title="Build customer quote"
      subtitle={quote ? `${quote.quote_number} · revision ${quote.revision_no} (${quote.revision_status.toLowerCase()})` : `${detail.enquiry_number} · a new quotation is started`}
      onSubmit={submit}
      missing={problems}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={problems.length > 0 || (!!quote && !draftRevision)} icon={<Ic icon={IconCheck} size={18} />}>
            Price {included.length || ''} line{included.length === 1 ? '' : 's'}
          </Button>
        </>
      )}
    >
      {quote && !draftRevision && (
        <InlineAlert tone="blocked" title={`${quote.quote_number} is ${quote.revision_status.toLowerCase()}`}>
          Open the quote and start a new revision to price it again.
        </InlineAlert>
      )}
      {!candidates.length && (!quote || draftRevision) && (
        <InlineAlert tone="neutral" title="Nothing to price yet">Record at least one compliant supplier quote for a line, or every priced line is already on the draft.</InlineAlert>
      )}
      {!quote && (
        <>
          <DateField label="Valid until" required min={todayIst()} value={validity} onChange={(e) => setValidity(e.target.value)}
            error={validity && validity < todayIst() ? "Valid until can't be in the past." : undefined} />
          <FieldRow gap={12}>
            <TextInput label="Payment terms" value={payment} onChange={(e) => setPayment(e.target.value)} placeholder="30 days from invoice" />
            <TextInput label="Delivery terms" value={delivery} onChange={(e) => setDelivery(e.target.value)} placeholder="Ex-works Bengaluru · 5 days" />
          </FieldRow>
          <FieldRow gap={12}>
            <TextInput label="Warranty" value={warranty} onChange={(e) => setWarranty(e.target.value)} placeholder="6 months" />
            <TextInput label="Tax terms" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="GST extra as applicable" />
          </FieldRow>
        </>
      )}
      {candidates.map((l) => {
        const v = lines[l.id];
        if (!v) return null;
        const offers = eligibleOffers(l);
        const o = offerOf(l, v.offer);
        const cost = o ? Number(o.unit_cost_paise) : NaN;
        const price = o && v.value.trim()
          ? costedPrice(cost, v.kind, v.kind === 'PERCENT' ? Number(v.value) : null, v.kind === 'AMOUNT' ? rupeesToPaise(v.value) : null)
          : null;
        return (
          <section key={l.id} aria-label={`Line ${l.line_no}`} className={cx('flex w-full flex-col gap-[12px] rounded-[16px] border p-[14px]', v.include ? 'border-line' : 'border-line opacity-60')}>
            <label className="flex w-full items-start gap-[10px]">
              <input type="checkbox" checked={v.include} onChange={(e) => set(l.id, { include: e.target.checked })} className="mt-[3px] h-[16px] w-[16px] accent-brand" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[14px] font-semibold leading-[20px] text-fg">Line {l.line_no} · {l.item_code ?? ''} {l.item_name ?? l.product_description}</span>
                <span className="text-[12px] leading-[16px] text-fg-2">{formatQty(l.requested_qty, l.uom)} requested · lowest {formatPaise(l.lowest_unit_cost_paise)} per unit</span>
              </span>
            </label>
            {v.include && (
              <>
                <SelectField label="Supplier quote" value={v.offer} onChange={(e) => set(l.id, { offer: e.target.value })}>
                  {offers.map((x) => (
                    <option key={x.offer_line_id} value={x.offer_line_id}>
                      {`${x.is_lowest ? 'Lowest · ' : ''}${x.supplier_name} · ${formatPaise(x.unit_cost_paise)} / unit${x.delivery_days != null ? ` · ${x.delivery_days} days` : ''}`}
                    </option>
                  ))}
                </SelectField>
                <FieldRow gap={12}>
                  <ChoiceChips
                    label="Margin as"
                    value={v.kind}
                    options={[{ value: 'PERCENT', label: '% of cost' }, { value: 'AMOUNT', label: '₹ per unit' }]}
                    onChange={(k) => set(l.id, { kind: k as 'PERCENT' | 'AMOUNT', value: '' })}
                  />
                  <NumberInput
                    label={v.kind === 'PERCENT' ? 'Margin %' : 'Margin (₹ per unit)'}
                    required
                    value={v.value}
                    min={0}
                    step={v.kind === 'PERCENT' ? '0.01' : '0.01'}
                    onChange={(e) => set(l.id, { value: e.target.value })}
                    placeholder={v.kind === 'PERCENT' ? '15' : '250.00'}
                  />
                </FieldRow>
                {o && !o.is_lowest && (
                  <TextInput label="Why not the lowest quote?" required value={v.reason} onChange={(e) => set(l.id, { reason: e.target.value })}
                    placeholder="Faster delivery / preferred make / better warranty" />
                )}
                <div className="flex w-full items-center gap-[16px] rounded-[14px] bg-brand-subtle px-[16px] py-[10px]">
                  <span className="text-[13px] leading-[18px] text-fg-2">Supplier {o ? formatPaise(o.unit_cost_paise) : '—'} {o && `(${formatINR(o.quoted_unit_price)} quoted)`}</span>
                  <span className="ml-auto text-[13px] leading-[18px] text-fg-2">Customer price per unit</span>
                  <span className="font-mono text-[15px] font-semibold leading-[20px] text-fg">{price != null ? formatPaise(price) : '—'}</span>
                </div>
              </>
            )}
          </section>
        );
      })}
      {step && <p className="text-[13px] text-fg-2" role="status">{step}</p>}
      <FormErrors error={m.error} title="The quote lines weren't saved" />
    </Drawer>
  );
}
