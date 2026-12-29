// 053 buy-to-order sourcing (client-demo feedback 23 Dec 2026), PURCHASE only: supplier cost never reaches a Sales view.
//   GET  /sales-sourcing/enquiries (stage csv, search, paging, counts_by_stage) · GET /sales-sourcing/enquiries/:id
//   POST /enquiry-lines/:id/formalise {item_id}                (link a Sales-typed new part to an Item Master item, once)
//   POST /sales-enquiries/:id/supplier-rfq {supplier_ids[]}     (one supplier enquiry per customer enquiry, re-callable)
//   POST /sales-quote-revisions/:id/costed-lines {lines[]}      (quote line = supplier unit cost + margin % / ₹)
//   GET  /sales-orders/:id/sourcing-plan                        (customer_accepted + costed supplier per SO line)
// Supplier quotes are recorded with the repair RFQ drawers (POST /rfqs/:id/offers, /offer-lines/:id/mark-validity).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../../api/http';
import type { ListSort } from '../../../ui/desktop/SortMenu';
import type { components } from '../../../api/schema';

type Schemas = components['schemas'];
export type SourcingRow = Schemas['SourcingEnquiryRow'];
export type SourcingPage = Schemas['SourcingEnquiryPage'];
export type SourcingStage = SourcingRow['stage'];
export type SourcingDetail = Schemas['SourcingDetail'];
export type SourcingSendResult = Schemas['SourcingSendResult'];
export type SourcingLine = Schemas['SourcingLine'];
export type SupplierOffer = Schemas['SupplierOfferLine'];
export type SourcingInvite = Schemas['SourcingInvite'];
export type CostedLineBody = Schemas['CostedLineDto'];
export type CostedLinesResult = Schemas['CostedLinesResult'];
export type SourcingPlan = Schemas['SourcingPlan'];
export type SourcingPlanLine = Schemas['SourcingPlanLine'];

export const SOURCING_STAGES = ['NEW_PARTS', 'TO_SEND', 'AWAITING_QUOTES', 'READY_TO_PRICE', 'PRICING', 'QUOTED', 'CANCELLED'] as const satisfies readonly SourcingStage[];
/** Plain-language stage names for chips and pills. */
export const STAGE_LABEL: Record<SourcingStage, string> = {
  NEW_PARTS: 'New parts to link', TO_SEND: 'Send to supplier', AWAITING_QUOTES: 'Awaiting supplier quotes', READY_TO_PRICE: 'Ready to price',
  PRICING: 'Pricing', QUOTED: 'Quoted', CANCELLED: 'Cancelled',
};

export type SourcingListParams = { stage?: string[]; search?: string; page?: number; page_size?: number; sort?: ListSort };

const clean = (p: object) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))
  .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]));
const get = <T>(url: string, params?: object) => http.get<T>(url, { params: params ? clean(params) : undefined }).then((r) => r.data);
const post = <T>(url: string, body?: unknown) => http.post<T>(url, body ?? {}).then((r) => r.data);

export const sourcingApi = {
  list: (p: SourcingListParams) => get<SourcingPage>('/sales-sourcing/enquiries', p),
  detail: (id: string) => get<SourcingDetail>(`/sales-sourcing/enquiries/${id}`),
  formalise: (lineId: string, itemId: string) => post<SourcingDetail>(`/enquiry-lines/${lineId}/formalise`, { item_id: itemId }),
  sendRfq: (enquiryId: string, supplierIds: string[], notes?: string, channel: 'EMAIL' | 'WHATSAPP' = 'EMAIL') =>
    post<SourcingSendResult>(`/sales-enquiries/${enquiryId}/supplier-rfq`, { supplier_ids: supplierIds, channel, ...(notes ? { notes } : {}) }),
  costedLines: (revisionId: string, lines: CostedLineBody[]) => post<CostedLinesResult>(`/sales-quote-revisions/${revisionId}/costed-lines`, { lines }),
  plan: (orderId: string) => get<SourcingPlan>(`/sales-orders/${orderId}/sourcing-plan`),
};

export const srk = {
  all: ['sales-sourcing'] as const,
  list: (p: SourcingListParams) => ['sales-sourcing', 'list', clean(p)] as const,
  detail: (id: string) => ['sales-sourcing', 'detail', id] as const,
  plan: (orderId: string) => ['sales-sourcing', 'plan', orderId] as const,
};

export const useSourcingList = (p: SourcingListParams) =>
  useQuery({ queryKey: srk.list(p), queryFn: () => sourcingApi.list(p), placeholderData: keepPreviousData });
export const useSourcingDetail = (id: string) => useQuery({ queryKey: srk.detail(id), queryFn: () => sourcingApi.detail(id), enabled: !!id });
/** PURCHASE only. */
export const useSourcingPlan = (orderId: string, enabled = true) =>
  useQuery({ queryKey: srk.plan(orderId), queryFn: () => sourcingApi.plan(orderId), enabled: !!orderId && enabled });

/** A sourcing write can move the enquiry, its quote and the Sales & Supply lists + badges: refresh all of them. */
export function useSourcingMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: srk.all });
      void qc.invalidateQueries({ queryKey: ['supply'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

/** Customer unit price for a supplier unit cost + margin (mirrors br11_costed_price: cost + margin rounded to the paisa; the server re-checks it). */
export function costedPrice(costPaise: number, kind: 'PERCENT' | 'AMOUNT', percent: number | null, amountPaise: number | null): number | null {
  if (!Number.isFinite(costPaise)) return null;
  if (kind === 'PERCENT') return percent == null || !Number.isFinite(percent) ? null : costPaise + Math.round(costPaise * percent / 100);
  return amountPaise == null || !Number.isFinite(amountPaise) ? null : costPaise + amountPaise;
}
