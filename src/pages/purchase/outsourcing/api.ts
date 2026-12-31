// External vendor (outsourcing) — backend migration 052, src/modules/outsourcing. PURCHASE does every step; MANAGEMENT reads
// without money (money fields come back null, `money_visible` false).
//   POST /jobs/:id/outsourcing (plan) · GET /jobs/:id/outsourcing · GET /jobs/:id/cost (PURCHASE)
//   GET /outsourcings (register) · GET /outsourcings/:id (incl. the vendor challan snapshots)
//   POST /outsourcings/:id/ship | in-progress | receive | vendor-invoice | cancel
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { http } from '../../../api/http';
import type { LookupSource } from '../../../ui/desktop';
import type { ListSort } from '../../../ui/desktop/SortMenu';
import type { Page, Supplier } from '../../masters/api';

const get = <T,>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T,>(url: string, body?: unknown) => http.post<T>(url, body ?? {}).then((r) => r.data);

export type OutsourceStatus = 'PLANNED' | 'SENT' | 'IN_PROGRESS' | 'RECEIVED_BACK' | 'CANCELLED';
export const OUTSOURCE_STATUSES: OutsourceStatus[] = ['PLANNED', 'SENT', 'IN_PROGRESS', 'RECEIVED_BACK', 'CANCELLED'];
export const OUTSOURCE_LABEL: Record<OutsourceStatus, string> = {
  PLANNED: 'To ship', SENT: 'Sent', IN_PROGRESS: 'In progress', RECEIVED_BACK: 'Received back', CANCELLED: 'Cancelled',
};

export type Outsourcing = {
  id: string; job_id: string; job_number: string; job_status: string; customer_name: string | null; assembly_name: string | null;
  serial_number: string | null; vendor_id: string; vendor_name: string; vendor_code: string | null; reason: string;
  expected_return_date: string; status: OutsourceStatus; overdue: boolean; challan_number: string | null; challan_date: string | null;
  carrier_name: string | null; carrier_reference: string | null; created_at: string; created_by_name: string | null;
  dispatched_at: string | null; dispatched_by_name: string | null; in_progress_at: string | null; progress_note: string | null;
  received_at: string | null; received_by_name: string | null; received_condition: string | null; vendor_return_reference: string | null;
  vendor_invoice_number: string | null; vendor_invoice_date: string | null; cancelled_at: string | null; cancel_reason: string | null;
  /** 053: the external engineer the job was assigned to (a send-out to their vendor), if any. */
  external_engineer_id?: string | null; external_engineer_name?: string | null;
  /** Paise; null for MANAGEMENT. */
  agreed_cost_paise: string | null; vendor_invoice_amount_paise: string | null; external_cost_paise: string | null;
};
export type OutsourcingDetail = Outsourcing & {
  consignor_snapshot: Record<string, string | null> | null; consignee_snapshot: Record<string, string | null> | null;
  lines_snapshot: { line_no: number; job_number: string; assembly_code?: string; assembly_name?: string; serial_number?: string | null; quantity: number; uom: string; nature?: string }[] | null;
  fiscal_year: string | null;
};
export type OutsourcingPage = Page<Outsourcing> & {
  counts_by_status: Record<OutsourceStatus | 'OVERDUE', number>; money_visible: boolean;
};
export type JobOutsourcing = { rows: Outsourcing[]; outsource_blocker: string | null; money_visible: boolean; authorised: boolean };
export type JobCost = {
  job_id: string; job_number: string; authorised_value_paise: string | null; invoiced_taxable_paise: string | null;
  supplier_po_cost_paise: string; external_vendor_cost_paise: string; total_cost_paise: string; provisional_margin_paise: string | null;
  margin_basis: 'INVOICED' | 'AUTHORISED' | 'NONE'; formula: string;
};

/** vendor_id OR external_engineer_id (053: the engineer's own vendor is used). */
export type PlanBody = { vendor_id?: string; external_engineer_id?: string; reason: string; expected_return_date: string; agreed_cost_paise: number };

const ok = {
  all: ['outsourcing'] as const,
  list: (p: object) => ['outsourcing', 'list', p] as const,
  one: (id: string) => ['outsourcing', 'one', id] as const,
  job: (jobId: string) => ['outsourcing', 'job', jobId] as const,
  cost: (jobId: string) => ['outsourcing', 'cost', jobId] as const,
};

export const useOutsourcings = (p: object) =>
  useQuery({ queryKey: ok.list(p), queryFn: () => get<OutsourcingPage>('/outsourcings', p), placeholderData: keepPreviousData });
export const useOutsourcing = (id: string) =>
  useQuery({ queryKey: ok.one(id), queryFn: () => get<OutsourcingDetail>(`/outsourcings/${id}`), enabled: !!id });
export const useJobOutsourcing = (jobId: string) =>
  useQuery({ queryKey: ok.job(jobId), queryFn: () => get<JobOutsourcing>(`/jobs/${jobId}/outsourcing`), enabled: !!jobId });
export const useJobCost = (jobId: string, enabled = true) =>
  useQuery({ queryKey: ok.cost(jobId), queryFn: () => get<JobCost>(`/jobs/${jobId}/cost`), enabled: !!jobId && enabled });

export type OutsourceAction =
  | { kind: 'plan'; jobId: string; body: PlanBody }
  | { kind: 'ship'; id: string; body: { carrier_name: string; carrier_reference?: string } }
  | { kind: 'in-progress'; id: string; body: { note?: string } }
  | { kind: 'receive'; id: string; body: { condition: string; vendor_return_reference?: string } }
  | { kind: 'vendor-invoice'; id: string; body: { invoice_number: string; invoice_date: string; amount_paise: number } }
  | { kind: 'cancel'; id: string; body: { reason: string } };

/** Every step; refreshes the register, the job, its status and the nav badges. */
export function useOutsourceAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: OutsourceAction) => (a.kind === 'plan'
      ? post<OutsourcingDetail>(`/jobs/${a.jobId}/outsourcing`, a.body)
      : post<OutsourcingDetail>(`/outsourcings/${a.id}/${a.kind}`, a.body)),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ok.all }),
        qc.invalidateQueries({ queryKey: ['purchase'] }),
        qc.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    },
  });
}

/** Active suppliers marked as service subcontractors (the only vendors a job can be sent to). */
export const subcontractorSource: LookupSource<Supplier> = {
  useSearch: (search, enabled) => useQuery({
    queryKey: ['md', 'suppliers', 'subcontractors', search],
    queryFn: () => get<Page<Supplier>>('/suppliers', { page_size: 25, status: 'ACTIVE', service_subcontractor: true, ...(search ? { search } : {}) }),
    enabled,
  }),
  useResolve: () => ({ data: {}, isPending: false, isFetching: false, isError: false, error: null, refetch: () => undefined }),
  getId: (r) => r.id,
  getLabel: (r) => r.display_name || r.legal_name,
  getSub: (r) => [r.supplier_code, r.contact_person, r.mobile].filter(Boolean).join(' · '),
  noun: 'service subcontractors',
};

/** Local "today" as YYYY-MM-DD (date inputs). */
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Rupee text ("4,500.50") -> integer paise, or null when it is not a non-negative amount. */
export function rupeesToPaise(v: string): number | null {
  const t = v.replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Small state helper for a step drawer. */
export function useStep<T extends string>() {
  return useState<T | null>(null);
}

// ------------------------------------------------------------------ external engineers (053, client demo 23 Dec 2026)
// GET /external-engineers (PURCHASE + MANAGEMENT; active, vendor_id, search, paging) · GET /external-engineers/:id
// POST /external-engineers · PATCH /external-engineers/:id (PURCHASE). An external engineer belongs to one service-subcontractor
// vendor; assigning a job to one = POST /jobs/:id/outsourcing { external_engineer_id, ... } (send-out to that vendor).
export type ExternalEngineer = {
  id: string; engineer_code: string; full_name: string; mobile: string; email: string | null; vendor_id: string; vendor_name: string;
  vendor_code: string | null; vendor_ok: boolean; skills: string | null; is_active: boolean; open_jobs: number; created_at: string;
  created_by_name: string | null;
};
export type ExternalEngineerBody = { full_name: string; mobile: string; email?: string; vendor_id: string; skills?: string };
/** null clears email / skills (UpdateExternalEngineerDto accepts null). */
export type ExternalEngineerPatch = Partial<Omit<ExternalEngineerBody, 'email' | 'skills'>> & { email?: string | null; skills?: string | null; is_active?: boolean };

const xk = {
  all: ['external-engineers'] as const,
  list: (p: object) => ['external-engineers', 'list', p] as const,
};
export const useExternalEngineers = (p: { active?: boolean; search?: string; page?: number; page_size?: number; sort?: ListSort }, enabled = true) =>
  useQuery({ queryKey: xk.list(p), queryFn: () => get<Page<ExternalEngineer>>('/external-engineers', p), placeholderData: keepPreviousData, enabled });

export function useExternalEngineerSave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { id?: string; body: ExternalEngineerBody | ExternalEngineerPatch }) => (a.id
      ? http.patch<ExternalEngineer>(`/external-engineers/${a.id}`, a.body).then((r) => r.data)
      : post<ExternalEngineer>('/external-engineers', a.body)),
    onSuccess: () => qc.invalidateQueries({ queryKey: xk.all }),
  });
}

/** Active external engineers for the assign drawer ("External engineers" tab). */
export const externalEngineerSource: LookupSource<ExternalEngineer> = {
  useSearch: (search, enabled) => useExternalEngineers({ active: true, page_size: 50, ...(search ? { search } : {}) }, enabled),
  useResolve: () => ({ data: {}, isPending: false, isFetching: false, isError: false, error: null, refetch: () => undefined }),
  getId: (r) => r.id,
  getLabel: (r) => r.full_name,
  getSub: (r) => [r.engineer_code, r.mobile, r.vendor_name, r.skills, `${r.open_jobs} open job${r.open_jobs === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
  noun: 'external engineers',
};
