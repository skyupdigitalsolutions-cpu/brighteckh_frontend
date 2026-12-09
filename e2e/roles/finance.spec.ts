// Finance: every top-nav pill + the Supplier AP sub-tabs (BR-13).
import { roleSmoke } from '../role-smoke';

roleSmoke('FINANCE', [
  { path: '/f/supplier-ap/invoices', label: 'Supplier AP · Supplier invoices' },
  { path: '/f/supplier-ap/returns', label: 'Supplier AP · Supplier returns' },
  { path: '/f/repair-invoices/register', label: 'Repair invoices · Invoice register (BR-08)' },
  { path: '/f/warranty/credit-requests', label: 'Warranty · Credit-note requests (BR-09)' },
]);
