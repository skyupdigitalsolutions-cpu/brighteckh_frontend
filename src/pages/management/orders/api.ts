// Management "Purchase orders" pill data layer (M-D MP0 / MP1, view only). Backend CLAUDE.md §4i "Management PO view".
//
// GET /management/purchase-orders (MANAGEMENT only) → MgPoPage: the Purchase PO register's rows WITHOUT value_pre_tax and
//   currency_code; same paging / `status` / `purpose` / `search` filters and counts_by_status (company + search scope).
// GET /management/purchase-orders/{id} → MgPoDetail: header + names, acknowledgement, shipments, GRN summaries, and lines with
//   item code / name, offered make / part / condition, quantity, uom, received / outstanding — no unit_price, no offer ids.
// Product owner 28 Nov 2026: Management monitors POs but does not see supplier cost. There are no writes.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { http } from '../../../api/http';
import type { S } from '../../../api/types';
import type { ListSort } from '../../../ui/desktop/SortMenu';

const get = <T,>(url: string, params?: Record<string, unknown>) => http.get<T>(url, { params }).then((r) => r.data);

export type MgPoRow = S<'MgPoRow'>;
export type MgPoPage = S<'MgPoPage'>;
export type MgPoDetail = S<'MgPoDetail'>;
export type MgPoStatus = MgPoRow['po_status'];

export type MgPoParams = { page?: number; page_size?: number; status?: MgPoStatus | MgPoStatus[]; search?: string; sort?: ListSort };

/** Drops empty params; arrays → comma-separated. */
const clean = (p: MgPoParams) => Object.fromEntries(
  Object.entries(p)
    .filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]),
) as Record<string, string | number>;

export const mgPoKeys = {
  list: (p: MgPoParams) => ['management', 'po-register', clean(p)] as const,
  detail: (id: string) => ['management', 'po', id] as const,
};

export const useMgPoList = (p: MgPoParams) =>
  useQuery({ queryKey: mgPoKeys.list(p), queryFn: () => get<MgPoPage>('/management/purchase-orders', clean(p)), placeholderData: keepPreviousData });

export const useMgPoDetail = (id: string | undefined) =>
  useQuery({ queryKey: mgPoKeys.detail(id ?? ''), queryFn: () => get<MgPoDetail>(`/management/purchase-orders/${id}`), enabled: !!id });
