// BR-09 after-sales / warranty support cases (kit build, no Figma frames).
//
// Reads
//   GET /support-desk/cases                 SALES · PURCHASE · FINANCE · MGMT  register (desk, 9 Dec 2026)
//   GET /support-cases/:id                  SALES · PURCHASE · ENGINEER · FINANCE · MGMT
//   GET /support-desk/customer-jobs         SALES · PURCHASE · FINANCE        a customer's dispatched jobs + advisory warranty
//   GET /support-desk/repeat-candidates     PURCHASE                          jobs that could be the returned unit
//   GET /support-desk/credit-note-requests  FINANCE · MGMT                    warranty credit-note requests
//   GET /engineer/support-assessments       ENGINEER                          repeat jobs where the caller is the engineer
//   GET /support-config                     any role                          configured approver per decision kind
// Writes: SALES register / communications / feedback / evidence; PURCHASE match / start review / repeat jobs (+ BR-02
// POST /jobs/:id/repeat-link) / hold / resume / cancel / close / evidence; ENGINEER technical assessment; the CONFIGURED role:
// decision / goodwill approval / refund-replacement review; FINANCE credit-note request fulfil / decline.
// Desk types are written here (not yet in the generated schema) and must match src/modules/br09/dto/br09-desk.dto.ts.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../api/http';
import type { S } from '../../api/types';
import { clean, type Page } from '../billing/api';

const get = <T,>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T,>(url: string, body?: unknown) => http.post<T>(url, body ?? {}).then((r) => r.data);

export type CaseStatus = S<'CaseDetail'>['case_status'];
export const CASE_STATUSES: CaseStatus[] = ['REGISTERED', 'UNDER_REVIEW', 'DECIDED', 'ON_HOLD', 'CLOSED', 'CANCELLED'];
export type WarrantyStatus = S<'CaseDetail'>['warranty_status'];
export type Resolution = S<'Br09ClaimDecisionsRow'>['resolution'];
export type DecisionKind = S<'SupportAuthorityStatus'>['decision_kind'];

export type CaseRow = {
  id: string; case_number: string; case_status: CaseStatus; complaint_type: string; channel: string; priority: 'NORMAL' | 'URGENT' | 'CRITICAL';
  customer_id: string; customer_name: string; customer_code: string; contact_name: string; fault_description: string;
  customer_reference: string | null; original_job_id: string | null; original_job_number: string | null; warranty_status: WarrantyStatus;
  warranty_end_date: string | null; registered_at: string; registered_by_name: string | null; assigned_to_name: string | null;
  repeat_jobs: number; current_resolution: Resolution | null; open_credit_note_requests: number; closure_blocker: string | null;
};
export type CaseListPage = Page<CaseRow> & { counts_by_status: Record<CaseStatus, number> };
export type CustomerJob = {
  job_id: string; job_number: string; job_status: string; assembly_name: string; serial_number: string | null; challan_number: string;
  dispatch_date: string | null; delivered_on: string | null; warranty_months: number; warranty_end_date: string | null;
  warranty_status: WarrantyStatus; repeat_ref: string | null;
};
export type RepeatCandidate = {
  job_id: string; job_number: string; job_status: string; jin_number: string; assembly_name: string; serial_number: string | null;
  created_at: string; repeat_ref: string | null; repeat_of_job_number: string | null; action: 'ATTACH' | 'LINK_AND_ATTACH' | 'OTHER_ORIGINAL';
};
export type CnRequestStatus = 'REQUESTED' | 'FULFILLED' | 'DECLINED';
export type CnRequestRow = {
  id: string; request_status: CnRequestStatus; requested_at: string; requested_by_name: string | null; resolved_at: string | null;
  resolved_by_name: string | null; decline_reason: string | null; case_id: string; case_number: string; customer_name: string;
  resolution: Resolution | null; invoice_id: string; invoice_number: string; invoice_status: string; invoice_total_paise: string;
  failed_job_number: string; credit_note_id: string | null; credit_note_number: string | null;
};
export type CnRequestPage = Page<CnRequestRow> & { counts_by_status: Record<CnRequestStatus, number> };
export type AssessmentRow = {
  case_id: string; case_number: string; case_status: CaseStatus; complaint_type: string; fault_description: string; customer_name: string;
  repeat_job_id: string; job_number: string; repeat_ref: string | null; original_job_number: string | null; assembly_name: string;
  serial_number: string | null; assessments: number; latest_outcome: string | null; linked_at: string;
};

export type OriginalJob = { id: string; job_number: string; status: string; assembly_name?: string; serial_number?: string | null; challan_number?: string | null; dispatch_date?: string | null };
export type OriginalInvoice = { id: string; invoice_number: string; invoice_status: string; total_paise: string };
export type CaseDetail = Omit<S<'CaseDetail'>, 'original_job' | 'original_invoice' | 'feedback'> & {
  original_job: OriginalJob | null; original_invoice: OriginalInvoice | null; feedback: S<'Br09CaseFeedbackRow'> | null;
  customer_name?: string | null; customer_code?: string | null; employee_names?: Record<string, string>;
};
export type SupportConfig = S<'Br09Config'>;
export type RegisterBody = {
  customer_id: string; complaint_type: string; channel: string; contact_name: string; contact_detail: string; fault_description: string;
  priority?: string; original_job_id?: string; customer_reference?: string;
};

export const COMPLAINT_TYPES = ['WARRANTY_ENQUIRY', 'REPEAT_FAILURE', 'SERVICE_COMPLAINT', 'DELIVERY_ISSUE'] as const;
export const CHANNELS = ['EMAIL', 'WHATSAPP', 'PHONE', 'CUSTOMER_PORTAL', 'WALK_IN', 'OTHER'] as const;
export const RESOLUTIONS: Resolution[] = ['WARRANTY_REPAIR', 'PAID_REPAIR', 'GOODWILL', 'REPLACEMENT', 'REFUND_REVIEW', 'REJECTED', 'INFORMATION_ONLY'];
export const OUTCOMES = ['REPEAT_FAULT', 'DIFFERENT_FAULT', 'USER_DAMAGE', 'NFF', 'NOT_REPAIRABLE', 'EXTERNAL_EVALUATION'] as const;
export const COMM_TYPES = ['ACKNOWLEDGEMENT', 'STATUS_UPDATE', 'DECISION', 'RESOLUTION'] as const;
export const EVIDENCE_TYPES = ['CUSTOMER_PHOTO', 'CUSTOMER_VIDEO', 'CUSTOMER_EMAIL', 'ORIGINAL_INVOICE', 'DELIVERY_POD', 'TEST_RECORD'] as const;

export const supportApi = {
  cases: (p: object) => get<CaseListPage>('/support-desk/cases', clean(p as Record<string, unknown>)),
  get: (id: string) => get<CaseDetail>(`/support-cases/${id}`),
  customerJobs: (p: object) => get<Page<CustomerJob>>('/support-desk/customer-jobs', clean(p as Record<string, unknown>)),
  candidates: (p: object) => get<Page<RepeatCandidate>>('/support-desk/repeat-candidates', clean(p as Record<string, unknown>)),
  cnRequests: (p: object) => get<CnRequestPage>('/support-desk/credit-note-requests', clean(p as Record<string, unknown>)),
  assessments: (p: object) => get<Page<AssessmentRow>>('/engineer/support-assessments', clean(p as Record<string, unknown>)),
  config: () => get<SupportConfig>('/support-config'),

  register: (b: RegisterBody) => post<CaseDetail>('/support-cases', b),
  match: (id: string, original_job_id: string) => post<CaseDetail>(`/support-cases/${id}/match-original-job`, { original_job_id }),
  startReview: (id: string) => post<CaseDetail>(`/support-cases/${id}/start-review`),
  communicate: (id: string, b: { comm_type: string; channel: string; summary: string }) => post<CaseDetail>(`/support-cases/${id}/communications`, b),
  attachRepeat: (id: string, repeat_job_id: string) => post<CaseDetail>(`/support-cases/${id}/repeat-jobs`, { repeat_job_id }),
  repeatLink: (jobId: string, b: { repeat_of_job_id: string; return_reason: string }) => post<unknown>(`/jobs/${jobId}/repeat-link`, b),
  assess: (id: string, b: { repeat_job_id: string; outcome: string; findings: string; root_cause_category?: string; root_cause?: string }) =>
    post<CaseDetail>(`/support-cases/${id}/technical-assessments`, b),
  decide: (id: string, b: { resolution: Resolution; decision_reason: string }) => post<CaseDetail>(`/support-cases/${id}/decision`, b),
  goodwill: (id: string, b: { outcome: 'APPROVED' | 'REJECTED'; note: string }) => post<CaseDetail>(`/support-cases/${id}/goodwill-approval`, b),
  rrReview: (id: string, b: { outcome: 'APPROVED' | 'REJECTED'; note: string }) => post<CaseDetail>(`/support-cases/${id}/refund-replacement-review`, b),
  evidence: (id: string, b: { evidence_type: string; file_uri: string; file_name: string; submitted_by_kind: 'CUSTOMER' | 'STAFF'; description?: string; claim_decision_id?: string }) =>
    post<CaseDetail>(`/support-cases/${id}/evidence`, b),
  hold: (id: string, reason: string) => post<CaseDetail>(`/support-cases/${id}/hold`, { reason }),
  resume: (id: string) => post<CaseDetail>(`/support-cases/${id}/resume`),
  cancel: (id: string, reason: string) => post<CaseDetail>(`/support-cases/${id}/cancel`, { reason }),
  close: (id: string, closure_reason: string) => post<CaseDetail>(`/support-cases/${id}/close`, { closure_reason }),
  feedback: (id: string, b: { rating?: number; comment?: string }) => post<CaseDetail>(`/support-cases/${id}/feedback`, b),
  fulfil: (reqId: string) => post<unknown>(`/credit-note-requests/${reqId}/fulfil`),
  decline: (reqId: string, reason: string) => post<unknown>(`/credit-note-requests/${reqId}/decline`, { reason }),
};

const K = ['support'] as const;
export const supk = {
  cases: (p: object) => [...K, 'cases', p] as const,
  case: (id: string) => [...K, 'case', id] as const,
  customerJobs: (p: object) => [...K, 'customer-jobs', p] as const,
  candidates: (p: object) => [...K, 'candidates', p] as const,
  cnRequests: (p: object) => [...K, 'cn', p] as const,
  assessments: (p: object) => [...K, 'assess', p] as const,
  config: [...K, 'config'] as const,
};

export const useSupportCases = (p: object) => useQuery({ queryKey: supk.cases(p), queryFn: () => supportApi.cases(p), placeholderData: keepPreviousData });
export const useSupportCase = (id: string) => useQuery({ queryKey: supk.case(id), queryFn: () => supportApi.get(id), enabled: !!id });
export const useCustomerJobs = (p: object, enabled = true) =>
  useQuery({ queryKey: supk.customerJobs(p), queryFn: () => supportApi.customerJobs(p), placeholderData: keepPreviousData, enabled });
export const useRepeatCandidates = (p: object, enabled = true) =>
  useQuery({ queryKey: supk.candidates(p), queryFn: () => supportApi.candidates(p), placeholderData: keepPreviousData, enabled });
export const useCnRequests = (p: object) => useQuery({ queryKey: supk.cnRequests(p), queryFn: () => supportApi.cnRequests(p), placeholderData: keepPreviousData });
export const useEngineerAssessments = (p: object) =>
  useQuery({ queryKey: supk.assessments(p), queryFn: () => supportApi.assessments(p), placeholderData: keepPreviousData });
export const useSupportConfig = () => useQuery({ queryKey: supk.config, queryFn: supportApi.config, staleTime: 60_000 });

/** A write that refreshes every support read (+ billing / purchase reads that a credit note or repeat link changes). */
export function useSupportMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: K });
      void qc.invalidateQueries({ queryKey: ['billing'] });
      void qc.invalidateQueries({ queryKey: ['purchase'] });
    },
  });
}

/** Configured approver role for a decision kind (null = not set up: the server refuses). REPLACEMENT decisions are reviewed by
 * REPLACEMENT_APPROVAL when that is set, else by REFUND_REPLACEMENT_REVIEW. */
export function approverFor(cfg: SupportConfig | undefined, kind: DecisionKind): string | null {
  return cfg?.authorities.find((a) => a.decision_kind === kind)?.approver_role_code ?? null;
}

export const caseBase = (role: string) => (role === 'SALES' ? '/s/warranty' : role === 'FINANCE' ? '/f/warranty' : '/p/warranty');
