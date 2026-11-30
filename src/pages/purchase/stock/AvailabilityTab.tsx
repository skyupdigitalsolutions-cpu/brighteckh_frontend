// I1 · Stock · Availability (/p/stock, ?item=<id>; Management MI0 177:142296 at /mg/inventory, view only) —
// Figma D·I1 177:105342; 03h 177:129117: picker open 177:129118,
// "IGBT · insufficient stock" 177:129199, "Bearing 6205" 177:129265, "Refreshed" 177:129328 (Refresh 177:105359).
// The body (picker, Allocatable card, By location role) is shared with Stores SI0: ./AvailabilityBody.
//
// DATA: GET /inventory/availability?company_id=<own>&item_id= (allocatable = fdn_allocatable; balances per location) +
// GET /stock/items/{id} for the code / name / UoM. Loading / empty / error states are the kit's (not drawn).
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthProvider';
import { PageContent } from '../../../ui/desktop';
import { useAvailability, useStockItem } from './api';
import { AvailabilityBody } from './AvailabilityBody';
import { StockHeader, StockTabs } from './shared';
import { approvedItemSource } from './stockUtils';

export function AvailabilityTab() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const itemId = params.get('item');
  const setItem = (id: string | null) => setParams(id ? { item: id } : {}, { replace: true });

  const availQ = useAvailability(me?.company_id, itemId);
  const itemQ = useStockItem(itemId);
  const refresh = () => { void availQ.refetch(); void itemQ.refetch(); };

  return (
    <>
      <StockHeader group="inventory" meta="Live stock by location. Allocatable = what a job can still reserve." />
      <PageContent className="flex-1">
        <StockTabs group="inventory" />
        <AvailabilityBody
          itemId={itemId}
          setItem={setItem}
          source={approvedItemSource}
          pending={availQ.isPending}
          error={availQ.isError ? availQ.error : null}
          fetching={availQ.isFetching}
          allocatable={availQ.data?.allocatable}
          balances={availQ.data?.balances}
          item={itemQ.data}
          onRefresh={refresh}
        />
      </PageContent>
    </>
  );
}
