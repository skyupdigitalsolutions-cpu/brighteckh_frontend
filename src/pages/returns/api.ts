// BR-12 customer returns / RMA data layer (backend migration 029-031; no Figma frames — kit build).
//
// Reads
//   GET /return-cases?page&page_size&status&search      ReturnCasePage (SALES · PURCHASE · ENGINEER · FINANCE · MANAGEMENT)
//   GET /return-cases/:id                                 ReturnCaseDetail: lines, receipts (+ lines, photos, inspection,
//                                                         postings, dispositions + their handoffs), evidence, custody
//                                                         exceptions, advance replacements, communications, closure_blocker,
//                                                         sla (PENDING_CONFIG), config gates
//   GET /replacement-outwards/:id                         ReplacementOutwardDetail
//   GET /credit-notes/:id/sales-return                    SalesReturnCreditNote (lines, refunds, refundable balance)
//   Register picker: GET /sales-supply/orders (SALES) + GET /sales-orders/:id (lines with delivered_qty)
// Writes (every one returns the refreshed ReturnCaseDetail, except the replacement outward / refund adapters):
//   SALES     POST /return-cases · /:id/communications · /:id/evidence · /:id/cancel · /return-lines/:id/advance-replacements
//   configured POST /return-cases/:id/decision (customer_return_authority_role; never the registrant — maker-checker)
//   PURCHASE  POST /:id/receipts · /return-receipts/:id/verify · /return-receipt-lines/:id/dispositions · /return-lines/:id/
//             close-remainder · /return-repair-links/:id/link · /:id/close · /:id/custody-exceptions · /return-evidence/:id/remove
//             · /replacement-outwards (+ /:id/dispatch · /:id/delivery)
//   FINANCE   POST /return-credit-requests/:id/issue-credit-note · /credit-notes/:id/refunds (Idempotency-Key)
//   ENGINEER  POST /return-receipt-lines/:id/inspection (no Engineer screen in this build — shown as "awaiting inspection")
// Every rule (qty caps, photo gate, ledger posting, refund caps, closure) is enforced by the DB functions; the UI shows the
// server's refusal text verbatim (FormErrors).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../api/http';
import type { ListSort } from '../../ui/desktop/SortMenu';
import type { components } from '../../api/schema';

type Sc = components['schemas'];
export type ReturnCase = Sc['ReturnCaseDetail'];
export type ReturnCaseRow = Sc['ReturnCaseRow'];
export type ReturnCasePage = Sc['ReturnCasePage'];
export type ReturnLine = Sc['ReturnLineView'];
export type Receipt = Sc['ReceiptView'];
export type ReceiptLine = Sc['ReceiptLineView'];
export type Disposition = Sc['DispositionView'];
export type CreditRequest = Sc['CreditRequestView'];
export type ReplacementOutward = Sc['Br11ReplacementOutwardsRow'];
export type ReplacementOutwardDetail = Sc['ReplacementOutwardDetail'];
export type SalesReturnCreditNote = Sc['SalesReturnCreditNote'];
export type CaseStatus = ReturnCase['status'];
export type RegisterBody = Sc['RegisterReturnDto'];
export type ReceiptBody = Sc['RecordReceiptDto'];
export type DispositionBody = Sc['DispositionDto'];
export type CommunicationBody = Sc['ReturnCommunicationDto'];
export type EvidenceBody = Sc['EvidenceDto'];
export type AdvanceBody = Sc['AdvanceReplacementDto'];
export type CreateOutwardBody = Sc['CreateReplacementOutwardDto'];
export type DispatchBody = Sc['DispatchReplacementDto'];
export type DeliveryBody = Sc['ReplacementDeliveryDto'];
export type RefundBody = Sc['CustomerRefundDto'];
export type SupplyOrderPage = Sc['SupplyOrderPage'];
export type SalesOrder = Sc['SalesOrderDetail'];
export type JobsPage = Sc['JobListPage'];

export const CASE_STATUSES: CaseStatus[] = ['REGISTERED', 'ON_HOLD', 'AUTHORISED', 'REJECTED', 'CANCELLED', 'CLOSED'];

const get = <T>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T>(url: string, body?: unknown, headers?: Record<string, string>) =>
  http.post<T>(url, body ?? {}, headers ? { headers } : undefined).then((r) => r.data);
const clean = (p: Record<string, unknown>) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== '' && v !== null));

export type ListParams = { page?: number; page_size?: number; status?: string; search?: string; sort?: ListSort };

export const returnsApi = {
  list: (p: ListParams) => get<ReturnCasePage>('/return-cases', clean(p)),
  get: (id: string) => get<ReturnCase>(`/return-cases/${id}`),
  outward: (id: string) => get<ReplacementOutwardDetail>(`/replacement-outwards/${id}`),
  creditNote: (id: string) => get<SalesReturnCreditNote>(`/credit-notes/${id}/sales-return`),
  /** Register picker: verified / delivered sales orders (SALES may read the Sales & Supply desk list). */
  orders: (search: string) => get<SupplyOrderPage>('/sales-supply/orders', clean({ search, status: 'VERIFIED,PART_DELIVERED,DELIVERED,CLOSED', page_size: 25 })),
  order: (id: string) => get<SalesOrder>(`/sales-orders/${id}`),
  /** Repair-inward link picker (PURCHASE): the company's jobs register. */
  jobs: (search: string) => get<JobsPage>('/jobs', clean({ search, page_size: 25 })),

  register: (b: RegisterBody) => post<ReturnCase>('/return-cases', b),
  decide: (id: string, b: Sc['CaseDecisionDto']) => post<ReturnCase>(`/return-cases/${id}/decision`, b),
  cancel: (id: string, reason: string) => post<ReturnCase>(`/return-cases/${id}/cancel`, { reason }),
  evidence: (id: string, b: EvidenceBody) => post<ReturnCase>(`/return-cases/${id}/evidence`, b),
  removeEvidence: (evidenceId: string) => post<ReturnCase>(`/return-evidence/${evidenceId}/remove`),
  communication: (id: string, b: CommunicationBody) => post<ReturnCase>(`/return-cases/${id}/communications`, b),
  receipt: (id: string, b: ReceiptBody) => post<ReturnCase>(`/return-cases/${id}/receipts`, b),
  verifyReceipt: (receiptId: string) => post<ReturnCase>(`/return-receipts/${receiptId}/verify`),
  disposition: (receiptLineId: string, b: DispositionBody) => post<ReturnCase>(`/return-receipt-lines/${receiptLineId}/dispositions`, b),
  closeRemainder: (lineId: string, reason: string) => post<ReturnCase>(`/return-lines/${lineId}/close-remainder`, { reason }),
  advance: (lineId: string, b: AdvanceBody) => post<ReturnCase>(`/return-lines/${lineId}/advance-replacements`, b),
  decideAdvance: (id: string, b: Sc['ApproveRejectDto']) => post<ReturnCase>(`/return-advance-replacements/${id}/decision`, b),
  linkRepair: (linkId: string, service_job_id: string) => post<ReturnCase>(`/return-repair-links/${linkId}/link`, { service_job_id }),
  close: (id: string, reason: string) => post<ReturnCase>(`/return-cases/${id}/close`, { reason }),
  issueCreditNote: (requestId: string, reason?: string) => post<ReturnCase>(`/return-credit-requests/${requestId}/issue-credit-note`, reason ? { reason } : {}),
  createOutward: (b: CreateOutwardBody) => post<ReplacementOutwardDetail>('/replacement-outwards', b),
  dispatchOutward: (id: string, b: DispatchBody) => post<ReplacementOutwardDetail>(`/replacement-outwards/${id}/dispatch`, b),
  deliverOutward: (id: string, b: DeliveryBody) => post<ReplacementOutwardDetail>(`/replacement-outwards/${id}/delivery`, b),
  refund: (creditNoteId: string, b: RefundBody, key: string) =>
    post<SalesReturnCreditNote>(`/credit-notes/${creditNoteId}/refunds`, b, { 'Idempotency-Key': key }),
};

export const rk = {
  all: ['returns'] as const,
  list: (p: ListParams) => ['returns', 'list', clean(p)] as const,
  case: (id: string) => ['returns', 'case', id] as const,
  creditNote: (id: string) => ['returns', 'credit-note', id] as const,
  orders: (s: string) => ['returns', 'orders', s] as const,
  order: (id: string) => ['returns', 'order', id] as const,
  jobs: (s: string) => ['returns', 'jobs', s] as const,
};

export const useReturnCases = (p: ListParams) =>
  useQuery({ queryKey: rk.list(p), queryFn: () => returnsApi.list(p), placeholderData: keepPreviousData });
export const useReturnCase = (id: string) => useQuery({ queryKey: rk.case(id), queryFn: () => returnsApi.get(id) });
export const useCreditNote = (id: string | null | undefined) =>
  useQuery({ queryKey: rk.creditNote(id ?? ''), queryFn: () => returnsApi.creditNote(id as string), enabled: !!id });
export const useOrderSearch = (search: string, enabled: boolean) =>
  useQuery({ queryKey: rk.orders(search), queryFn: () => returnsApi.orders(search), enabled, placeholderData: keepPreviousData });
export const useSalesOrder = (id: string | null) =>
  useQuery({ queryKey: rk.order(id ?? ''), queryFn: () => returnsApi.order(id as string), enabled: !!id });
export const useJobSearch = (search: string, enabled: boolean) =>
  useQuery({ queryKey: rk.jobs(search), queryFn: () => returnsApi.jobs(search), enabled, placeholderData: keepPreviousData });

/** Any BR-12 write: refresh every returns read (case detail, lists, credit notes). */
export function useReturnMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: rk.all }) });
}

/** Sum of decimal strings (quantities are numeric(16,4) strings; 4 dp is safe in a JS number). */
export const num = (v: string | number | null | undefined) => Number(v ?? 0) || 0;
