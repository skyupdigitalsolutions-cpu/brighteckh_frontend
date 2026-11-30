// SI0 · Inventory (/st/inventory, ?item=<id>) — Figma 177:140061 (ST-D panel 177:139285), read-only.
// Header "Inventory" + "Live stock by location. Allocatable = what a job can still reserve."; item picker bar; left gradient
// card "Allocatable now" + breakdown + Refresh; right card "By location role" (7 role badges, bars, qty + UoM). No tab bar.
// Same body as Purchase D·I1 / Management MI0 (../../purchase/stock/AvailabilityBody), fed by the Stores-scoped reads:
//   GET /stores/inventory/items           picker (APPROVED / ACTIVE; `ids` resolves the picked one)
//   GET /stores/inventory/items/{id}      item + allocatable + every location balance of the company
// /stock/* stays Purchase + Management. Figma's "− holds 2" has no source (GapNote GAP-STK-1, in the body).
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { enumLabel } from '../../../lib/format';
import { PageContent, PageHeader } from '../../../ui/desktop';
import type { LookupSource } from '../../../ui/desktop/LookupPicker';
import { AvailabilityBody } from '../../purchase/stock/AvailabilityBody';
import { stk, storesApi, useStoresInventoryItem, type StoresInventoryItem } from '../api';

const storesItemSource: LookupSource<StoresInventoryItem> = {
  useSearch: (search, enabled) => useQuery({
    queryKey: stk.invItems({ search, page_size: 25 }),
    queryFn: () => storesApi.inventoryItems({ search: search || undefined, page_size: 25 }),
    enabled,
    staleTime: 30_000,
  }),
  useResolve: (ids) => useQuery({
    queryKey: stk.invItems({ ids }),
    enabled: ids.length > 0,
    staleTime: 30_000,
    queryFn: async () => Object.fromEntries((await storesApi.inventoryItems({ ids, page_size: 100 })).rows.map((r) => [r.id, r])),
  }),
  getId: (r) => r.id,
  getLabel: (r) => `${r.item_code} · ${r.standard_name}`,
  getSub: (r) => `${r.base_uom} · ${enumLabel(r.status)}`,
  noun: 'approved items',
};

export function StoresInventoryPage() {
  const [params, setParams] = useSearchParams();
  const itemId = params.get('item');
  const setItem = (id: string | null) => setParams(id ? { item: id } : {}, { replace: true });
  const q = useStoresInventoryItem(itemId);

  return (
    <>
      <PageHeader title="Inventory" meta="Live stock by location. Allocatable = what a job can still reserve." />
      <PageContent className="flex-1">
        <AvailabilityBody
          itemId={itemId}
          setItem={setItem}
          source={storesItemSource}
          pending={q.isPending}
          error={q.isError ? q.error : null}
          fetching={q.isFetching}
          allocatable={q.data?.allocatable}
          balances={q.data?.balances}
          item={q.data}
          onRefresh={() => { void q.refetch(); }}
        />
      </PageContent>
    </>
  );
}
