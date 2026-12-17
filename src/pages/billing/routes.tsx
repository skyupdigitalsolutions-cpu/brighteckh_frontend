// BR-08 billing routes (kit build, no Figma frames). Mounted in App.tsx:
//   /p/dispatch                         Purchase: released jobs -> create batch          (Dispatch pill)
//   /p/dispatch/batches                 Purchase: batch register
//   /p/dispatch/:batchId                Purchase: batch detail (dispatch + DC, POD)
//   /p/dispatch/:batchId/challan        old link -> /print/dispatch-challan/:batchId (shell-free print view)
//   /f/repair-invoices                  Finance: to invoice (dispatched batches)           (Repair invoices pill)
//   /f/repair-invoices/register         Finance: invoice register (repair + product)
//   /f/repair-invoices/new/:batchId     Finance: preview + issue
//   /f/repair-invoices/:invoiceId       Finance: invoice detail (payment, credit note)
//   /f/repair-invoices/:invoiceId/print old link -> /print/invoice/:invoiceId
//   /f/receipts(/:receiptId)            Finance: receipts + allocations                    (Receipts pill)
//   /f/credit-notes/:creditNoteId       Finance: credit note
import { Navigate, Route, useParams } from 'react-router-dom';
import { printHref } from '../../print/href';
import { BatchDetailPage } from './BatchDetailPage';
import { CreditNotePage } from './CreditNotePage';
import { DispatchBatchesPage, DispatchReadyPage } from './DispatchPages';
import { ReceiptDetailPage, ReceiptsListPage } from './ReceiptPages';
import { RepairInvoiceDetailPage } from './RepairInvoiceDetailPage';
import { InvoiceRegisterPage, RepairInvoiceQueuePage } from './RepairInvoiceListPages';
import { RepairInvoicePreviewPage } from './RepairInvoicePreviewPage';

export const PurchaseDispatchRoutes = (
  <Route path="dispatch">
    <Route index element={<DispatchReadyPage />} />
    <Route path="batches" element={<DispatchBatchesPage />} />
    <Route path=":batchId" element={<BatchDetailPage />} />
    <Route path=":batchId/challan" element={<ChallanRedirect />} />
  </Route>
);

export const FinanceBillingRoutes = (
  <>
    <Route path="repair-invoices">
      <Route index element={<RepairInvoiceQueuePage />} />
      <Route path="register" element={<InvoiceRegisterPage />} />
      <Route path="new/:batchId" element={<RepairInvoicePreviewPage />} />
      <Route path=":invoiceId" element={<RepairInvoiceDetailPage />} />
      <Route path=":invoiceId/print" element={<InvoicePrintRedirect />} />
    </Route>
    <Route path="receipts">
      <Route index element={<ReceiptsListPage />} />
      <Route path=":receiptId" element={<ReceiptDetailPage />} />
    </Route>
    <Route path="credit-notes/:creditNoteId" element={<CreditNotePage />} />
  </>
);

// Old in-shell print links (bookmarks, other screens) now open the shell-free print views.
function ChallanRedirect() {
  const { batchId = '' } = useParams();
  return <Navigate to={printHref.dispatchChallan(batchId)} replace />;
}
function InvoicePrintRedirect() {
  const { invoiceId = '' } = useParams();
  return <Navigate to={printHref.invoice(invoiceId)} replace />;
}
