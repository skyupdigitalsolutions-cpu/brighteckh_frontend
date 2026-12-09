// BR-09 warranty / support-case routes (kit build). Mounted in App.tsx:
//   /s/warranty(/:caseId)                   Sales: register, messages, evidence, feedback
//   /p/warranty(/:caseId)                   Purchase: match, review, link returned units, hold / cancel / close (+ configured approvals)
//   /f/warranty(/:caseId)                   Finance: cases (+ configured approvals)
//   /f/warranty/credit-requests             Finance: credit-note request queue
//   /jobs/warranty(/:caseId/:jobId)         Engineer (mobile): assessment worklist + assessment
import { Route } from 'react-router-dom';
import { CreditRequestsPage } from './CreditRequestsPage';
import { SupportDetailPage } from './SupportDetailPage';
import { SupportListPage } from './SupportListPage';

export const SalesWarrantyRoutes = (
  <Route path="warranty">
    <Route index element={<SupportListPage role="SALES" />} />
    <Route path=":caseId" element={<SupportDetailPage />} />
  </Route>
);
export const PurchaseWarrantyRoutes = (
  <Route path="warranty">
    <Route index element={<SupportListPage role="PURCHASE" />} />
    <Route path=":caseId" element={<SupportDetailPage />} />
  </Route>
);
export const FinanceWarrantyRoutes = (
  <Route path="warranty">
    <Route index element={<SupportListPage role="FINANCE" />} />
    <Route path="credit-requests" element={<CreditRequestsPage />} />
    <Route path=":caseId" element={<SupportDetailPage />} />
  </Route>
);
