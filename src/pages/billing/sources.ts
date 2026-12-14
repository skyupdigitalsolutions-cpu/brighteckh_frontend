// Picker sources for the billing + support screens. Customers come from GET /customers (master data; SALES / PURCHASE /
// FINANCE / MANAGEMENT may read it), so Finance can pick a customer too (/lookups/customers is PURCHASE / SALES only).
import { useQuery } from '@tanstack/react-query';
import { http } from '../../api/http';
import type { LookupSource } from '../../ui/desktop';
import type { Customer, Page, Supplier } from '../masters/api';

const NONE = { data: {} as Record<string, Customer>, isPending: false, isFetching: false, isError: false, error: null, refetch: () => undefined };

function useCustomerSearch(search: string, enabled: boolean) {
  return useQuery({
    queryKey: ['md', 'customers', 'pick', search],
    queryFn: () => http.get<Page<Customer>>('/customers', { params: { page_size: 25, status: 'APPROVED,PENDING_APPROVAL', ...(search ? { search } : {}) } }).then((r) => r.data),
    enabled,
  });
}

/** Customers (approved + pending). The picker caches the picked row, so resolve-by-id is not needed. */
export const customerPickSource: LookupSource<Customer> = {
  useSearch: (search, enabled) => useCustomerSearch(search, enabled),
  useResolve: () => NONE,
  getId: (r) => r.id,
  getLabel: (r) => r.customer_name,
  getSub: (r) => `${r.customer_code}${r.status === 'APPROVED' ? '' : ' · pending approval'}`,
  noun: 'customers',
};

const NO_SUPPLIERS = { ...NONE, data: {} as Record<string, Supplier> };

/** Supplier Master (GET /suppliers, ACTIVE): pick a supplier instead of typing its name; the row carries its contact + terms. */
export const supplierPickSource: LookupSource<Supplier> = {
  useSearch: (search, enabled) => useQuery({
    queryKey: ['md', 'suppliers', 'pick', search],
    queryFn: () => http.get<Page<Supplier>>('/suppliers', { params: { page_size: 25, status: 'ACTIVE', ...(search ? { search } : {}) } }).then((r) => r.data),
    enabled,
  }),
  useResolve: () => NO_SUPPLIERS,
  getId: (r) => r.id,
  getLabel: (r) => r.display_name || r.legal_name,
  getSub: (r) => [r.supplier_code, r.contact_person, r.mobile].filter(Boolean).join(' · '),
  noun: 'suppliers',
};
