// Links to the shell-free print views (routes: src/print/routes.tsx).
export const printHref = {
  dispatchChallan: (batchId: string) => `/print/dispatch-challan/${batchId}`,
  vendorChallan: (outsourcingId: string) => `/print/vendor-challan/${outsourcingId}`,
  salesChallan: (outwardId: string) => `/print/sales-challan/${outwardId}`,
  invoice: (invoiceId: string) => `/print/invoice/${invoiceId}`,
  repairQuote: (quoteId: string, revisionId?: string) => `/print/repair-quote/${quoteId}${revisionId ? `?rev=${revisionId}` : ''}`,
  productQuote: (quoteId: string, revisionId?: string) => `/print/product-quote/${quoteId}${revisionId ? `?rev=${revisionId}` : ''}`,
  purchaseOrder: (poId: string) => `/print/purchase-order/${poId}`,
  grn: (grnId: string) => `/print/grn/${grnId}`,
  creditNote: (id: string) => `/print/credit-note/${id}`,
  receipt: (id: string) => `/print/receipt/${id}`,
};
