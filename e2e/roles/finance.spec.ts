// Finance: every top-nav pill + the Supplier AP sub-tabs (BR-13).
import { roleSmoke } from '../role-smoke';

roleSmoke('FINANCE', [
  { path: '/f/supplier-ap/invoices', label: 'Supplier AP · Supplier invoices' },
  { path: '/f/supplier-ap/returns', label: 'Supplier AP · Supplier returns' },
]);
