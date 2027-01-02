// Shared pieces for the BR-12 (customer returns) and BR-13 (supplier returns) screens. No Figma frames exist for either
// module; everything is composed from the desktop kit and the BR-11 order-page pieces (src/pages/supply/order/ui.tsx:
// Card r24, H2/H3, KVBox, mini tables, EvidenceUpload, ReasonStrip) so the screens read as native.
// - ReturnsTabs: Purchase "Returns" pill sub-tabs (Customer returns · Supplier returns), the SupplyTabs treatment.
// - FinanceApTabs: Finance "Supplier AP" pill sub-tabs (AP requests · Supplier invoices · Supplier returns).
// - Blocked: a CLIENT-UNCONFIRMED / server gate shown honestly — lock strip with the reason, never a fake action.
// - ReasonDrawer: the one-textarea action drawer (cancel, close, decide, resolve …) with the server refusal under it.
// - Facts: the header meta row (label over value), as the BR-11 order header card.
import { useEffect, useState, type ReactNode } from 'react';
import { IconLock } from '@tabler/icons-react';
import { Button, ChoiceChips, Drawer, FormErrors, Ic, TabLink, TextAreaField, cx, useRequired } from '../../ui/desktop';

export function ReturnsTabs() {
  return (
    <nav aria-label="Returns" className="glass-strong flex w-full items-start gap-[32px] overflow-x-auto overflow-y-clip rounded-t-card px-[24px] py-[6px]">
      <TabLink to="/p/returns" end label="Customer returns (RMA)" />
      <TabLink to="/p/returns/supplier" label="Supplier returns" />
    </nav>
  );
}

export function FinanceApTabs() {
  return (
    <nav aria-label="Supplier AP" className="glass-strong flex w-full items-start gap-[32px] overflow-x-auto overflow-y-clip rounded-t-card px-[24px] py-[6px]">
      <TabLink to="/f/supplier-ap" end label="AP requests" />
      <TabLink to="/f/supplier-ap/invoices" label="Supplier invoices" />
      <TabLink to="/f/supplier-ap/returns" label="Supplier returns" />
    </nav>
  );
}

/** A step the server will refuse: lock strip (blocked tone) + the reason in the server's own terms. */
export function Blocked({ title, children, className }: { title: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex w-full items-start gap-[10px] overflow-clip rounded-t-alert bg-st-blocked-bg px-[12px] py-[10px] text-st-blocked-fg', className)}>
      <Ic icon={IconLock} size={16} className="mt-[2px] shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <p className="text-[14px] font-medium leading-[20px]">{title}</p>
        {children && <p className="text-[12px] leading-[16px]">{children}</p>}
      </div>
    </div>
  );
}

export function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <div className="flex w-full flex-wrap items-start gap-x-[32px] gap-y-[12px]">
      {items.map((f) => (
        <div key={f.label} className="flex min-w-0 flex-col items-start gap-[4px]">
          <p className="whitespace-nowrap text-[12px] leading-[16px] text-fg-2">{f.label}</p>
          <div className="text-[14px] font-medium leading-[20px] text-fg">{f.value}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * One-reason action drawer. `choices` adds a decision chip row (e.g. APPROVED / REJECTED / HOLD). `run` returns the
 * mutation promise; the drawer closes on success and shows the server text on refusal.
 */
export function ReasonDrawer<C extends string>({
  open, onClose, title, subtitle, label = 'Reason', placeholder, submitLabel, run, busy, error, choices, choiceLabel = 'Decision',
  defaultChoice, children, danger, optional,
}: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; label?: string; placeholder?: string;
  submitLabel: string | ((c: C | null) => string); run: (reason: string, choice: C | null) => Promise<unknown>; busy: boolean; error: unknown;
  choices?: { value: C; label: string }[]; choiceLabel?: string; defaultChoice?: C; children?: ReactNode; danger?: boolean;
  /** The reason may be empty (e.g. an optional note). */
  optional?: boolean;
}) {
  const [reason, setReason] = useState('');
  const [choice, setChoice] = useState<C | null>(defaultChoice ?? null);
  // Mandatory (same as the API: every decision / cancel / close / resolve needs a reason): the decision chip when shown,
  // and the text unless `optional`. Submit stays disabled until they are filled.
  const req = useRequired({
    choice: { label: choiceLabel, value: choice, when: !!choices, message: 'Pick one' },
    reason: { label, value: reason, when: !optional },
  });
  useEffect(() => { if (open) { setReason(''); setChoice(defaultChoice ?? null); req.reset(); } }, [open, defaultChoice]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = () => {
    if (!req.ok) { req.showAll(); return; }
    run(reason.trim(), choice).then(onClose, () => undefined);
  };
  const label2 = typeof submitLabel === 'function' ? submitLabel(choice) : submitLabel;
  return (
    <Drawer
      open={open} onClose={onClose} title={title} subtitle={subtitle} busy={busy} onSubmit={submit} missing={req.missing}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind={danger ? 'danger' : 'primary'} type="submit" busy={busy} disabled={!req.ok}>{label2}</Button>
      </>}
    >
      {children}
      {choices && (
        <ChoiceChips label={choiceLabel} value={choice} options={choices} onChange={setChoice} required error={req.error('choice')} />
      )}
      <TextAreaField
        label={label} value={reason} rows={4} placeholder={placeholder}
        onChange={(e) => setReason(e.target.value)} {...req.bind('reason')}
      />
      <FormErrors error={error} />
    </Drawer>
  );
}
