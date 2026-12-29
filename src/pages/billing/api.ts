// BR-08 repair dispatch → delivery challan → POD → invoice / cash bill → receipts → credit note → waiver (kit build).
//
// Reads
//   GET /dispatch/ready-jobs                 PURCHASE · MANAGEMENT    released jobs not yet in a batch (desk, 9 Dec 2026)
//   GET /dispatch-batches                    PURCHASE · FINANCE · MGMT batch register + stage DRAFT / DISPATCHED / DELIVERED
//   GET /dispatch-batches/:id                PURCHASE · FINANCE · MGMT
//   GET /delivery-challans/:id               PURCHASE · FINANCE · MGMT · SALES
//   GET /repair-invoice-queue                FINANCE · MGMT           dispatched batches with jobs still to bill
//   GET /invoice-register                    FINANCE · MGMT           repair + product invoices, balance, overdue
//   GET /invoices/:id(/print)                FINANCE · MGMT · SALES
//   GET /payments, /payments/:id             FINANCE · MGMT
//   GET /credit-notes/:id                    FINANCE · MGMT
//   GET /jobs/:id/billing                    SALES · FINANCE · MGMT
// Writes
//   PURCHASE  POST /dispatch-batches · /:id/dispatch · /:id/proof-of-delivery
//   FINANCE   POST /invoices/preview · /invoices · /invoices/:id/credit-note · /payments · /payments/:id/allocations
//   SALES     POST /jobs/:id/waiver
// The desk endpoints are not in src/api/schema.d.ts yet (it is generated from a running API): their types are written here
// and must match src/modules/br08/dto/br08-desk.dto.ts. Every rule stays server-side; refusals are shown as plain text.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../api/http';
import type { S } from '../../api/types';

const get = <T,>(url: string, params?: object) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T,>(url: string, body?: unknown) => http.post<T>(url, body ?? {}).then((r) => r.data);
export const clean = (p: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== '' && v !== null));

export type Page<T> = { rows: T[]; total: number; page: number; page_size: number };

// ------------------------------------------------------------------ desk types (local, see header)
export type ReadyJob = {
  job_id: string; job_number: string; job_status: string; priority: 'NORMAL' | 'URGENT' | 'CRITICAL';
  customer_id: string; customer_name: string; customer_code: string; billing_address: string | null;
  jin_number: string; assembly_name: string; serial_number: string | null; observed_make: string | null; observed_model: string | null;
  released_at: string; release_note: string | null; released_by_name: string | null; waived: boolean;
  /** 057: the customer's DC no. (inward receipt) and PO / job order no., read live. */
  customer_dc_number: string | null; customer_order_ref: string | null;
};
export type BatchStage = 'DRAFT' | 'DISPATCHED' | 'DELIVERED';
export const BATCH_STAGES: BatchStage[] = ['DRAFT', 'DISPATCHED', 'DELIVERED'];
export type BatchJobBrief = { job_id: string; job_number: string; invoice_id: string | null; invoice_number: string | null; waived: boolean };
export type BatchRow = {
  id: string; batch_status: 'DRAFT' | 'DISPATCHED'; stage: BatchStage; customer_id: string; customer_name: string; customer_code: string;
  carrier_name: string; carrier_reference: string | null; destination_address: string; created_at: string; created_by_name: string | null;
  dispatch_date: string | null; dispatched_at: string | null; dispatched_by_name: string | null; challan_id: string | null;
  challan_number: string | null; delivered_on: string | null; received_by_name: string | null; jobs_count: number;
  invoiced_jobs: number; waived_jobs: number; jobs: BatchJobBrief[];
};
export type BatchPage = Page<BatchRow> & { counts_by_stage: Record<BatchStage, number> };
export type BillKind = 'TAX_INVOICE' | 'CASH_BILL';
export type QueueRow = {
  batch_id: string; stage: BatchStage; challan_number: string; dispatch_date: string | null; delivered_on: string | null;
  customer_id: string; customer_name: string; customer_code: string; customer_has_gstin: boolean; suggested_bill_kind: BillKind;
  customer_credit_days: number; jobs_count: number; jobs_to_invoice: number; jobs: BatchJobBrief[];
};
export type InvoiceStatus = 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
export const INVOICE_STATUSES: InvoiceStatus[] = ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'];
export type RegisterRow = {
  id: string; invoice_number: string; invoice_type: 'REPAIR' | 'PRODUCT_SALES'; bill_kind: BillKind; invoice_status: InvoiceStatus;
  invoice_date: string; due_date: string; credit_days: number; issued_at: string; customer_id: string; customer_name: string;
  customer_code: string; total_paise: string; amount_paid_paise: string; balance_paise: string; overdue: boolean;
  job_numbers: string[]; challan_numbers: string[]; sales_order_number: string | null; credit_note_id: string | null;
  credit_note_number: string | null;
};
export type RegisterPage = Page<RegisterRow> & { counts_by_status: Record<InvoiceStatus, number> };

// ------------------------------------------------------------------ generated types + the 9 Dec 2026 additive fields
type BatchJob = S<'DispatchBatchJob'> & {
  job_status?: string; assembly_name?: string | null; serial_number?: string | null; invoice_id?: string | null;
  invoice_number?: string | null; waived?: boolean;
};
export type BatchDetail = Omit<S<'DispatchBatchDetail'>, 'jobs'> & {
  jobs: BatchJob[]; customer_name?: string; customer_code?: string; created_by_name?: string | null; dispatched_by_name?: string | null;
};
export type Challan = S<'Br08DeliveryChallansRow'>;
export type InvoiceDetail = S<'InvoiceDetail'>;
export type InvoicePreview = S<'InvoicePreview'>;
export type InvoicePrint = S<'InvoicePrint'>;
export type ReceiptRow = S<'PaymentReceiptListRow'>;
export type ReceiptDetail = Omit<S<'ReceiptDetail'>, 'allocations'> & {
  customer_name?: string; customer_code?: string; recorded_by_name?: string | null;
  allocations: (S<'ReceiptAllocation'> & { invoice_type?: string; allocated_by_name?: string | null })[];
};
export type CreditNoteDetail = S<'CreditNoteDetail'> & {
  invoice_number?: string; invoice_type?: string; customer_name?: string; failed_job_number?: string | null;
  warranty_return_job_number?: string | null; issued_by_name?: string | null;
};
export type JobBilling = S<'Br08VJobBillingRow'>;

export type CreateBatchBody = { customer_id: string; carrier_name: string; carrier_reference?: string; destination_address: string; job_ids: string[] };
export type PodBody = { received_by_name: string; received_at: string; pod_document_uri?: string; remarks?: string };
export type InvoiceBody = { job_ids: string[]; credit_days?: number; bill_kind?: BillKind };
export type PaymentBody = {
  customer_id: string; amount_paise: number; received_on: string; payment_mode: string; payment_reference?: string; remarks?: string;
  allocations?: { invoice_id: string; amount_paise: number }[];
};
export type CreditNoteBody = { reason_code: 'WARRANTY_FAILURE' | 'INVOICE_CORRECTION'; reason: string; failed_job_id?: string };

export const billingApi = {
  readyJobs: (p: object) => get<Page<ReadyJob>>('/dispatch/ready-jobs', clean(p as Record<string, unknown>)),
  batches: (p: object) => get<BatchPage>('/dispatch-batches', clean(p as Record<string, unknown>)),
  batch: (id: string) => get<BatchDetail>(`/dispatch-batches/${id}`),
  challan: (id: string) => get<Challan>(`/delivery-challans/${id}`),
  queue: (p: object) => get<Page<QueueRow>>('/repair-invoice-queue', clean(p as Record<string, unknown>)),
  register: (p: object) => get<RegisterPage>('/invoice-register', clean(p as Record<string, unknown>)),
  invoice: (id: string) => get<InvoiceDetail>(`/invoices/${id}`),
  print: (id: string) => get<InvoicePrint>(`/invoices/${id}/print`),
  receipts: (p: object) => get<Page<ReceiptRow>>('/payments', clean(p as Record<string, unknown>)),
  receipt: (id: string) => get<ReceiptDetail>(`/payments/${id}`),
  creditNote: (id: string) => get<CreditNoteDetail>(`/credit-notes/${id}`),
  jobBilling: (jobId: string) => get<JobBilling>(`/jobs/${jobId}/billing`),

  createBatch: (b: CreateBatchBody) => post<{ id: string }>('/dispatch-batches', b), // the API returns the batch row (+ jobs)
  dispatch: (id: string, carrier_reference?: string) => post<unknown>(`/dispatch-batches/${id}/dispatch`, carrier_reference ? { carrier_reference } : {}),
  pod: (id: string, b: PodBody) => post<unknown>(`/dispatch-batches/${id}/proof-of-delivery`, b),
  preview: (b: InvoiceBody) => post<InvoicePreview>('/invoices/preview', b),
  issue: (b: InvoiceBody) => post<InvoiceDetail>('/invoices', b),
  creditNoteCreate: (invoiceId: string, b: CreditNoteBody) => post<{ id: string }>(`/invoices/${invoiceId}/credit-note`, b),
  recordPayment: (b: PaymentBody) => post<{ id: string }>('/payments', b),
  allocate: (receiptId: string, b: { invoice_id: string; amount_paise: number }) => post<unknown>(`/payments/${receiptId}/allocations`, b),
  waive: (jobId: string, reason: string) => post<unknown>(`/jobs/${jobId}/waiver`, { reason }),
};

const K = ['billing'] as const;
export const bk = {
  ready: (p: object) => [...K, 'ready', p] as const,
  batches: (p: object) => [...K, 'batches', p] as const,
  batch: (id: string) => [...K, 'batch', id] as const,
  challan: (id: string) => [...K, 'challan', id] as const,
  queue: (p: object) => [...K, 'queue', p] as const,
  register: (p: object) => [...K, 'register', p] as const,
  invoice: (id: string) => [...K, 'invoice', id] as const,
  print: (id: string) => [...K, 'print', id] as const,
  receipts: (p: object) => [...K, 'receipts', p] as const,
  receipt: (id: string) => [...K, 'receipt', id] as const,
  creditNote: (id: string) => [...K, 'cn', id] as const,
  jobBilling: (id: string) => [...K, 'job', id] as const,
};

const useList = <T,>(key: readonly unknown[], fn: () => Promise<T>, enabled = true) =>
  useQuery({ queryKey: key, queryFn: fn, placeholderData: keepPreviousData, enabled });

export const useReadyJobs = (p: object, enabled = true) => useList(bk.ready(p), () => billingApi.readyJobs(p), enabled);
export const useBatches = (p: object, enabled = true) => useList(bk.batches(p), () => billingApi.batches(p), enabled);
export const useBatch = (id: string) => useQuery({ queryKey: bk.batch(id), queryFn: () => billingApi.batch(id), enabled: !!id });
export const useChallan = (id: string | null | undefined) =>
  useQuery({ queryKey: bk.challan(id ?? ''), queryFn: () => billingApi.challan(id!), enabled: !!id });
export const useInvoiceQueue = (p: object) => useList(bk.queue(p), () => billingApi.queue(p));
export const useInvoiceRegister = (p: object, enabled = true) => useList(bk.register(p), () => billingApi.register(p), enabled);
export const useRepairInvoice = (id: string) => useQuery({ queryKey: bk.invoice(id), queryFn: () => billingApi.invoice(id), enabled: !!id });
export const useInvoicePrint = (id: string) => useQuery({ queryKey: bk.print(id), queryFn: () => billingApi.print(id), enabled: !!id });
export const useReceipts = (p: object) => useList(bk.receipts(p), () => billingApi.receipts(p));
export const useReceipt = (id: string) => useQuery({ queryKey: bk.receipt(id), queryFn: () => billingApi.receipt(id), enabled: !!id });
export const useCreditNote = (id: string) => useQuery({ queryKey: bk.creditNote(id), queryFn: () => billingApi.creditNote(id), enabled: !!id });
export const useJobBilling = (jobId: string | null | undefined) =>
  useQuery({ queryKey: bk.jobBilling(jobId ?? ''), queryFn: () => billingApi.jobBilling(jobId!), enabled: !!jobId });

/** A write that refreshes every billing read (and the job / invoice reads other screens keep) on success. */
export function useBillingMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      // Never refetch an invoice PREVIEW after a write: once the invoice is issued its jobs are on a live invoice, so the
      // same preview is (correctly) refused with a 400 and would show an error on the page we are leaving.
      void qc.invalidateQueries({ queryKey: K, predicate: (q) => q.queryKey[1] !== 'preview' });
      void qc.invalidateQueries({ queryKey: ['purchase'] });
      void qc.invalidateQueries({ queryKey: ['supply'] });
    },
  });
}

/** Repair invoice lines carry `unit_price` in RUPEES (numeric text); everything else is paise. Display-only helper -> paise text. */
export function rupeeTextToPaise(v: string | null | undefined): string {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 100)) : '0';
}

/** Invoice link: repair invoices open the repair detail; product invoices open the existing product invoice page. */
export const invoiceHref = (id: string, type: string) => (type === 'PRODUCT_SALES' ? `/f/invoices/${id}` : `/f/repair-invoices/${id}`);

/** "2 invoiced · 1 no-charge · 1 to invoice" for a batch. */
export function billingText(total: number, invoiced: number, waived: number) {
  const open = total - invoiced - waived;
  const parts = [invoiced && `${invoiced} invoiced`, waived && `${waived} no-charge`, open > 0 && `${open} to invoice`].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

export const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
