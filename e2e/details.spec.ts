// Detail screens with demo data: real ids are picked at run time from the list APIs (as the role that owns the screen), so
// nothing is hard-coded. A list that is empty on this database skips its test with a reason (data-dependent, not a failure).
// Each screen must render without crashing — same health check as the role smoke specs.
import { test, type APIRequestContext } from '@playwright/test';
import { API, apiLogin, DEMO_LOGINS, expectHealthy } from './support';
import { openAs } from './role-smoke';

type Role = keyof typeof DEMO_LOGINS;

/** First row id of a paged list endpoint ({ rows }) or a plain array, read as `role`. */
async function firstRow<T = Record<string, string>>(request: APIRequestContext, role: Role, path: string): Promise<T | null> {
  const s = await apiLogin(request, role);
  const res = await request.get(`${API}/api${path}`, { headers: { Authorization: `Bearer ${s.access_token}` } });
  if (!res.ok()) throw new Error(`GET ${path} as ${role} -> ${res.status()}`);
  const body = await res.json() as { rows?: T[] } | T[];
  const rows = Array.isArray(body) ? body : body.rows ?? [];
  return rows[0] ?? null;
}

type Case = { name: string; role: Role; list: string; to: (r: Record<string, string>) => string; mobile?: boolean };

const CASES: Case[] = [
  // BR-12 customer return — the same case on all three desks
  { name: 'Return case (Purchase)', role: 'PURCHASE', list: '/return-cases?page_size=1', to: (r) => `/p/returns/${r.id}` },
  { name: 'Return case (Sales)', role: 'SALES', list: '/return-cases?page_size=1', to: (r) => `/s/returns/${r.id}` },
  { name: 'Return case (Finance)', role: 'FINANCE', list: '/return-cases?page_size=1', to: (r) => `/f/returns/${r.id}` },
  // BR-13 supplier return — Purchase and Finance
  { name: 'Supplier return (Purchase)', role: 'PURCHASE', list: '/supplier-returns?page_size=1', to: (r) => `/p/returns/supplier/${r.id}` },
  { name: 'Supplier return (Finance)', role: 'FINANCE', list: '/supplier-returns?page_size=1', to: (r) => `/f/supplier-ap/returns/${r.id}` },
  // BR-11 sales order — Purchase and Sales
  { name: 'Sales order (Purchase)', role: 'PURCHASE', list: '/sales-supply/orders?page_size=1', to: (r) => `/p/supply/orders/${r.id}` },
  { name: 'Sales order (Sales)', role: 'SALES', list: '/sales-supply/orders?page_size=1', to: (r) => `/s/orders/${r.id}` },
  // BR-08 dispatch batch / challan (Purchase), repair invoice + print, receipt (Finance)
  { name: 'Dispatch batch (Purchase)', role: 'PURCHASE', list: '/dispatch-batches?page_size=1', to: (r) => `/p/dispatch/${r.id}` },
  { name: 'Delivery challan print (Purchase)', role: 'PURCHASE', list: '/dispatch-batches?stage=DISPATCHED,DELIVERED&page_size=1', to: (r) => `/p/dispatch/${r.id}/challan` },
  { name: 'Repair invoice (Finance)', role: 'FINANCE', list: '/invoice-register?invoice_type=REPAIR&page_size=1', to: (r) => `/f/repair-invoices/${r.id}` },
  { name: 'Repair invoice print (Finance)', role: 'FINANCE', list: '/invoice-register?invoice_type=REPAIR&page_size=1', to: (r) => `/f/repair-invoices/${r.id}/print` },
  { name: 'Receipt (Finance)', role: 'FINANCE', list: '/payments?page_size=1', to: (r) => `/f/receipts/${r.id}` },
  // BR-09 warranty case on the three desks
  { name: 'Warranty case (Sales)', role: 'SALES', list: '/support-desk/cases?page_size=1', to: (r) => `/s/warranty/${r.id}` },
  { name: 'Warranty case (Purchase)', role: 'PURCHASE', list: '/support-desk/cases?page_size=1', to: (r) => `/p/warranty/${r.id}` },
  { name: 'Warranty case (Finance)', role: 'FINANCE', list: '/support-desk/cases?page_size=1', to: (r) => `/f/warranty/${r.id}` },
  // BR-02 job + inward receipt (Purchase job workspace)
  { name: 'Job workspace (Purchase)', role: 'PURCHASE', list: '/jobs?page_size=1', to: (r) => `/p/jobs/${r.id}` },
  { name: 'Inward receipt (Purchase)', role: 'PURCHASE', list: '/inward-receipts?page_size=1', to: (r) => `/p/inward/${r.id}` },
  // Engineer (mobile): an assigned job + the returns worklist actions (BR-12 inspection / BR-13 opinion)
  { name: 'Engineer job', role: 'ENGINEER', list: '/my-jobs', to: (r) => `/jobs/${r.id}`, mobile: true },
  {
    name: 'Engineer return inspection (BR-12)', role: 'ENGINEER', list: '/engineer/returns?kind=BR12_INSPECTION&page_size=1',
    to: (r) => `/jobs/returns/inspect/${r.case_id}/${r.target_id}`, mobile: true,
  },
  {
    name: 'Engineer supplier opinion (BR-13)', role: 'ENGINEER', list: '/engineer/returns?kind=BR13_OPINION&page_size=1',
    to: (r) => `/jobs/returns/opinion/${r.case_id}/${r.target_id}`, mobile: true,
  },
];

test.describe('detail screens with demo data', () => {
  for (const c of CASES) {
    test(`${c.name} renders`, async ({ page }) => {
      const row = await firstRow(page.request, c.role, c.list);
      test.skip(!row, `no rows from GET ${c.list} as ${c.role} on this database`);
      const errors = await openAs(page, c.role, c.to(row!));
      await expectHealthy(page, errors, { mobile: c.mobile });
    });
  }
});
