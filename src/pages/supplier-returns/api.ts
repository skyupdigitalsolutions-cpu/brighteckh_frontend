// BR-13 supplier returns & AP recovery data layer (backend migration 032; no Figma frames — kit build).
//
// Reads
//   GET /supplier-returns?page&page_size&status&po_id&search   SupplierReturnPage (PURCHASE · STORES · ENGINEER · FINANCE · MGMT)
//   GET /supplier-returns/:id    SupplierReturnDetail: lines (BR-06 source + handover / ack / remedy / replacement GRNs),
//                                outwards (+ packing photos, ledger posting, custody release, acks), disputes, AP requests,
//                                formal claim, closure_blocker, formal_claim_blocker, sla (PENDING_CONFIG), config gates
//   GET /supplier-returns/metrics (BR-10: PENDING_SOURCE)
//   GET /supplier-invoices?po_id   ·   GET /supplier-ap-requests?status&case_id   (FINANCE · PURCHASE · MANAGEMENT)
//   Register picker (PURCHASE): GET /purchase-orders?search → GET /purchase-orders/:id (grns[]) → GET /grns/:id (lines + qty)
// Writes
//   PURCHASE   register · cancel · evidence (DEFECT_PHOTO / PACKING_PHOTO) · formal claim · outward create / pack / handover /
//              cancel · supplier acknowledgement · dispute raise / resolve · remedy · AP request (Idempotency-Key) ·
//              communication · close
//   configured decision (supplier_return_authority_role; never the registrant) · settlement approval (write-off role) ·
//              supplier invoice register + AP posting (supplier_refund_authority_role, posting Idempotency-Key)
//   STORES / ENGINEER  replacement GRN · engineer opinion — no screens in this build (shown as status only)
// Supplier money: PO unit price is shown to PURCHASE only; Finance sees the AP amounts it must post.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../api/http';
import type { ListSort } from '../../ui/desktop/SortMenu';
import type { components } from '../../api/schema';

type Sc = components['schemas'];
export type SupplierCase = Sc['SupplierReturnDetail'];
export type SupplierCaseRow = Sc['SupplierReturnRow'];
export type SupplierCasePage = Sc['SupplierReturnPage'];
export type SLine = Sc['SupplierReturnLineView'];
export type SOutward = Sc['SupplierOutwardView'];
export type SOutwardLine = Sc['SupplierOutwardLineView'];
export type SRemedy = Sc['SupplierRemedyView'];
export type SupplierInvoice = Sc['SupplierInvoiceView'];
export type ApInboxRow = Sc['SupplierApInboxRow'];
export type SCaseStatus = SupplierCase['status'];
export type PoPage = Sc['PurchasePoPage'];
export type PoDetail = Sc['PurchaseOrderReadDetail'];
export type GrnDetail = Sc['GrnDetail'];
export type CompanyConfig = Sc['CompanyConfigResponse'];

export const S_CASE_STATUSES: SCaseStatus[] = ['REGISTERED', 'ON_HOLD', 'AUTHORISED', 'REJECTED', 'CANCELLED', 'CLOSED'];

const get = <T>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T>(url: string, body?: unknown, headers?: Record<string, string>) =>
  http.post<T>(url, body ?? {}, headers ? { headers } : undefined).then((r) => r.data);
const clean = (p: Record<string, unknown>) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== '' && v !== null));

export type SListParams = { page?: number; page_size?: number; status?: string; search?: string; po_id?: string; sort?: ListSort };

export const srApi = {
  list: (p: SListParams) => get<SupplierCasePage>('/supplier-returns', clean(p)),
  get: (id: string) => get<SupplierCase>(`/supplier-returns/${id}`),
  invoices: (poId?: string, sort?: ListSort) => get<SupplierInvoice[]>('/supplier-invoices', clean({ po_id: poId, sort })),
  apRequests: (p: { status?: string; case_id?: string; sort?: ListSort }) => get<ApInboxRow[]>('/supplier-ap-requests', clean(p)),
  pos: (search: string) => get<PoPage>('/purchase-orders', clean({ search, page_size: 25 })),
  po: (id: string) => get<PoDetail>(`/purchase-orders/${id}`),
  grn: (id: string) => get<GrnDetail>(`/grns/${id}`),
  /** GET /company-config (any role): the configured AP officer role for the gate on the Finance AP inbox. */
  config: () => get<CompanyConfig>('/company-config'),

  register: (b: Sc['RegisterSupplierReturnDto']) => post<SupplierCase>('/supplier-returns', b),
  decide: (id: string, b: Sc['SupplierReturnDecisionDto']) => post<SupplierCase>(`/supplier-returns/${id}/decision`, b),
  cancel: (id: string, reason: string) => post<SupplierCase>(`/supplier-returns/${id}/cancel`, { reason }),
  evidence: (id: string, b: Sc['SupplierReturnEvidenceDto']) => post<SupplierCase>(`/supplier-returns/${id}/evidence`, b),
  formalClaim: (id: string, b: Sc['FormalClaimDto']) => post<SupplierCase>(`/supplier-returns/${id}/formal-claim`, b),
  createOutward: (id: string, b: Sc['CreateSupplierOutwardDto']) => post<SupplierCase>(`/supplier-returns/${id}/outwards`, b),
  pack: (lineId: string, b: Sc['PackOutwardLineDto']) => post<SupplierCase>(`/supplier-outward-lines/${lineId}/pack`, b),
  handover: (outwardId: string, b: Sc['HandoverOutwardDto']) => post<SupplierCase>(`/supplier-outwards/${outwardId}/handover`, b),
  cancelOutward: (outwardId: string, reason: string) => post<SupplierCase>(`/supplier-outwards/${outwardId}/cancel`, { reason }),
  ack: (lineId: string, b: Sc['SupplierAckDto']) => post<SupplierCase>(`/supplier-outward-lines/${lineId}/acknowledgements`, b),
  dispute: (id: string, description: string) => post<SupplierCase>(`/supplier-returns/${id}/disputes`, { description }),
  resolve: (disputeId: string, resolution: string) => post<SupplierCase>(`/supplier-return-disputes/${disputeId}/resolve`, { resolution }),
  remedy: (caseLineId: string, b: Sc['RemedyDto']) => post<SupplierCase>(`/supplier-return-lines/${caseLineId}/remedies`, b),
  approveSettlement: (remedyId: string) => post<SupplierCase>(`/supplier-return-remedies/${remedyId}/approve-settlement`),
  apRequest: (remedyId: string, b: Sc['ApRequestDto'], key: string) =>
    post<SupplierCase>(`/supplier-return-remedies/${remedyId}/ap-requests`, b, { 'Idempotency-Key': key }),
  communication: (id: string, b: Sc['SupplierCommunicationDto']) => post<SupplierCase>(`/supplier-returns/${id}/communications`, b),
  close: (id: string, b: Sc['CloseSupplierReturnDto']) => post<SupplierCase>(`/supplier-returns/${id}/close`, b),
  registerInvoice: (b: Sc['SupplierInvoiceDto']) => post<SupplierInvoice>('/supplier-invoices', b),
  postAp: (requestId: string, b: Sc['ApPostingDto'], key: string) =>
    post<ApInboxRow>(`/supplier-ap-requests/${requestId}/post`, b, { 'Idempotency-Key': key }),
};

export const sk = {
  all: ['supplier-returns'] as const,
  list: (p: SListParams) => ['supplier-returns', 'list', clean(p)] as const,
  case: (id: string) => ['supplier-returns', 'case', id] as const,
  invoices: (poId?: string, sort?: ListSort) => ['supplier-returns', 'invoices', poId ?? 'all', sort ?? 'default'] as const,
  ap: (p: object) => ['supplier-returns', 'ap', p] as const,
  pos: (s: string) => ['supplier-returns', 'pos', s] as const,
  po: (id: string) => ['supplier-returns', 'po', id] as const,
  grn: (id: string) => ['supplier-returns', 'grn', id] as const,
  config: ['supplier-returns', 'company-config'] as const,
};

export const useSupplierCases = (p: SListParams) =>
  useQuery({ queryKey: sk.list(p), queryFn: () => srApi.list(p), placeholderData: keepPreviousData });
export const useSupplierCase = (id: string) => useQuery({ queryKey: sk.case(id), queryFn: () => srApi.get(id) });
export const useSupplierInvoices = (poId?: string, enabled = true, sort?: ListSort) =>
  useQuery({ queryKey: sk.invoices(poId, sort), queryFn: () => srApi.invoices(poId, sort), enabled });
export const useApRequests = (p: { status?: string; case_id?: string; sort?: ListSort }) =>
  useQuery({ queryKey: sk.ap(p), queryFn: () => srApi.apRequests(p) });
export const usePoSearch = (search: string, enabled: boolean) =>
  useQuery({ queryKey: sk.pos(search), queryFn: () => srApi.pos(search), enabled, placeholderData: keepPreviousData });
export const usePo = (id: string | null) => useQuery({ queryKey: sk.po(id ?? ''), queryFn: () => srApi.po(id as string), enabled: !!id });
export const useCompanyConfig = () => useQuery({ queryKey: sk.config, queryFn: () => srApi.config() });
export const useGrn = (id: string | null) => useQuery({ queryKey: sk.grn(id ?? ''), queryFn: () => srApi.grn(id as string), enabled: !!id });

/** Any BR-13 / supplier-AP write: refresh every supplier-return read. */
export function useSrMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: sk.all }) });
}

export const num = (v: string | number | null | undefined) => Number(v ?? 0) || 0;

/** Quantity of a return line not yet on a live outward (DRAFT or handed over). */
export function unshipped(c: SupplierCase, l: SLine) {
  const onOutwards = c.outwards.filter((o) => o.status !== 'CANCELLED').flatMap((o) => o.lines)
    .filter((ol) => ol.br06_return_line_id === l.return_line_id).reduce((a, ol) => a + num(ol.qty), 0);
  return num(l.qty) - onOutwards;
}
