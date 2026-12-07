// Shared body of the Availability screens (Figma D·I1 177:105342 Purchase, MI0 177:142296 Management, SI0 177:140061 Stores):
// item picker bar; left gradient card "Allocatable now" big number + UoM, breakdown line, Refresh at the bottom; right card
// "By location role": 7 role badges, proportional bar, qty + UoM. Each desk supplies its own picker source and data:
// Purchase / Management = GET /inventory/availability + /stock/items/{id}; Stores = GET /stores/inventory/items/{id}.
// "Main store N − reserved R": reserved = MAIN_STORE − allocatable, exact (fdn_allocatable = MAIN_STORE on hand − ACTIVE
// reservations). Figma's "− holds n" and "in transit on PO-…" have no source → GapNotes GAP-STK-1 / GAP-STK-2.
import { IconPackage, IconRefresh } from '@tabler/icons-react';
import {
  Badge, Button, EmptyState, ErrorState, GapNote, Ic, LookupPicker, StateCard, StatusPill, errorBody,
} from '../../../ui/desktop';
import type { LookupSource } from '../../../ui/desktop/LookupPicker';
import { toneOf } from '../../../lib/tones';
import { enumLabel } from '../../../lib/format';
import { LOCATION_ROLES, type LocationRole } from './api';
import { num, qtyText } from './stockUtils';

const BAR: Record<string, string> = {
  success: 'bg-success', progress: 'bg-st-progress-fg', blocked: 'bg-danger', neutral: 'bg-fg-muted',
};

export type AvailabilityItem = { item_code: string; standard_name: string; status: string; base_uom: string };

export function AvailabilityBody<T>({
  itemId, setItem, source, pending, error, fetching, allocatable, balances, item, onRefresh,
}: {
  itemId: string | null;
  setItem: (id: string | null) => void;
  source: LookupSource<T>;
  /** The availability read is loading (only meaningful while an item is picked). */
  pending: boolean;
  error: unknown;
  fetching: boolean;
  allocatable: string | number | null | undefined;
  balances: { role: string; qty_on_hand: string | number }[] | undefined;
  item: AvailabilityItem | null | undefined;
  onRefresh: () => void;
}) {
  const uom = item?.base_uom ?? '';
  const byRole = new Map<LocationRole, number>();
  for (const b of balances ?? []) byRole.set(b.role as LocationRole, (byRole.get(b.role as LocationRole) ?? 0) + num(b.qty_on_hand));
  const max = Math.max(1, ...byRole.values());
  const main = byRole.get('MAIN_STORE') ?? 0;
  const alloc = num(allocatable);
  const reserved = Math.max(0, main - alloc);
  const inTransit = byRole.get('IN_TRANSIT') ?? 0;

  return (
    <>
      <div className="glass w-full rounded-t-card px-[16px] py-[10px]">
        <LookupPicker
          label="Item"
          placeholder="Search approved items"
          value={itemId}
          onChange={(id) => setItem(id)}
          source={source}
          clearable
        />
      </div>

      {!itemId ? (
        <StateCard>
          <EmptyState icon={IconPackage} title="Pick an item to see its stock" body="Allocatable stock and every location balance for one approved item." />
        </StateCard>
      ) : error ? (
        <StateCard>
          <ErrorState title="Couldn't load availability" body={errorBody(error)} onRetry={onRefresh} retrying={fetching} />
        </StateCard>
      ) : (
        <div className="flex min-h-[520px] w-full flex-1 items-stretch gap-[16px]">
          <section className="flex w-[280px] shrink-0 flex-col gap-[12px] rounded-[24px] bg-gradient-to-br from-brand-subtle to-company-subtle p-[20px]">
            <p className="text-[14px] leading-[20px] text-fg-2">Allocatable now</p>
            <p className="font-mono text-[44px] font-semibold leading-[52px] text-fg" aria-live="polite">
              {pending ? '…' : `${qtyText(alloc)} ${uom}`}
            </p>
            {!pending && (
              <p className="text-[12px] leading-[16px] text-fg-2">
                Main store {qtyText(main)} − reserved {qtyText(reserved)}
              </p>
            )}
            {item && (
              <div className="flex flex-col gap-[6px]">
                <span className="font-mono text-[13px] font-medium leading-[18px] text-fg">{item.item_code}</span>
                <span className="text-[14px] leading-[20px] text-fg">{item.standard_name}</span>
                <StatusPill domain="itemStatus" value={item.status} />
              </div>
            )}
            <div className="mt-auto">
              <Button kind="secondary" icon={<Ic icon={IconRefresh} size={18} />} onClick={onRefresh} busy={fetching}>Refresh</Button>
            </div>
          </section>

          <section className="glass-strong flex min-w-px flex-1 flex-col gap-[14px] rounded-[24px] p-[20px]">
            <h2 className="text-[15px] font-semibold leading-[20px] text-fg">By location role</h2>
            {LOCATION_ROLES.map((role) => {
              const q = byRole.get(role) ?? 0;
              const tone = toneOf('locationRole', role);
              return (
                <div key={role} className="flex w-full items-center gap-[16px]">
                  <span className="w-[150px] shrink-0"><Badge tone={tone} label={enumLabel(role)} /></span>
                  <div className="h-[6px] min-w-px flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <div className={`h-full rounded-full ${BAR[tone]}`} style={{ width: `${pending ? 0 : Math.max(q > 0 ? 2 : 0.6, (q / max) * 100)}%` }} />
                  </div>
                  <span className="w-[90px] shrink-0 text-right font-mono text-[13px] font-semibold leading-[18px] text-fg">
                    {pending ? '…' : `${qtyText(q)} ${uom}`}
                  </span>
                </div>
              );
            })}
            <div className="mt-auto flex w-full flex-col gap-[8px]">
              <GapNote code="GAP-STK-1">Holds: the ledger has no hold concept, so allocatable is main store minus reservations only.</GapNote>
              {inTransit > 0 && (
                <GapNote code="GAP-STK-2">In-transit stock carries no purchase-order link, so the PO it is arriving on can&apos;t be shown.</GapNote>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
