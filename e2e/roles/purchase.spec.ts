// Purchase: every top-nav pill + the Returns sub-tab (BR-13 supplier returns) and Sales & Supply sub-tabs.
import { roleSmoke } from '../role-smoke';

roleSmoke('PURCHASE', [
  { path: '/p/returns/supplier', label: 'Returns · Supplier returns (BR-13)' },
  { path: '/p/dispatch/batches', label: 'Dispatch · Batches (BR-08)' },
  { path: '/p/supply/orders', label: 'Sales & Supply · Orders' },
  { path: '/p/supply/outwards', label: 'Sales & Supply · Outwards' },
]);
