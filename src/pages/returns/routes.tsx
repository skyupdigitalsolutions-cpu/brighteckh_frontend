// BR-12 customer returns / RMA routes (kit build, no Figma frames). Mounted in App.tsx:
//   /s/returns(/:id)   Sales: register, communications, evidence, advance-replacement request, cancel
//   /p/returns(/:id)   Purchase: authorise (configured role, maker-checker), receive, photo + verify, dispose, replacement
//                      outward, repair link, close — under the Returns pill (sub-tab "Customer returns (RMA)")
//   /f/returns(/:id)   Finance: sales-return credit note + customer refund from the case
import { Route } from 'react-router-dom';
import { ReturnDetailPage } from './ReturnDetailPage';
import { ReturnsListPage } from './ReturnsListPage';

export const SalesReturnRoutes = (
  <Route path="returns">
    <Route index element={<ReturnsListPage role="SALES" />} />
    <Route path=":id" element={<ReturnDetailPage role="SALES" />} />
  </Route>
);
export const FinanceReturnRoutes = (
  <Route path="returns">
    <Route index element={<ReturnsListPage role="FINANCE" />} />
    <Route path=":id" element={<ReturnDetailPage role="FINANCE" />} />
  </Route>
);
/** Purchase: index + :id here; the BR-13 "supplier" sub-tree is added by supplier-returns/routes.tsx in the same <Route path="returns">. */
export const PurchaseReturnIndex = <Route index element={<ReturnsListPage role="PURCHASE" />} />;
export const PurchaseReturnDetail = <Route path=":id" element={<ReturnDetailPage role="PURCHASE" />} />;
