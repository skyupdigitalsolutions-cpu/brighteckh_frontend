// Figma "JIN-00033 · Add equipment group (drawer)" 177:108542 → kit Drawer (177:108580, 520 wide).
// Body 177:108587: Equipment (assembly)* picker slot + "Only APPROVED / ACTIVE assemblies" · Quantity received*
// stepper (44px square buttons, 1px border-strong, radius 14, gap 10; value 90 wide, Data/Number strong 14/20 mono
// SemiBold) + helper · Customer DC line (mono). Footer: Cancel + "Add group".
// POST /inward-receipts/{id}/equipment-groups (CreateEquipmentGroupDto: assembly_id, quantity_received, customer_dc_line?).
// Equipment = kit LookupPicker over GET /lookups/assemblies (assemblySource — the shared `assemblies` table that
// equipment groups reference, not /masters/assemblies). Status acceptance stays the DB's call.
import { useState } from 'react';
import { Button, Drawer, Field, FormErrors, LookupPicker, TextInput, useRequired } from '../../../../ui/desktop';
import { assemblySource, useAddEquipmentGroup, type InwardReceipt } from '../../api';

export function AddGroupDrawer({ open, onClose, receipt }: { open: boolean; onClose: () => void; receipt: InwardReceipt }) {
  const [assembly, setAssembly] = useState('');
  const [qty, setQty] = useState('1');
  const [dcLine, setDcLine] = useState('');
  const add = useAddEquipmentGroup(receipt.id);

  const n = /^\d+$/.test(qty.trim()) ? Number(qty.trim()) : NaN;
  // Mandatory (DTO + DB NOT NULL / CHECK quantity_received > 0): equipment and a whole quantity of 1 or more.
  const req = useRequired({
    assembly: { label: 'Equipment (assembly)', value: assembly, message: 'Choose the equipment (assembly)' },
    qty: { label: 'Quantity received', value: Number.isInteger(n) && n >= 1 ? n : null, message: 'Enter a whole number of units, 1 or more' },
  });
  const reset = () => { setAssembly(''); setQty('1'); setDcLine(''); req.reset(); add.reset(); };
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
    <Drawer
      open={open}
      onClose={close}
      busy={add.isPending}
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
        label="Equipment (assembly)"
        autoFocus
        placeholder="Select equipment"
        value={assembly || null}
        onChange={(id) => setAssembly(id ?? '')}
        source={assemblySource}
        {...req.bind('assembly')}
        helper="Only APPROVED / ACTIVE assemblies"
      />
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
  );
}
