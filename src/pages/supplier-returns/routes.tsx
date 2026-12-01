// BR-13 supplier returns & AP routes (kit build, no Figma frames). Mounted in App.tsx:
//   /p/returns/supplier(/:id)       Purchase — inside the Returns pill (sub-tab "Supplier returns")
//   /f/supplier-ap                  Finance — AP requests inbox (post vendor credits / supplier refunds)
//   /f/supplier-ap/invoices         Finance — original supplier invoices
//   /f/supplier-ap/returns(/:id)    Finance — supplier return cases (read + register the original invoice of the case PO)
import { Route } from 'react-router-dom';
import { ApRequestsPage, SupplierInvoicesPage } from './FinanceApPages';
import { SupplierReturnDetailPage } from './SupplierReturnDetailPage';
import { SupplierReturnsListPage } from './SupplierReturnsListPage';

export const PurchaseSupplierReturnRoutes = (
  <Route path="supplier">
    <Route index element={<SupplierReturnsListPage role="PURCHASE" />} />
    <Route path=":id" element={<SupplierReturnDetailPage role="PURCHASE" />} />
  </Route>
);
export const FinanceSupplierApRoutes = (
  <Route path="supplier-ap">
    <Route index element={<ApRequestsPage />} />
    <Route path="invoices" element={<SupplierInvoicesPage />} />
    <Route path="returns" element={<SupplierReturnsListPage role="FINANCE" />} />
    <Route path="returns/:id" element={<SupplierReturnDetailPage role="FINANCE" />} />
  </Route>
);
