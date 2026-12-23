// SE0 · Create enquiry drawer — Figma 237:42677 → Drawer 237:42773 (620 wide, p-28, gap 16; body gap 14).
// Title "New enquiry", subtitle "Number SE-BLR-###### is assigned when you save". Customer * (helper "Approved
// customers only") · Channel * chips (ENQUIRY_CHANNELS) · Enquiry details * · source evidence (dashed box) · Lines
// (15/20 SemiBold) table "Item (catalogue)" flex · Qty 80 → · Condition 150 · "Add line" ghost + muted hint.
// Footer: Cancel (secondary) + Save enquiry (primary, check icon).
// API: POST /sales-enquiries { customer_id, enquiry_channel, enquiry_details, source_evidence_uri?, lines[] }, line =
// { product_description, item_id?, requested_qty, uom, desired_condition? }. Evidence = POST /uploads file_uri.
// 053 (client demo 23 Dec 2026, A1): with no catalogue item the line is a NEW PART: part number + make + description go to Purchase,
// who links it to the Item Master later (Sales never creates Item Master items).
// Deviations: kit Drawer/field boxes (h-44, kit header/footer padding) as every other drawer in the app; the line
// editor (not drawn) is an inline form under the table: catalogue item (optional, Item Master APPROVED/ACTIVE) or
// free description, qty, UoM, condition; each line has a remove (x) control.
// "+ New customer" (8 Dec 2026, master-data onboarding, kit build): opens the Customer master drawer over this form (the
// enquiry stays as typed). The new customer is PENDING APPROVAL, so it is not offered in the picker until the configured
// approver approves it; the form says so.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconCheck, IconPlus, IconX } from '@tabler/icons-react';
import { formatQty } from '../../../lib/format';
import { Button, Drawer, FieldRow, FormErrors, Ic, InlineAlert, LookupPicker, MissingFields, TextInput, NumberInput, useRequired } from '../../../ui/desktop';
import { CustomerDrawer } from '../../masters/CustomerDrawer';
import { ROLE_NAME, useMasterConfig, type Customer } from '../../masters/api';
import {
  ENQUIRY_CHANNELS, PRODUCT_CONDITIONS, supplyApi, useSupplyMutation, type CreateEnquiryBody, type EnquiryChannel,
} from '../api';
import { Chips, ConditionBadge, EvidenceInput, MiniHead, MiniRow, SectionLabel, type Col } from './local';
import { approvedCustomerSource, cellText, itemSource, useEvidence } from './data';

type Condition = (typeof PRODUCT_CONDITIONS)[number];
type DraftLine = {
  key: number; item_id?: string; label: string; description: string; qty: string; uom: string; condition: Condition | null;
  part_number?: string; manufacturer?: string;
};
const COLS: Col[] = [{ grow: true }, { w: 80, right: true }, { w: 150 }, { w: 20 }];

export function CreateEnquiryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [customer, setCustomer] = useState<string | null>(null);
  const [channel, setChannel] = useState<EnquiryChannel | null>(null);
  const [details, setDetails] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [adding, setAdding] = useState(false);
  const [tried, setTried] = useState(false);
  const evidence = useEvidence();
  const cfg = useMasterConfig().data;
  const [newCustomer, setNewCustomer] = useState(false);
  const [created, setCreated] = useState<Customer | null>(null);
  /** Returning customer picked from the duplicate check but not approved yet (the picker lists approved customers only). */
  const [pendingUse, setPendingUse] = useState<string | null>(null);
  const m = useSupplyMutation((b: CreateEnquiryBody) => supplyApi.createEnquiry(b));
  // Mandatory (CreateEnquiryDto + DB): customer, channel, enquiry details, at least one line (description + qty + UoM).
  const req = useRequired({
    customer: { label: 'Customer', value: customer, message: 'Choose the customer.' },
    channel: { label: 'Channel', value: channel, message: 'Choose how the enquiry came in.' },
    details: { label: 'Enquiry details', value: details, message: 'Enter what the customer asked for.' },
    lines: { label: 'At least one line', value: lines, message: 'Add at least one line.' },
  });

  function reset() {
    setCustomer(null); setChannel(null); setDetails(''); setLines([]); setAdding(false); setTried(false); req.reset(); evidence.clear(); m.reset();
    setNewCustomer(false); setCreated(null); setPendingUse(null);
  }
  function close() { reset(); onClose(); }

  function submit() {
    setTried(true);
    if (!req.ok || !customer || !channel) { req.showAll(); return; }
    if (evidence.busy || evidence.failed) return;
    m.mutate({
      customer_id: customer,
      enquiry_channel: channel,
      enquiry_details: details.trim(),
      ...(evidence.uri ? { source_evidence_uri: evidence.uri } : {}),
      lines: lines.map((l) => ({
        product_description: l.description,
        ...(l.item_id ? { item_id: l.item_id } : {}),
        ...(!l.item_id && l.part_number ? { part_number: l.part_number } : {}),
        ...(!l.item_id && l.manufacturer ? { manufacturer: l.manufacturer } : {}),
        requested_qty: Number(l.qty),
        uom: l.uom,
        ...(l.condition ? { desired_condition: l.condition } : {}),
      })),
    }, { onSuccess: (e) => { reset(); onClose(); nav(`/s/enquiries/${e.id}`); } });
  }

  return (
    <>
    <Drawer
      open={open}
      onClose={close}
      // Busy while the New customer drawer is on top, so Escape / scrim close only that one.
      busy={m.isPending || newCustomer}
      width={620}
      bodyGap={16}
      title="New enquiry"
      subtitle="Number SE-BLR-###### is assigned when you save"
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || evidence.busy} icon={<Ic icon={IconCheck} size={18} />}>Save enquiry</Button>
        </>
      )}
    >
      <LookupPicker
        label="Customer"
        helper="Approved customers only"
        placeholder="Search customer name or code"
        value={customer}
        onChange={(id) => setCustomer(id)}
        source={approvedCustomerSource}
        {...req.bind('customer')}
      />
      {cfg?.can_create_customers && (
        <div className="-mt-[8px] flex w-full items-start">
          <Button kind="ghost" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setNewCustomer(true)}>New customer</Button>
        </div>
      )}
      {created && (
        <InlineAlert tone="progress" title={`${created.customer_code} ${created.customer_name} was added`}>
          It is waiting for approval{cfg?.customer_approver_role ? ` by ${ROLE_NAME[cfg.customer_approver_role] ?? cfg.customer_approver_role}` : ' (no approver is set up yet: ask the System Admin)'}.
          You can pick it here once it is approved; save this enquiry later or pick another customer.
        </InlineAlert>
      )}
      {pendingUse && (
        <InlineAlert tone="progress" title={`${pendingUse} already exists`}>
          It is still waiting for approval, so it can't be picked here yet. Save this enquiry once it is approved.
        </InlineAlert>
      )}
      <Chips label="Channel" required options={ENQUIRY_CHANNELS} value={channel} onChange={setChannel} error={req.error('channel')} />
      <TextInput
        label="Enquiry details"
        value={details}
        onChange={(e) => setDetails(e.target.value)}
        placeholder="What the customer asked for"
        {...req.bind('details')}
      />
      <EvidenceInput evidence={evidence} prompt="Attach the customer email / screenshot (optional)" />

      <SectionLabel>Lines</SectionLabel>
      <div className="flex w-full flex-col">
        <MiniHead cols={COLS} labels={['Item / new part', 'Qty', 'Condition', '']} />
        {lines.map((l) => (
          <MiniRow
            key={l.key}
            cols={COLS}
            cells={[
              <span className="flex min-w-0 flex-col">
                <span className={cellText.strong}>{l.label}</span>
                {!l.item_id && (
                  <span className="truncate text-[12px] leading-[16px] text-fg-2">
                    New part{[l.part_number && ` · Part no. ${l.part_number}`, l.manufacturer && ` · ${l.manufacturer}`].filter(Boolean).join('')}
                  </span>
                )}
              </span>,
              <span className={cellText.num}>{formatQty(l.qty, l.uom)}</span>,
              l.condition ? <ConditionBadge value={l.condition} /> : <span className="text-[14px] text-fg-muted">—</span>,
              <button type="button" aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="flex h-[20px] w-[20px] items-center justify-center text-fg-2 hover:text-fg">
                <Ic icon={IconX} size={16} />
              </button>,
            ]}
          />
        ))}
      </div>
      {adding ? (
        <LineForm onAdd={(l) => { setLines((ls) => [...ls, { ...l, key: Date.now() }]); setAdding(false); }} onCancel={() => setAdding(false)} />
      ) : (
        <div className="flex w-full items-start">
          <Button kind="ghost" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setAdding(true)}>Add line</Button>
        </div>
      )}
      {req.error('lines') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{req.error('lines')}</p>}
      <p className="text-[12px] leading-[16px] text-fg-muted">
        Pick a catalogue item, or type a new part (part number, make, description) when it isn't in the catalogue. Purchase adds new parts to
        the Item Master and gets supplier prices. Assemblies can't be sold here.
      </p>
      {tried && evidence.failed && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Retry or remove the evidence before saving.</p>}
      <FormErrors error={m.error} title="The enquiry wasn't saved" />
    </Drawer>
    {/* Outside the enquiry drawer: a nested portal's submit would bubble to the enquiry form. */}
    <CustomerDrawer
      open={open && newCustomer}
      onClose={() => setNewCustomer(false)}
      approverRole={cfg?.customer_approver_role}
      onSaved={(c) => setCreated(c)}
      onUseExisting={(d) => { setCreated(null); if (d.status === 'APPROVED') { setCustomer(d.id); setPendingUse(null); } else setPendingUse(`${d.code} ${d.name}`); }}
    />
    </>
  );
}

function LineForm({ onAdd, onCancel }: { onAdd: (l: Omit<DraftLine, 'key'>) => void; onCancel: () => void }) {
  const [itemId, setItemId] = useState<string | null>(null);
  const [code, setCode] = useState<string | undefined>();
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('');
  const [uom, setUom] = useState('NOS');
  const [condition, setCondition] = useState<Condition | null>(null);
  const [partNo, setPartNo] = useState('');
  const [make, setMake] = useState('');
  const qtyOk = /^\d+(\.\d{1,4})?$/.test(qty.trim()) && Number(qty) > 0;
  const req = useRequired({
    description: { label: 'Description', value: description },
    qty: { label: 'Qty', value: qtyOk ? qty : null, message: 'Enter a quantity above 0' },
    uom: { label: 'UoM', value: uom },
  });

  function add() {
    if (!req.ok) { req.showAll(); return; }
    onAdd({
      item_id: itemId ?? undefined,
      label: code ? `${code} · ${description.trim()}` : description.trim(),
      description: description.trim(),
      qty: qty.trim(),
      uom: uom.trim().toUpperCase(),
      condition,
      ...(!itemId && partNo.trim() ? { part_number: partNo.trim() } : {}),
      ...(!itemId && make.trim() ? { manufacturer: make.trim() } : {}),
    });
  }

  return (
    <div className="flex w-full flex-col gap-[14px] rounded-[16px] bg-subtle p-[16px]">
      <LookupPicker
        label="Catalogue item"
        helper="Optional · leave empty for a new part that isn't in the catalogue"
        placeholder="Search item code or name"
        value={itemId}
        clearable
        onChange={(id, row) => {
          setItemId(id);
          setCode(row?.item_code);
          if (row) { setDescription(row.standard_name); setUom(row.base_uom); }
        }}
        source={itemSource}
      />
      {!itemId && (
        <FieldRow gap={12}>
          <TextInput label="Part number (new part)" value={partNo} maxLength={140} onChange={(e) => setPartNo(e.target.value)} placeholder="6SL3210-1KE21" />
          <TextInput label="Make (new part)" value={make} maxLength={140} onChange={(e) => setMake(e.target.value)} placeholder="Siemens" />
        </FieldRow>
      )}
      <TextInput label="Description" value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} {...req.bind('description')} />
      <FieldRow gap={12}>
        <NumberInput label="Qty" value={qty} onChange={(e) => setQty(e.target.value)} {...req.bind('qty')} />
        <TextInput label="UoM" value={uom} maxLength={16} onChange={(e) => setUom(e.target.value)} {...req.bind('uom')} />
      </FieldRow>
      <Chips label="Condition" options={PRODUCT_CONDITIONS} value={condition} onChange={setCondition} />
      <div className="flex w-full items-center justify-end gap-[8px]">
        <MissingFields missing={req.missing} />
        <Button kind="ghost" onClick={onCancel}>Cancel</Button>
        <Button kind="secondary" icon={<Ic icon={IconPlus} size={18} />} onClick={add} disabled={!req.ok}>Add line</Button>
      </div>
    </div>
  );
}
