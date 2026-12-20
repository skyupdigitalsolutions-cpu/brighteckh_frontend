// Printable documents, mounted at /print in App.tsx OUTSIDE DesktopShell (signed-in only; the API enforces who may read
// each document). Every view renders src/print/PrintableDocument.tsx.
//   /print/dispatch-challan/:batchId     Delivery challan, job work (BR-08 DC)
//   /print/sales-challan/:outwardId      Delivery challan, product sale (BR-11 SOUT)
//   /print/invoice/:invoiceId            Tax invoice / cash bill, repair + product (3 copies)
//   /print/repair-quote/:quoteId?rev=    Repair quotation (BR-04; default latest revision)
//   /print/product-quote/:quoteId?rev=   Product quotation (BR-11 SQ; default latest revision)
//   /print/purchase-order/:poId          Purchase order (BR-06)
//   /print/grn/:grnId                    Goods receipt note (Stores)
//   /print/credit-note/:creditNoteId     Credit note (BR-08)
//   /print/receipt/:receiptId            Payment receipt (BR-08)
import { Route } from 'react-router-dom';
import {
  CreditNotePrint, DispatchChallanPrint, VendorChallanPrint, GrnPrint, InvoicePrint, PaymentReceiptPrint, ProductQuotePrint, PurchaseOrderPrint,
  RepairQuotePrint, SalesChallanPrint,
} from './PrintPages';


export const PrintRoutes = (
  <>
    <Route path="dispatch-challan/:batchId" element={<DispatchChallanPrint />} />
    <Route path="vendor-challan/:id" element={<VendorChallanPrint />} />
    <Route path="sales-challan/:outwardId" element={<SalesChallanPrint />} />
    <Route path="invoice/:invoiceId" element={<InvoicePrint />} />
    <Route path="repair-quote/:quoteId" element={<RepairQuotePrint />} />
    <Route path="product-quote/:quoteId" element={<ProductQuotePrint />} />
    <Route path="purchase-order/:poId" element={<PurchaseOrderPrint />} />
    <Route path="grn/:grnId" element={<GrnPrint />} />
    <Route path="credit-note/:creditNoteId" element={<CreditNotePrint />} />
    <Route path="receipt/:receiptId" element={<PaymentReceiptPrint />} />
  </>
);
