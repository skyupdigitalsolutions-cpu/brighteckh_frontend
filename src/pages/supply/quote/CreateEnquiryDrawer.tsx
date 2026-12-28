// SE0 · Create enquiry drawer — Figma 237:42677 → Drawer 237:42773 (620 wide, p-28, gap 16; body gap 14).
// Title "New enquiry", subtitle "Number SE-BLR-###### is assigned when you save". Customer * (helper "Approved
// customers only") · Channel * chips (ENQUIRY_CHANNELS) · Enquiry details * · source evidence (dashed box) · Lines
// (15/20 SemiBold) table "Item (catalogue)" flex · Qty 80 → · Condition 150 · "Add line" ghost + muted hint.
// Footer: Cancel (secondary) + Save enquiry (primary, check icon).
// API: POST /sales-enquiries { customer_id, enquiry_channel, enquiry_details, source_evidence_uri?, lines[] }, line =
// { product_description, item_id?, requested_qty, uom, desired_condition? }. Evidence = POST /uploads file_uri.
// 053 (client demo 23 Dec 2026, A1): with no catalogue item the line is a NEW PART: part number + make + description go to Purchase,
// who links it to the Item Master later (Sales never creates Item Master items).
// Deviations: kit Drawer/field boxes (h-44, kit header/footer padding) as every other drawer in the app.
// Line editor (client feedback 28 Dec 2026, kit build): empty state "No lines yet" + primary "Add the first line"; added lines in a
// bordered table (Item / part · Qty · Condition · Remove), stacked with inline labels below 640 px; "Add line" = secondary button
// with a plus icon; each line has a red "Remove" (trash) button. The add form starts with two tabs, "From catalogue" (Item Master
// APPROVED / ACTIVE picker, required in that mode) and "New part (not in catalogue)" (part number + make + description, no item);
// new-part lines carry a "New part" badge. Description, qty and UoM are required in both modes (DTO).
// "+ New customer" (8 Dec 2026, master-data onboarding, kit build): opens the Customer master drawer over this form (the
// enquiry stays as typed). The new customer is PENDING APPROVAL, so it is not offered in the picker until the configured
// approver approves it; the form says so.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconCheck, IconPlus, IconSearch, IconSparkles, IconTrash } from '@tabler/icons-react';
import { formatQty } from '../../../lib/format';
import {
  Badge, Button, Drawer, FieldRow, FormErrors, Ic, InlineAlert, LookupPicker, MissingFields, RequiredLabel, TextInput, NumberInput, cx, useRequired,
} from '../../../ui/desktop';
import { CustomerDrawer } from '../../masters/CustomerDrawer';
import { ROLE_NAME, useMasterConfig, type Customer } from '../../masters/api';
import {
  ENQUIRY_CHANNELS, PRODUCT_CONDITIONS, supplyApi, useSupplyMutation, type CreateEnquiryBody, type EnquiryChannel,
} from '../api';
import { Chips, ConditionBadge, EvidenceInput, SectionLabel } from './local';
import { approvedCustomerSource, cellText, itemSource, useEvidence } from './data';

type Condition = (typeof PRODUCT_CONDITIONS)[number];
type DraftLine = {
  key: number; item_id?: string; label: string; description: string; qty: string; uom: string; condition: Condition | null;
  part_number?: string; manufacturer?: string;
};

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

      <LinesEditor
        lines={lines}
        adding={adding}
        onStartAdd={() => setAdding(true)}
        onAdd={(l) => { setLines((ls) => [...ls, { ...l, key: Date.now() }]); setAdding(false); }}
        onCancelAdd={() => setAdding(false)}
        onRemove={(key) => setLines((ls) => ls.filter((x) => x.key !== key))}
        error={req.error('lines')}
      />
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

type LineKind = 'catalogue' | 'new';

/** Lines of the enquiry: header + one row per line (stacks on a phone), an empty state, the add button and the add form. */
function LinesEditor({ lines, adding, onStartAdd, onAdd, onCancelAdd, onRemove, error }: {
  lines: DraftLine[]; adding: boolean; onStartAdd: () => void; onAdd: (l: Omit<DraftLine, 'key'>) => void; onCancelAdd: () => void;
  onRemove: (key: number) => void; error?: string | null;
}) {
  const newParts = lines.filter((l) => !l.item_id).length;
  return (
    <section aria-label="Enquiry lines" className="flex w-full flex-col gap-[12px]">
      <div className="flex w-full flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px]">
        <SectionLabel><RequiredLabel required>Lines</RequiredLabel></SectionLabel>
        {lines.length > 0 && (
          <span className="text-[13px] leading-[18px] text-fg-2">
            {lines.length} {lines.length === 1 ? 'line' : 'lines'}{newParts ? ` · ${newParts} new ${newParts === 1 ? 'part' : 'parts'}` : ''}
          </span>
        )}
      </div>

      {lines.length === 0 && !adding && (
        <div className={cx('flex w-full flex-col items-center gap-[10px] rounded-[16px] border border-dashed px-[16px] py-[20px] text-center',
          error ? 'border-st-blocked-bd' : 'border-line-strong')}>
          <p className="text-[14px] font-medium leading-[20px] text-fg">No lines yet</p>
          <p className="max-w-[420px] text-[13px] leading-[18px] text-fg-2">
            Add each product the customer asked for: pick it from the catalogue, or type a new part that isn't in the catalogue yet.
          </p>
          <Button kind="primary" icon={<Ic icon={IconPlus} size={18} />} onClick={onStartAdd}>Add the first line</Button>
        </div>
      )}

      {lines.length > 0 && (
        <div role="table" aria-label="Lines added" className="flex w-full flex-col overflow-clip rounded-[16px] border border-line">
          <div role="row" className="hidden w-full items-center gap-[12px] bg-subtle px-[16px] py-[10px] sm:flex">
            <span role="columnheader" className="min-w-0 flex-1 text-[12px] font-semibold leading-[16px] tracking-[0.24px] text-fg-2">Item / part</span>
            <span role="columnheader" className="w-[90px] text-right text-[12px] font-semibold leading-[16px] tracking-[0.24px] text-fg-2">Qty</span>
            <span role="columnheader" className="w-[120px] text-[12px] font-semibold leading-[16px] tracking-[0.24px] text-fg-2">Condition</span>
            <span role="columnheader" className="w-[96px]"><span className="sr-only">Actions</span></span>
          </div>
          {lines.map((l, i) => (
            <div key={l.key} role="row" data-testid="enquiry-line"
              className="flex w-full flex-col gap-[8px] border-t border-line px-[16px] py-[12px] max-sm:[&:nth-child(2)]:border-t-0 sm:flex-row sm:items-center sm:gap-[12px]">
              <div role="cell" className="flex min-w-0 flex-1 flex-col gap-[4px]">
                <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
                  <span className="min-w-0 break-words text-[14px] font-medium leading-[20px] text-fg">{l.label}</span>
                  {!l.item_id && <Badge tone="progress" label="New part" />}
                </div>
                {!l.item_id && (
                  <span className="text-[12px] leading-[16px] text-fg-2">
                    {[l.part_number && `Part no. ${l.part_number}`, l.manufacturer && `Make ${l.manufacturer}`].filter(Boolean).join(' · ') || 'No part number given'}
                    {' · Purchase links it to the catalogue'}
                  </span>
                )}
              </div>
              <div role="cell" className="flex items-center gap-[8px] sm:w-[90px] sm:justify-end">
                <span className="text-[12px] leading-[16px] text-fg-2 sm:hidden">Qty</span>
                <span className={cellText.num}>{formatQty(l.qty, l.uom)}</span>
              </div>
              <div role="cell" className="flex items-center gap-[8px] sm:w-[120px]">
                <span className="text-[12px] leading-[16px] text-fg-2 sm:hidden">Condition</span>
                {l.condition ? <ConditionBadge value={l.condition} /> : <span className="text-[14px] text-fg-muted">Any</span>}
              </div>
              <div role="cell" className="flex sm:w-[96px] sm:justify-end">
                <Button kind="ghost" aria-label={`Remove line ${i + 1}`} title="Remove this line" onClick={() => onRemove(l.key)}
                  icon={<Ic icon={IconTrash} size={18} />} className="-mx-[8px] text-st-blocked-fg hover:bg-st-blocked-bg">Remove</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {adding ? (
        <LineForm onAdd={onAdd} onCancel={onCancelAdd} lineNo={lines.length + 1} />
      ) : lines.length > 0 && (
        <div className="flex w-full">
          <Button kind="secondary" icon={<Ic icon={IconPlus} size={18} />} onClick={onStartAdd} className="max-sm:w-full">Add line</Button>
        </div>
      )}
      {error && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{error}</p>}
      <p className="text-[12px] leading-[16px] text-fg-muted">
        New parts go to Purchase, who adds them to the Item Master and gets supplier prices. Assemblies can't be sold here.
      </p>
    </section>
  );
}

function LineKindTabs({ value, onChange }: { value: LineKind; onChange: (k: LineKind) => void }) {
  const tab = (k: LineKind, label: string, icon: typeof IconSearch) => (
    <button
      type="button"
      role="tab"
      aria-selected={value === k}
      onClick={() => onChange(k)}
      className={cx('flex flex-1 items-center justify-center gap-[6px] rounded-[12px] px-[12px] py-[8px] text-[14px] font-medium leading-[20px]',
        value === k ? 'bg-accent text-fg-on-accent' : 'text-fg-2 hover:bg-subtle hover:text-fg')}
    >
      <Ic icon={icon} size={16} />
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Line type" className="flex w-full shrink-0 flex-wrap items-center gap-[4px] rounded-[16px] bg-surface p-[4px] ring-1 ring-line">
      {tab('catalogue', 'From catalogue', IconSearch)}
      {tab('new', 'New part (not in catalogue)', IconSparkles)}
    </div>
  );
}

function LineForm({ onAdd, onCancel, lineNo }: { onAdd: (l: Omit<DraftLine, 'key'>) => void; onCancel: () => void; lineNo: number }) {
  const [kind, setKind] = useState<LineKind>('catalogue');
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
    ...(kind === 'catalogue' ? { item: { label: 'Catalogue item', value: itemId, message: 'Pick the item, or switch to "New part".' } } : {}),
    description: { label: 'Description', value: description },
    qty: { label: 'Qty', value: qtyOk ? qty : null, message: 'Enter a quantity above 0' },
    uom: { label: 'UoM', value: uom },
  });

  function switchKind(k: LineKind) {
    if (k === kind) return;
    setKind(k);
    if (k === 'new') { setItemId(null); setCode(undefined); setDescription(''); }
    else { setPartNo(''); setMake(''); }
  }

  function add() {
    if (!req.ok) { req.showAll(); return; }
    const isNew = kind === 'new';
    onAdd({
      item_id: isNew ? undefined : itemId ?? undefined,
      label: !isNew && code ? `${code} · ${description.trim()}` : description.trim(),
      description: description.trim(),
      qty: qty.trim(),
      uom: uom.trim().toUpperCase(),
      condition,
      ...(isNew && partNo.trim() ? { part_number: partNo.trim() } : {}),
      ...(isNew && make.trim() ? { manufacturer: make.trim() } : {}),
    });
  }

  return (
    <div role="group" aria-label={`Line ${lineNo}`} className="flex w-full flex-col gap-[14px] rounded-[16px] border border-line bg-subtle p-[16px]">
      <p className="text-[14px] font-semibold leading-[20px] text-fg">Line {lineNo}</p>
      <LineKindTabs value={kind} onChange={switchKind} />
      {kind === 'catalogue' ? (
        <LookupPicker
          label="Catalogue item"
          helper="Search by item code or name"
          placeholder="Search item code or name"
          value={itemId}
          clearable
          onChange={(id, row) => {
            setItemId(id);
            setCode(row?.item_code);
            if (row) { setDescription(row.standard_name); setUom(row.base_uom); }
          }}
          source={itemSource}
          {...req.bind('item')}
        />
      ) : (
        <>
          <InlineAlert tone="neutral" title="New part">
            Type what the customer gave you. Purchase adds it to the Item Master later and gets supplier prices.
          </InlineAlert>
          <FieldRow gap={12}>
            <TextInput label="Part number" helper="As the customer gave it" value={partNo} maxLength={140} onChange={(e) => setPartNo(e.target.value)} placeholder="e.g. 6SL3210-1KE21" />
            <TextInput label="Make / manufacturer" value={make} maxLength={140} onChange={(e) => setMake(e.target.value)} placeholder="e.g. Siemens" />
          </FieldRow>
        </>
      )}
      <TextInput
        label="Description"
        value={description}
        maxLength={500}
        onChange={(e) => setDescription(e.target.value)}
        placeholder={kind === 'new' ? 'e.g. SINAMICS power module 7.5 kW' : 'Filled from the catalogue item'}
        {...req.bind('description')}
      />
      <FieldRow gap={12}>
        <NumberInput label="Qty" value={qty} onChange={(e) => setQty(e.target.value)} {...req.bind('qty')} />
        <TextInput label="UoM" value={uom} maxLength={16} onChange={(e) => setUom(e.target.value)} {...req.bind('uom')} />
      </FieldRow>
      <Chips label="Condition" options={PRODUCT_CONDITIONS} value={condition} onChange={setCondition} />
      <div className="flex w-full flex-wrap items-center justify-end gap-[8px]">
        <MissingFields missing={req.missing} />
        <Button kind="ghost" onClick={onCancel} className="max-sm:flex-1">Cancel</Button>
        <Button kind="primary" icon={<Ic icon={IconCheck} size={18} />} onClick={add} disabled={!req.ok} className="max-sm:flex-1">Add line</Button>
      </div>
    </div>
  );
}
