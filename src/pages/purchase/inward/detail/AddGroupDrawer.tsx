// Figma "JIN-00033 · Add equipment group (drawer)" 177:108542 → kit Drawer (177:108580, 520 wide).
// Body 177:108587: Equipment (assembly)* picker slot + "Only APPROVED / ACTIVE assemblies" · Quantity received*
// stepper (44px square buttons, 1px border-strong, radius 14, gap 10; value 90 wide, Data/Number strong 14/20 mono
// SemiBold) + helper · Customer DC line (mono). Footer: Cancel + "Add group".
// POST /inward-receipts/{id}/equipment-groups (CreateEquipmentGroupDto: assembly_id, quantity_received, customer_dc_line?).
// Equipment = kit LookupPicker over GET /lookups/assemblies (assemblySource — the shared `assemblies` table that
// equipment groups reference, not /masters/assemblies). Status acceptance stays the DB's call (br02_group_assembly_guard:
// PENDING_APPROVAL or APPROVED).
// "+ New equipment model" (29 Dec 2026): opens the Equipment models create drawer (POST /equipment-models, PURCHASE) over this
// form; the new model is PENDING_APPROVAL, which the group accepts, so it is selected at once (the unit can be received now;
// invoicing its jobs still needs the model APPROVED, BR-08 D6).
import { useState } from 'react';
import { IconPlus } from '@tabler/icons-react';
import { Button, Drawer, Field, FormErrors, Ic, InlineAlert, LookupPicker, TextInput, useRequired } from '../../../../ui/desktop';
import { useMe } from '../../../../auth/AuthProvider';
import { NewEquipmentDrawer } from '../../../masters/EquipmentModelsPage';
import type { EquipmentModel } from '../../../masters/api';
import { assemblySource, useAddEquipmentGroup, type InwardReceipt } from '../../api';

export function AddGroupDrawer({ open, onClose, receipt }: { open: boolean; onClose: () => void; receipt: InwardReceipt }) {
  const [assembly, setAssembly] = useState('');
  const [qty, setQty] = useState('1');
  const [dcLine, setDcLine] = useState('');
  const [newModel, setNewModel] = useState(false);
  const [created, setCreated] = useState<EquipmentModel | null>(null);
  const canCreateModel = useMe().role === 'PURCHASE';
  const add = useAddEquipmentGroup(receipt.id);

  const n = /^\d+$/.test(qty.trim()) ? Number(qty.trim()) : NaN;
  // Mandatory (DTO + DB NOT NULL / CHECK quantity_received > 0): equipment and a whole quantity of 1 or more.
  const req = useRequired({
    assembly: { label: 'Equipment (assembly)', value: assembly, message: 'Choose the equipment (assembly)' },
    qty: { label: 'Quantity received', value: Number.isInteger(n) && n >= 1 ? n : null, message: 'Enter a whole number of units, 1 or more' },
  });
  const reset = () => { setAssembly(''); setQty('1'); setDcLine(''); setCreated(null); setNewModel(false); req.reset(); add.reset(); };
  const close = () => { reset(); onClose(); };

  const submit = () => {
    if (!req.ok) { req.showAll(); return; }
    add.mutate(
      { assembly_id: assembly, quantity_received: n, ...(dcLine.trim() ? { customer_dc_line: dcLine.trim() } : {}) },
      { onSuccess: () => { reset(); onClose(); } },
    );
  };
  const step = (d: number) => setQty((q) => String(Math.max(1, (Number.isInteger(Number(q)) ? Number(q) : 1) + d)));

  return (
    <>
    <Drawer
      open={open}
      onClose={close}
      // Busy while the New equipment model drawer is on top, so Escape / scrim close only that one.
      busy={add.isPending || newModel}
      title="Add equipment group"
      subtitle={receipt.jin_number}
      onSubmit={submit}
      missing={req.missing}
      footer={
        <>
          <Button kind="secondary" onClick={close} disabled={add.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={add.isPending} disabled={!req.ok}>Add group</Button>
        </>
      }
    >
      <LookupPicker
        // no autoFocus: the list opens on focus and would cover "+ New equipment model" (same as New enquiry's customer picker)
        label="Equipment (assembly)"
        placeholder="Select equipment"
        value={assembly || null}
        onChange={(id) => { setAssembly(id ?? ''); if (id !== created?.id) setCreated(null); }}
        source={assemblySource}
        {...req.bind('assembly')}
        helper="Approved models, or ones still waiting for approval"
      />
      {canCreateModel && (
        <div className="-mt-[8px] flex w-full items-start">
          <Button kind="ghost" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setNewModel(true)} disabled={add.isPending}>New equipment model</Button>
        </div>
      )}
      {created && created.id === assembly && (
        <InlineAlert tone="progress" title={`${created.assembly_code} ${created.assembly_name} was added and selected`}>
          You can receive the unit now. The model waits for approval in Stock › Equipment models; its jobs can be invoiced once it is approved.
        </InlineAlert>
      )}
      <Field
        label="Quantity received"
        required
        error={req.error('qty')}
        helper="Each unit becomes its own record — and later its own Job ID."
      >
        <div className="flex items-center gap-[10px] overflow-clip">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() => step(-1)}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-clip rounded-[14px] border border-line-strong text-[18px] font-semibold leading-[24px] text-fg hover:bg-subtle"
          >
            −
          </button>
          <input
            aria-label="Quantity received"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            onBlur={() => req.touch('qty')}
            aria-required
            className="w-[90px] shrink-0 bg-transparent text-center font-mono text-[14px] font-semibold leading-[20px] text-fg focus:outline-none"
          />
          <button
            type="button"
            aria-label="Increase quantity"
            onClick={() => step(1)}
            className="flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-clip rounded-[14px] border border-line-strong text-[18px] font-semibold leading-[24px] text-fg hover:bg-subtle"
          >
            +
          </button>
        </div>
      </Field>
      <TextInput label="Customer DC line" mono placeholder="Line 1" value={dcLine} onChange={(e) => setDcLine(e.target.value)} />
      <FormErrors error={add.error} />
    </Drawer>
    {open && newModel && (
      <NewEquipmentDrawer onClose={() => setNewModel(false)} onSaved={(m) => { setCreated(m); setAssembly(m.id); req.touch('assembly'); }} />
    )}
    </>
  );
}
