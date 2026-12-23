// Desk-aware Stock links: Purchase (/p/stock…) or Management (/mg/inventory, /mg/masters). See ./shared.tsx.
import { useAuth } from '../../../auth/AuthProvider';

const PURCHASE_NAV = {
  mg: false,
  availability: '/p/stock',
  journal: '/p/stock/journal',
  items: '/p/stock/items',
  assemblies: '/p/stock/assemblies',
  assembly: (id: string) => `/p/stock/assemblies/${id}`,
  availabilityOf: (itemId: string) => `/p/stock?item=${itemId}`,
  order: (poId: string) => `/p/orders/${poId}`,
  job: (jobId: string) => `/p/jobs/${jobId}/overview`,
  outward: (id: string) => `/p/supply/outwards/${id}` as string | null,
  // Master data (migration 036): equipment models, HSN codes, suppliers, customers.
  equipment: '/p/stock/equipment' as string | null,
  hsn: '/p/stock/hsn' as string | null,
  suppliers: '/p/stock/suppliers',
  customers: '/p/stock/customers',
  // 053: external / subcontract engineers (Purchase master; the assign drawer's "External engineers" tab).
  externalEngineers: '/p/stock/external-engineers' as string | null,
};
export type StockNav = typeof PURCHASE_NAV;

const MG_NAV: StockNav = {
  mg: true,
  availability: '/mg/inventory',
  journal: '/mg/inventory/journal',
  items: '/mg/masters',
  assemblies: '/mg/masters/assemblies',
  assembly: (id) => `/mg/masters/assemblies/${id}`,
  availabilityOf: (itemId) => `/mg/inventory?item=${itemId}`,
  order: (poId) => `/mg/orders/${poId}`,
  job: (jobId) => `/mg/jobs/${jobId}/overview`,
  // Sales outwards live in the Purchase / Sales desks only — Management has no outward screen.
  outward: () => null,
  equipment: null,
  hsn: null,
  suppliers: '/mg/masters/suppliers',
  customers: '/mg/masters/customers',
  externalEngineers: null,
};

/** Links for the current desk: Purchase (/p/stock…) or Management (/mg/inventory, /mg/masters). */
export function useStockNav(): StockNav {
  return useAuth().me?.role === 'MANAGEMENT' ? MG_NAV : PURCHASE_NAV;
}
