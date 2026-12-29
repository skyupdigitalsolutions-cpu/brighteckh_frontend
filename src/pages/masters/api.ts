// Master data onboarding (backend migration 036, CLAUDE.md §4o "Master data onboarding").
//   Customers   GET/POST /customers, GET/PATCH /customers/:id, POST /customers/:id/approve|reject, POST /customers/duplicate-check
//   Suppliers   same under /suppliers (approve -> ACTIVE, reject = returned to DRAFT)
//   Equipment   GET/POST /equipment-models, POST /equipment-models/:id/approve|reject (the `assemblies` a JIN group picks)
//   Items       POST /masters/items (code issued by the server), PATCH /masters/items/:id (HSN), GET /masters/items-hsn,
//               GET /masters/code-dictionary?kind=, POST /masters/duplicate-check; POST /masters/assemblies
//   Who         GET /master-data/config: creator / approver roles + what the caller may do (approver unset = blocked)
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from '../../api/http';

const get = <T,>(url: string, params?: Record<string, unknown>) => http.get<T>(url, { params }).then((r) => r.data);
const post = <T,>(url: string, body?: unknown) => http.post<T>(url, body ?? {}).then((r) => r.data);
const patch = <T,>(url: string, body: unknown) => http.patch<T>(url, body).then((r) => r.data);

export type Page<T> = { rows: T[]; total: number; page: number; page_size: number; counts_by_status?: Record<string, number> };
export type DuplicateMatch = { id: string; code: string; name: string; status: string; reasons: string[]; blocking: boolean };

export type MasterConfig = {
  customer_approver_role: string | null; item_approver_role: string;
  can_create_customers: boolean; can_approve_customers: boolean; can_create_suppliers: boolean;
  can_create_items: boolean; can_edit_hsn: boolean;
};

export type CustomerStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'INACTIVE';
export type Customer = {
  id: string; customer_code: string; customer_name: string; trade_name: string | null; contact_person: string | null;
  mobile: string | null; whatsapp: string | null; primary_email: string | null; billing_address?: string | null;
  gstin: string | null; state_code: string | null; state_name?: string | null; pan?: string | null; credit_days?: number;
  duplicate_review_note?: string | null; status: CustomerStatus; created_at: string; created_by_name: string | null;
  decided_at: string | null; decided_by_name: string | null; decision_note: string | null;
};
export type CustomerBody = {
  customer_name?: string; trade_name?: string | null; contact_person?: string | null; mobile?: string | null; whatsapp?: string | null;
  primary_email?: string | null; billing_address?: string | null; gstin?: string; state_code?: string | null; pan?: string | null;
  credit_days?: number; duplicate_review_note?: string; confirm_not_duplicate?: boolean; clear_gstin?: boolean;
};

export type SupplierStatus = 'DRAFT' | 'PENDING' | 'ACTIVE' | 'SUSPENDED';
export type Supplier = {
  id: string; supplier_code: string; legal_name: string; display_name: string | null; supplier_role: string; gstin: string | null;
  state_code: string | null; state_name?: string | null; pan?: string | null; payment_terms: string | null; contact_person: string | null;
  mobile: string | null; whatsapp: string | null; email: string | null; address?: string | null; material_scope: string | null;
  lead_time_days: number | null; duplicate_review_note?: string | null; status: SupplierStatus; created_at: string;
  created_by_name: string | null; decided_at: string | null; decided_by_name: string | null; decision_note: string | null;
  /** 052: Purchase can send repair jobs to this supplier as an external vendor. */
  is_service_subcontractor?: boolean;
};
export type SupplierBody = {
  legal_name?: string; display_name?: string | null; supplier_role?: string; gstin?: string; state_code?: string | null; pan?: string | null;
  payment_terms?: string | null; contact_person?: string | null; mobile?: string | null; whatsapp?: string | null; email?: string | null;
  address?: string | null; material_scope?: string | null; lead_time_days?: number | null; duplicate_review_note?: string;
  confirm_not_duplicate?: boolean; clear_gstin?: boolean; is_service_subcontractor?: boolean;
};

export type EquipmentStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'INACTIVE';
export type EquipmentModel = {
  id: string; assembly_code: string; assembly_name: string; status: EquipmentStatus; repairable: boolean; saleable: boolean;
  warranty_months: number | null; created_at: string; created_by_name: string | null; decided_at: string | null;
  decided_by_name: string | null; decision_note: string | null; duplicate_review_note: string | null;
};

export type HsnRow = {
  id: string; item_code: string; standard_name: string; short_description: string | null; record_type: string; base_uom: string;
  status: string; hsn_tax: string | null; hsn_valid: boolean; updated_at: string;
  /** open product sales (live order line still to invoice, or open quote) of the caller's company that use the item */
  open_sales: number;
  /** on an open sale AND no usable HSN: the product invoice will refuse it (the Finance task) */
  hsn_needed: boolean;
};
export type DictRow = { kind: string; cc: string; ss: string; tt: string; label: string };

/** The 2-digit GST state codes (gst_states, migration 013). */
export const GST_STATES: [string, string][] = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'],
  ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'],
  ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'],
  ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'],
  ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'], ['97', 'Other Territory'],
];

// Same rules as the API DTOs (src/modules/master-data/dto/master-data.dto.ts).
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/** Indian mobile (12 Dec 2026): 10 digits starting 6-9, optional +91 / 0; spaces and dashes allowed. Same rule as the API
 *  (brightech-jms src/common/validation/indian-mobile.ts); the 10 digits are what the customer duplicate check compares. */
export const MOBILE_RE = /^(?:\+91|0)?[6-9][0-9]{9}$/;
export const isIndianMobile = (v: string) => MOBILE_RE.test(v.trim().replace(/[\s-]+/g, ''));
export const MOBILE_ERROR = 'Enter a valid 10-digit mobile number';
/** Longest accepted spelling: "+91 98450-12345" plus a spare separator. */
export const MOBILE_MAX_LENGTH = 16;
/** A free-text "phone / email" contact: blank, an email address, or else a valid mobile (same rule as the API). */
export function contactError(v: string): string | undefined {
  const t = v.trim();
  if (!t) return undefined;
  if (t.includes('@')) return EMAIL_RE.test(t) ? undefined : 'Enter a valid email address';
  return isIndianMobile(t) ? undefined : `${MOBILE_ERROR}, or an email address`;
}
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const HSN_RE = /^[0-9]{4,8}$/;

export const ROLE_NAME: Record<string, string> = {
  PURCHASE: 'Purchase', ENGINEER: 'Engineer', SALES: 'Sales', STORES_QUALITY: 'Stores / Quality', EXTERNAL_COORD: 'External coordinator',
  FINANCE: 'Finance', MANAGEMENT: 'Management', SYSTEM_ADMIN: 'System admin',
};

export const mk = {
  config: ['md', 'config'] as const,
  customers: (p: object) => ['md', 'customers', p] as const,
  customer: (id: string) => ['md', 'customer', id] as const,
  suppliers: (p: object) => ['md', 'suppliers', p] as const,
  supplier: (id: string) => ['md', 'supplier', id] as const,
  equipment: (p: object) => ['md', 'equipment', p] as const,
  hsn: (p: object) => ['md', 'hsn', p] as const,
  dict: (kind: string) => ['md', 'dict', kind] as const,
};

export const useMasterConfig = () => useQuery({ queryKey: mk.config, queryFn: () => get<MasterConfig>('/master-data/config') });

export const useCustomers = (p: Record<string, unknown>) =>
  useQuery({ queryKey: mk.customers(p), queryFn: () => get<Page<Customer>>('/customers', p), placeholderData: keepPreviousData });
export const useCustomer = (id: string | null) =>
  useQuery({ queryKey: mk.customer(id ?? ''), queryFn: () => get<Customer>(`/customers/${id}`), enabled: !!id });
export const useSuppliers = (p: Record<string, unknown>) =>
  useQuery({ queryKey: mk.suppliers(p), queryFn: () => get<Page<Supplier>>('/suppliers', p), placeholderData: keepPreviousData });
export const useSupplier = (id: string | null) =>
  useQuery({ queryKey: mk.supplier(id ?? ''), queryFn: () => get<Supplier>(`/suppliers/${id}`), enabled: !!id });
export const useEquipmentModels = (p: Record<string, unknown>) =>
  useQuery({ queryKey: mk.equipment(p), queryFn: () => get<Page<EquipmentModel>>('/equipment-models', p), placeholderData: keepPreviousData });
export const useHsnItems = (p: Record<string, unknown>) =>
  useQuery({
    queryKey: mk.hsn(p), placeholderData: keepPreviousData,
    queryFn: () => get<Page<HsnRow> & { live_items_missing_hsn: number; open_sales_missing_hsn: number }>('/masters/items-hsn', p),
  });
export const useCodeDictionary = (kind: 'ITEM' | 'ASSEMBLY') =>
  useQuery({ queryKey: mk.dict(kind), queryFn: () => get<DictRow[]>('/masters/code-dictionary', { kind }), staleTime: 300_000 });

export const mdApi = {
  customerDuplicates: (b: Record<string, unknown>) => post<{ matches: DuplicateMatch[] }>('/customers/duplicate-check', b),
  createCustomer: (b: CustomerBody) => post<Customer>('/customers', b),
  updateCustomer: (id: string, b: CustomerBody) => patch<Customer>(`/customers/${id}`, b),
  decideCustomer: (id: string, approve: boolean, text?: string) =>
    post<Customer>(`/customers/${id}/${approve ? 'approve' : 'reject'}`, approve ? (text ? { note: text } : {}) : { reason: text }),
  supplierDuplicates: (b: Record<string, unknown>) => post<{ matches: DuplicateMatch[] }>('/suppliers/duplicate-check', b),
  createSupplier: (b: SupplierBody) => post<Supplier>('/suppliers', b),
  setServiceSubcontractor: (id: string, on: boolean) => post<Supplier>(`/suppliers/${id}/service-subcontractor`, { is_service_subcontractor: on }),
  equipmentDuplicates: (name: string) => post<{ matches: DuplicateMatch[] }>('/equipment-models/duplicate-check', { name }),
  createEquipment: (b: { assembly_name: string; repairable: boolean; saleable: boolean; duplicate_review_note: string; confirm_not_duplicate?: boolean }) =>
    post<EquipmentModel>('/equipment-models', b),
  decideEquipment: (id: string, approve: boolean, text?: string) =>
    post<EquipmentModel>(`/equipment-models/${id}/${approve ? 'approve' : 'reject'}`, approve ? {} : { reason: text }),
  itemDuplicates: (name: string, kind: 'ITEM' | 'ASSEMBLY') => post<{ matches: DuplicateMatch[] }>('/masters/duplicate-check', { name, kind }),
  createItem: (b: Record<string, unknown>) => post<{ id: string; item_code: string; standard_name: string }>('/masters/items', b),
  createAssembly: (b: Record<string, unknown>) => post<{ id: string; assembly_code: string; standard_name: string }>('/masters/assemblies', b),
  approveItem: (id: string) => post<{ id: string; status: string }>(`/masters/items/${id}/approve`),
  approveAssembly: (id: string) => post<{ id: string; status: string }>(`/masters/assemblies/${id}/approve`),
  updateItem: (id: string, b: Record<string, unknown>) => patch<HsnRow>(`/masters/items/${id}`, b),
};

/** A mutation that refreshes every master-data list (and the pickers that read /lookups/*) when it succeeds. */
export function useMdMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['md'] });
      void qc.invalidateQueries({ predicate: (q) => JSON.stringify(q.queryKey).includes('lookup') || JSON.stringify(q.queryKey).includes('stock') });
    },
  });
}

/** Errors with a body.error of DUPLICATE / DUPLICATE_SUSPECTED carry the matches. */
export function duplicateOf(err: unknown): { kind: 'DUPLICATE' | 'DUPLICATE_SUSPECTED'; matches: DuplicateMatch[] } | null {
  const d = (err as { response?: { status?: number; data?: { error?: string; duplicates?: DuplicateMatch[] } } })?.response;
  if (d?.status !== 409 || !d.data?.error?.startsWith('DUPLICATE')) return null;
  return { kind: d.data.error as 'DUPLICATE' | 'DUPLICATE_SUSPECTED', matches: d.data.duplicates ?? [] };
}

export const statusTone = (s: string): 'neutral' | 'progress' | 'success' | 'blocked' =>
  s === 'APPROVED' || s === 'ACTIVE' ? 'success' : s === 'REJECTED' || s === 'SUSPENDED' ? 'blocked' : s === 'INACTIVE' ? 'neutral' : 'progress';
export const statusLabel = (s: string) => ({
  PENDING_APPROVAL: 'Pending approval', APPROVED: 'Approved', REJECTED: 'Rejected', INACTIVE: 'Inactive',
  DRAFT: 'Returned for changes', PENDING: 'Pending approval', ACTIVE: 'Active', SUSPENDED: 'Suspended',
} as Record<string, string>)[s] ?? s;
