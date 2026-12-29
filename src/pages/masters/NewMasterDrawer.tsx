// New Item Master / Assembly Master record (BR-01B; backend migration 036 + Masters API). Kit build, no Figma frame.
// Purchase creates; the record starts DRAFT and Purchase approves it (the existing approve endpoint, PURCHASE only; BR-01
// proposes Technical + Data Steward approval — flagged as an open decision). The 12-digit code (CC SS TT + 6-digit sequence)
// is issued by the server from the chosen class (BR-01B IM-001 "never entered manually"); the class list is the active
// code dictionary. Mandatory (server DTO): record type / standard name / class / base UOM / use case / stock flag (item: no duplicate
// review note since 28 Dec 2026, B-140); standard name / class / type / core function / BOM status / repairable / saleable / note (assembly).
import { useMemo, useState } from 'react';
import { IconCheck } from '@tabler/icons-react';
import {
  Button, ChoiceChips, Drawer, FieldRow, FormErrors, Ic, InlineAlert, SelectField, TextAreaField, TextInput, useRequired, useToast,
} from '../../ui/desktop';
import { DuplicateReview } from './DuplicateReview';
import { useDuplicateCheck } from './useDuplicateCheck';
import { HSN_RE, duplicateOf, mdApi, useCodeDictionary, useMdMutation } from './api';

type Kind = 'ITEM' | 'ASSEMBLY';
const RECORD_TYPES = [{ value: 'ITEM', label: 'Item' }, { value: 'COMPONENT', label: 'Component' }, { value: 'CONSUMABLE', label: 'Consumable' }] as const;
const STOCK_FLAGS = [{ value: 'STOCK', label: 'Stock' }, { value: 'NON_STOCK', label: 'Non-stock' }, { value: 'CONSUMABLE', label: 'Consumable' }] as const;
const ASSEMBLY_TYPES = ['ELECTRONIC_CARD', 'MOTOR', 'DRIVE', 'MODULE', 'INSTRUMENT', 'OTHER'];
const BOM_STATUS = [{ value: 'KNOWN', label: 'Known' }, { value: 'PARTIAL', label: 'Partial' }, { value: 'UNKNOWN', label: 'Unknown' }, { value: 'NOT_APPLICABLE', label: 'Not applicable' }] as const;
const YES_NO = [{ value: 'yes' as const, label: 'Yes' }, { value: 'no' as const, label: 'No' }];
const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export function NewMasterDrawer({ kind, onClose, onSaved }: { kind: Kind; onClose: () => void; onSaved?: (id: string) => void }) {
  const toast = useToast();
  const dict = useCodeDictionary(kind);
  const noun = kind === 'ITEM' ? 'item' : 'assembly';
  const [f, setF] = useState({
    record_type: '', standard_name: '', klass: '', base_uom: 'NOS', use_case: '', stock_flag: '', short_description: '', hsn_tax: '',
    part_number: '', manufacturer: '',
    assembly_type: '', core_function: '', bom_status: '', duplicate_review_note: '',
  });
  const [repairable, setRepairable] = useState<'yes' | 'no' | null>(null);
  const [saleable, setSaleable] = useState<'yes' | 'no' | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const name = f.standard_name.trim();
  const dup = useDuplicateCheck(name.length >= 3 ? `${kind}|${name}` : '', () => mdApi.itemDuplicates(name, kind));
  const hsnBad = !!f.hsn_tax.trim() && !HSN_RE.test(f.hsn_tax.trim());
  const isItem = kind === 'ITEM';

  const spec = useMemo(() => ({
    standard_name: { label: 'Standard name', value: f.standard_name },
    klass: { label: 'Class (CC / SS / TT)', value: f.klass },
    ...(isItem ? {
      record_type: { label: 'Record type', value: f.record_type },
      base_uom: { label: 'Base UOM', value: f.base_uom },
      use_case: { label: 'Use case', value: f.use_case },
      stock_flag: { label: 'Stock flag', value: f.stock_flag },
      // CreateItemDto: the part number is optional; a manufacturer is required with it (the part row needs one)
      manufacturer: { label: 'Manufacturer', value: f.manufacturer, when: !!f.part_number.trim(), message: 'Enter the manufacturer of this part number.' },
    } : {
      assembly_type: { label: 'Assembly type', value: f.assembly_type },
      core_function: { label: 'Core function', value: f.core_function },
      bom_status: { label: 'BOM status', value: f.bom_status },
      repairable: { label: 'Repairable', value: repairable },
      saleable: { label: 'Saleable', value: saleable },
    }),
    // B-140 (28 Dec 2026): no note on items (the same-name check replaces it); the Assembly Master still requires one.
    ...(isItem ? {} : { duplicate_review_note: { label: 'Duplicate review note', value: f.duplicate_review_note, message: 'Say what you checked' } }),
    confirm: { label: `Confirm it is a different ${noun}`, value: confirmed ? 'yes' : null, when: dup.sameName },
  }), [f, isItem, repairable, saleable, confirmed, dup.sameName, noun]);
  const req = useRequired(spec);

  const m = useMdMutation(async (b: Record<string, unknown>): Promise<{ id: string; code: string }> => {
    if (isItem) { const r = await mdApi.createItem(b); return { id: r.id, code: r.item_code }; }
    const r = await mdApi.createAssembly(b); return { id: r.id, code: r.assembly_code };
  });
  const serverDup = duplicateOf(m.error);

  function submit() {
    if (!req.ok || hsnBad) { req.showAll(); return; }
    const [cc, ss, tt] = f.klass.split('-');
    const common = {
      standard_name: name, cc, ss, tt, ...(isItem ? {} : { duplicate_review_note: f.duplicate_review_note.trim() }), ...(confirmed ? { confirm_not_duplicate: true } : {}),
    };
    const body = isItem ? {
      ...common, record_type: f.record_type, base_uom: f.base_uom.trim(), use_case: f.use_case.trim(), stock_flag: f.stock_flag,
      ...(f.short_description.trim() ? { short_description: f.short_description.trim() } : {}),
      ...(f.hsn_tax.trim() ? { hsn_tax: f.hsn_tax.trim() } : {}),
      ...(f.part_number.trim() ? { part_number: f.part_number.trim(), manufacturer: f.manufacturer.trim() } : {}),
    } : {
      ...common, assembly_type: f.assembly_type, core_function: f.core_function.trim(), bom_status: f.bom_status,
      repairable: repairable === 'yes', saleable: saleable === 'yes',
    };
    m.mutate(body, {
      onSuccess: (r) => {
        toast({ tone: 'success', title: `${r.code} saved as draft`, body: `Approve it to make the ${noun} usable.` });
        onSaved?.(r.id);
        onClose();
      },
    });
  }

  const noClasses = dict.data && dict.data.length === 0;
  return (
    <Drawer
      open
      onClose={onClose}
      busy={m.isPending}
      width={640}
      bodyGap={16}
      title={isItem ? 'New item' : 'New assembly'}
      subtitle="The 12-digit code is issued from the class when you save · it starts as a draft until Purchase approves it"
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok || hsnBad} icon={<Ic icon={IconCheck} size={18} />}>Save draft</Button>
        </>
      )}
    >
      {noClasses && (
        <InlineAlert tone="blocked" title="No classes in the code dictionary">
          The BR-01A code dictionary has no active {noun} class yet, so no code can be issued. Ask the System Admin to load it.
        </InlineAlert>
      )}
      <TextInput label="Standard name" value={f.standard_name} maxLength={300} onChange={(e) => set('standard_name')(e.target.value)} {...req.bind('standard_name')} />
      <SelectField label="Class (CC / SS / TT)" value={f.klass} placeholder="Select class" onChange={(e) => set('klass')(e.target.value)} {...req.bind('klass')}
        helper="Sets the first six digits of the code">
        {(dict.data ?? []).map((d) => <option key={`${d.cc}-${d.ss}-${d.tt}`} value={`${d.cc}-${d.ss}-${d.tt}`}>{d.cc} {d.ss} {d.tt} · {d.label}</option>)}
      </SelectField>
      {isItem ? (
        <>
          <ChoiceChips label="Record type" value={f.record_type || null} options={[...RECORD_TYPES]} onChange={set('record_type')} required error={req.error('record_type')} />
          <FieldRow gap={12}>
            <TextInput label="Base UOM" value={f.base_uom} maxLength={20} onChange={(e) => set('base_uom')(e.target.value.toUpperCase())} {...req.bind('base_uom')} />
            <TextInput label="HSN code" mono inputMode="numeric" maxLength={8} value={f.hsn_tax} onChange={(e) => set('hsn_tax')(e.target.value.replace(/\D/g, ''))}
              error={hsnBad ? '4 to 8 digits' : null} helper="Needed before the item can be invoiced on a product sale" />
          </FieldRow>
          <ChoiceChips label="Stock flag" value={f.stock_flag || null} options={[...STOCK_FLAGS]} onChange={set('stock_flag')} required error={req.error('stock_flag')} />
          <TextInput label="Use case" value={f.use_case} maxLength={500} onChange={(e) => set('use_case')(e.target.value)} {...req.bind('use_case')} />
          {/* 057: entered once here; every RFQ, quote, PO, GRN and invoice line of this item then shows it */}
          <FieldRow gap={12}>
            <TextInput label="Part number" mono value={f.part_number} maxLength={120} onChange={(e) => set('part_number')(e.target.value)}
              helper="Optional · shown on every quote, PO, GRN and invoice line of this item" />
            <TextInput label="Manufacturer" value={f.manufacturer} maxLength={200} onChange={(e) => set('manufacturer')(e.target.value)} {...req.bind('manufacturer')} />
          </FieldRow>
          <TextAreaField label="Short description" rows={2} maxLength={1000} value={f.short_description} onChange={(e) => set('short_description')(e.target.value)} />
        </>
      ) : (
        <>
          <SelectField label="Assembly type" value={f.assembly_type} placeholder="Select type" onChange={(e) => set('assembly_type')(e.target.value)} {...req.bind('assembly_type')}>
            {ASSEMBLY_TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}
          </SelectField>
          <TextInput label="Core function" value={f.core_function} maxLength={500} onChange={(e) => set('core_function')(e.target.value)} {...req.bind('core_function')} />
          <ChoiceChips label="BOM status" value={f.bom_status || null} options={[...BOM_STATUS]} onChange={set('bom_status')} required error={req.error('bom_status')} />
          <FieldRow gap={12}>
            <ChoiceChips label="Repairable" value={repairable} options={YES_NO} onChange={setRepairable} required error={req.error('repairable')} />
            <ChoiceChips label="Saleable" value={saleable} options={YES_NO} onChange={setSaleable} required error={req.error('saleable')} />
          </FieldRow>
        </>
      )}
      <DuplicateReview noun={noun} matches={dup.matches} checking={dup.checking} confirmed={confirmed} onConfirm={setConfirmed} />
      {req.error('confirm') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Tick the box to confirm this is a different {noun}</p>}
      {!isItem && (
        <TextAreaField label="Duplicate review note" rows={2} maxLength={1000} value={f.duplicate_review_note} placeholder="e.g. Searched name and part number: no existing record"
          onChange={(e) => set('duplicate_review_note')(e.target.value)} {...req.bind('duplicate_review_note')} />
      )}
      {serverDup && !dup.matches.length && (
        <DuplicateReview noun={noun} matches={serverDup.matches} checking={false} confirmed={confirmed} onConfirm={setConfirmed} />
      )}
      <FormErrors error={m.error} title={`The ${noun} wasn't saved`} />
    </Drawer>
  );
}
