// Status badge tones, copied from the Figma "Badge catalogue · API status enums" (01 · Components, node 3:22).
// The same enum value can carry different tones in different domains (e.g. ACCEPTED is Progress as a
// job status but Success as an assignment response), so tones are looked up per domain.
import type { S } from '../api/types';

export type Tone = 'neutral' | 'progress' | 'success' | 'blocked';
type Map<T extends string> = Record<T, Tone>;

const job: Map<S<'JobDetail'>['status']> = {
  JOB_CREATED: 'neutral', AWAITING_ASSIGNMENT: 'neutral', ASSIGNED: 'progress', ACCEPTED: 'progress',
  INSPECTION: 'progress', ON_HOLD: 'blocked', CANCELLED: 'blocked', CLOSED: 'success', OUTSOURCED: 'progress',
};
const assignment: Map<S<'JobAssignmentsRow'>['response']> = {
  PENDING: 'neutral', ACCEPTED: 'success', DECLINED: 'blocked', REASSIGNED: 'neutral',
};
const route: Map<S<'JobDetail'>['route']> = { IN_HOUSE: 'neutral', EXTERNAL: 'neutral', ONSITE_LINKED: 'neutral' };
const session: Map<S<'Br03InspectionSessionsRow'>['status']> = {
  ACTIVE: 'progress', PAUSED: 'neutral', COMPLETED: 'success', INTERRUPTED: 'blocked',
};
const inspectionReport: Map<S<'InspectionReportDetail'>['status']> = {
  DRAFT: 'neutral', SUBMITTED: 'progress', RETURNED: 'blocked', ACCEPTED: 'success', AMENDMENT_REQUIRED: 'blocked',
};
const reportVersion: Map<S<'Br03InspectionReportVersionsRow'>['version_status']> = {
  SUBMITTED: 'progress', ACCEPTED: 'success', RETURNED: 'blocked', SUPERSEDED: 'neutral',
};
const outcome: Map<S<'SubmitInspectionVersionDto'>['outcome']> = {
  REPAIR_REQUIRED: 'progress', NO_FAULT_FOUND: 'success', NOT_REPAIRABLE: 'blocked',
  EXTERNAL_REPAIR_REQUIRED: 'progress', FURTHER_INSPECTION_REQUIRED: 'neutral',
};
const materialRequest: Map<S<'Br03MaterialRequestsRow'>['status']> = {
  DRAFT: 'neutral', SUBMITTED: 'progress', PROCESSING: 'progress', RETURNED: 'blocked',
  CHANGE_REQUESTED: 'blocked', WITHDRAWN: 'neutral', CLOSED: 'success',
};
const changeRequest: Map<S<'Br03MaterialChangeRequestsRow'>['review_status']> = {
  PENDING: 'progress', ACCEPTED: 'success', REJECTED: 'blocked',
};
const itemStatus: Map<S<'FdnItemMasterRow'>['status']> = {
  DRAFT: 'neutral', UNDER_REVIEW: 'progress', APPROVED: 'success', ACTIVE: 'success',
  ON_HOLD: 'blocked', INACTIVE: 'neutral', SUPERSEDED: 'neutral',
};
const repairReport: Map<S<'RepairReportDetail'>['status']> = { DRAFT: 'neutral', SUBMITTED: 'success' };
const testResult: Map<NonNullable<S<'Br07TestRunsRow'>['result']>> = { PASS: 'success', FAIL: 'blocked' };
const issue: Map<S<'Br07MaterialIssuesRow'>['issue_status']> = { PENDING_POST: 'neutral', ISSUED: 'progress', ACKNOWLEDGED: 'success' };
const slaState: Map<S<'SlaInstancesRow'>['state']> = { OPEN: 'progress', MET: 'success', BREACHED: 'blocked', PAUSED: 'neutral' };
const materialReturn: Map<S<'Br07MaterialReturnsRow'>['return_status']> = { REQUESTED: 'progress', VERIFIED: 'success', REJECTED: 'blocked' };
const consumption: Map<S<'Br07MaterialConsumptionsRow'>['consumption_status']> = { PENDING_POST: 'neutral', POSTED: 'success' };
const reviewDecision: Map<S<'Br07TestFailureReviewsRow'>['decision']> = { CONTINUE: 'progress', STOP: 'blocked' };

// ---- Purchase desktop (BR-02 intake + BR-04 sourcing/quote) — same catalogue, rows 3:97, 3:118, 3:220,
// 3:241, 3:253, 11:461, 11:512, 11:530, 11:548.
const receipt: Map<S<'InwardReceiptDetail'>['receipt_status']> = {
  REGISTERED: 'neutral', VERIFYING: 'progress', VERIFIED: 'success', ON_HOLD: 'blocked', REJECTED: 'blocked', CLOSED: 'neutral',
};
const unitVerification: Map<S<'InwardEquipmentUnitsRow'>['verification_status']> = {
  PENDING: 'neutral', VERIFIED: 'success', ON_HOLD: 'blocked', REJECTED: 'blocked',
};
const dcException: Map<S<'InwardReceiptDetail'>['dc_exception_status']> = {
  NONE: 'neutral', PENDING: 'progress', RESOLVED: 'success', REJECTED: 'blocked',
};
const rfq: Map<S<'Br04RfqsRow'>['rfq_status']> = {
  DRAFT: 'neutral', SENT: 'progress', OFFERS_RECEIVED: 'progress', COMPARED: 'success', CANCELLED: 'blocked', EXPIRED: 'blocked',
};
const offerTechnical: Map<S<'Br04SupplierOfferLinesRow'>['technical_status']> = {
  PENDING: 'neutral', COMPLIANT: 'success', NONCOMPLIANT: 'blocked',
};
const quote: Map<S<'Br04CustomerQuoteRevisionsRow'>['quote_status']> = {
  DRAFT: 'neutral', RELEASED_TO_SALES: 'progress', SENT: 'progress', ACCEPTED: 'success', REJECTED: 'blocked',
  EXPIRED: 'blocked', SUPERSEDED: 'neutral',
};
const shortage: Map<S<'Br04ShortageSourcesRow'>['shortage_status']> = {
  OPEN: 'blocked', IN_RFQ: 'progress', PRICE_AVAILABLE: 'success', UNAVAILABLE: 'blocked', CLOSED: 'neutral',
};
const invite: Map<S<'Br04RfqSupplierInvitesRow'>['invitation_status']> = {
  INVITED: 'neutral', SENT: 'progress', RESPONDED: 'success', DECLINED: 'blocked', NO_RESPONSE: 'blocked',
};
const offer: Map<S<'OfferRecorded'>['status']> = {
  RECEIVED: 'success', EXPIRED: 'blocked', REVALIDATION_REQUIRED: 'blocked', WITHDRAWN: 'neutral',
};

// ---- BR-06 supplier PO + GRN. PO tones as already drawn on the Purchase PO tab (D·P9); GRN status is the server-derived
// StoresGrnRow.grn_status (OPEN neutral / PARTIAL progress / POSTED success, as drawn on GL0 177:139959).
const purchaseOrder: Map<S<'PurchaseOrderDetail'>['po_status']> = {
  DRAFT: 'neutral', RELEASED: 'progress', ACKNOWLEDGED: 'progress', SHIPPED: 'progress', RECEIVED: 'success', CLOSED: 'success', CANCELLED: 'blocked',
};
const grn: Map<S<'StoresGrnRow'>['grn_status']> = { OPEN: 'neutral', PARTIAL: 'progress', POSTED: 'success' };

// ---- BR-10 MIS. No Figma badge catalogue rows exist for these enums; tones follow the catalogue's semantics
// (neutral = not started / inert, progress = moving, success = done, blocked = needs action / stopped).
// INACTIVE binding / grant = created, awaiting activation or approval -> progress.
const br10Status: Map<S<'Br10ReportGrantsRow'>['status']> = { INACTIVE: 'progress', ACTIVE: 'success', REVOKED: 'blocked' };
const kpiStatus: Map<S<'ReportResponse'>['kpi_status']> = { DRAFT: 'neutral', VALIDATED: 'success' };

// ---- BR-11 Sales & Supply. No catalogue rows were added for these enums (Badge catalogue 3:22 unchanged), so tones follow
// the badges drawn in the BR-11 frames (e.g. PQ0 238:41630 stage column: TO PRICE neutral, ISSUED / WITH CUSTOMER progress,
// ACCEPTED / PART ACCEPTED success, REJECTED / CANCELLED blocked; PO2 243:49148 reservation CONFIRMED success, FAILED
// blocked, authorisation VERIFIED success; POUT1 246:51277 line PICKED progress; FI0 247:51290 READY progress, WAITING neutral).
const supplyEnquiry: Map<S<'EnquiryDetail'>['status']> = { RECEIVED: 'progress', QUOTED: 'success', CANCELLED: 'blocked' };
const supplyQuoteStage: Map<S<'SupplyQuoteRow'>['stage']> = {
  TO_PRICE: 'neutral', ISSUED: 'progress', WITH_CUSTOMER: 'progress', ACCEPTED: 'success', PART_ACCEPTED: 'success',
  REJECTED: 'blocked', CANCELLED: 'blocked',
};
// 053 buy-to-order sourcing stage (GET /sales-sourcing/enquiries)
const supplySourcingStage: Map<S<'SourcingEnquiryRow'>['stage']> = {
  NEW_PARTS: 'neutral', TO_SEND: 'neutral', AWAITING_QUOTES: 'progress', READY_TO_PRICE: 'neutral', PRICING: 'progress', QUOTED: 'success',
  CANCELLED: 'blocked',
};
const supplyRevision: Map<S<'QuoteRevisionDetail'>['revision_status']> = { DRAFT: 'neutral', ISSUED: 'progress', CANCELLED: 'blocked' };
const supplyResponse: Map<S<'Br11CustomerQuoteResponsesRow'>['response_kind']> = {
  ENQUIRY: 'neutral', NEGOTIATING: 'progress', ACCEPTED: 'success', PART_ACCEPTED: 'success', REJECTED: 'blocked', NO_RESPONSE: 'neutral',
};
const supplyOrder: Map<S<'SalesOrderDetail'>['status']> = {
  DRAFT: 'neutral', VERIFIED: 'progress', PART_DELIVERED: 'progress', DELIVERED: 'success', CLOSED: 'success', CANCELLED: 'blocked',
};
const supplyAuthorisation: Map<S<'Br11OrderAuthorisationEventsRow'>['verified_status']> = { PENDING: 'neutral', VERIFIED: 'success', REJECTED: 'blocked' };
const supplyReservation: Map<S<'Br11InventoryReservationRequestsRow'>['state']> = {
  REQUESTED: 'progress', CONFIRMED: 'success', FAILED: 'blocked', RELEASED: 'neutral', CONSUMED: 'neutral',
};
const supplyChange: Map<S<'Br11SalesChangeRequestsRow'>['decision']> = { PENDING: 'progress', APPROVED: 'success', REJECTED: 'blocked' };
const supplyOutward: Map<S<'OutwardDetail'>['status']> = { DRAFT: 'neutral', DISPATCHED: 'progress', CANCELLED: 'blocked' };
const supplyOutwardLine: Map<S<'OutwardLineDetail'>['status']> = { DRAFT: 'neutral', PICKED: 'progress', DISPATCHED: 'progress', DELIVERED: 'success' };
const supplyDelivery: Map<S<'Br11DeliveryEvidenceRow'>['delivery_status']> = { DELIVERED: 'success', FAILED: 'blocked', DAMAGED: 'blocked' };
const invoiceReadiness: Map<S<'InvoiceQueueRow'>['readiness']> = { READY: 'progress', WAITING: 'neutral', BLOCKED: 'blocked' };
const invoiceStatus: Map<S<'InvoiceDetail'>['invoice_status']> = { ISSUED: 'progress', PARTIALLY_PAID: 'progress', PAID: 'success', CANCELLED: 'blocked' };
// Purchase Stock pill (Figma D·I1 177:105342 / D·I2 177:105406): movement badge, journal status, location-role chips.
const stockMovement: Map<S<'StockJournalRow'>['movement_type']> = {
  RECEIPT: 'success', ISSUE: 'progress', CONSUME: 'neutral', RETURN: 'neutral', SUPPLIER_RETURN: 'neutral', TRANSFER: 'progress', ADJUST: 'neutral',
};
const journalStatus: Map<S<'StockJournalRow'>['status']> = { POSTED: 'success', REVERSED: 'blocked' };
const locationRole: Map<S<'StockBalance'>['role']> = {
  MAIN_STORE: 'success', ENGINEER_HELD: 'progress', QUARANTINE: 'blocked', IN_TRANSIT: 'progress', RETURNED: 'neutral', CONSUMED: 'neutral',
  SUPPLIER_RETURN: 'neutral',
};
// Stores quarantine (Figma SQ0 177:140016): HELD and REJECTED are both drawn as the red "blocked" badge.
const quarantineHold: Map<S<'StoresQuarantineRow'>['hold_type']> = { HELD: 'blocked', REJECTED: 'blocked' };

// ---- BR-12 customer returns / RMA + BR-13 supplier returns & AP. No Figma frames or catalogue rows exist; tones follow the
// catalogue semantics (neutral = not started / inert, progress = moving, success = done, blocked = needs action / stopped).
const returnCase: Map<S<'ReturnCaseDetail'>['status']> = {
  REGISTERED: 'progress', ON_HOLD: 'blocked', AUTHORISED: 'progress', REJECTED: 'blocked', CANCELLED: 'neutral', CLOSED: 'success',
};
const returnLine: Map<S<'ReturnLineView'>['status']> = { REQUESTED: 'neutral', AUTHORISED: 'progress', REJECTED: 'blocked', CANCELLED: 'neutral' };
const returnReceipt: Map<S<'ReceiptView'>['status']> = { RECEIVED: 'progress', VERIFIED: 'success' };
const returnReceiptLine: Map<S<'ReceiptLineView'>['status']> = { PENDING_VERIFICATION: 'progress', QUARANTINED: 'blocked' };
const replacementOutward: Map<S<'Br11ReplacementOutwardsRow'>['status']> = { DRAFT: 'neutral', DISPATCHED: 'progress', DELIVERED: 'success' };
const approval: Map<S<'Br12CustodyExceptionsRow'>['status']> = { PENDING: 'progress', APPROVED: 'success', REJECTED: 'blocked' };
const supplierReturn: Map<S<'SupplierReturnDetail'>['status']> = {
  REGISTERED: 'progress', ON_HOLD: 'blocked', AUTHORISED: 'progress', REJECTED: 'blocked', CANCELLED: 'neutral', CLOSED: 'success',
};
const supplierReturnLine: Map<S<'SupplierReturnLineView'>['status']> = {
  REQUESTED: 'neutral', AUTHORISED: 'progress', SHIPPED: 'success', REJECTED: 'blocked', CANCELLED: 'neutral',
};
const supplierOutward: Map<S<'SupplierOutwardView'>['status']> = { DRAFT: 'neutral', HANDED_OVER: 'success', CANCELLED: 'blocked' };
const supplierAck: Map<S<'SupplierReturnLineView'>['ack_status']> = { NONE: 'neutral', PARTIAL: 'progress', FULL: 'success' };
const supplierDispute: Map<S<'Br13DisputesRow'>['status']> = { OPEN: 'blocked', RESOLVED: 'success' };
const supplierAp: Map<S<'SupplierApInboxRow'>['status']> = { REQUESTED: 'progress', POSTED: 'success' };

// BR-08 dispatch batch stage (derived by GET /dispatch-batches) + BR-09 support cases (kit build, 9 Dec 2026).
const dispatchStage: Record<'DRAFT' | 'DISPATCHED' | 'DELIVERED', Tone> = { DRAFT: 'neutral', DISPATCHED: 'progress', DELIVERED: 'success' };
const supportCase: Map<S<'CaseDetail'>['case_status']> = {
  REGISTERED: 'neutral', UNDER_REVIEW: 'progress', DECIDED: 'progress', ON_HOLD: 'blocked', CANCELLED: 'blocked', CLOSED: 'success',
};
const warranty: Map<S<'CaseDetail'>['warranty_status']> = { IN_WARRANTY: 'success', OUT_OF_WARRANTY: 'blocked', UNKNOWN: 'neutral' };
const cnRequest: Map<S<'Br09CreditNoteRequestsRow'>['request_status']> = { REQUESTED: 'progress', FULFILLED: 'success', DECLINED: 'blocked' };

export const TONES = {
  job, assignment, route, session, inspectionReport, reportVersion, outcome, materialRequest, changeRequest,
  itemStatus, repairReport, testResult, issue, slaState, reviewDecision, materialReturn, consumption,
  receipt, unitVerification, dcException, rfq, offerTechnical, quote, shortage, invite, offer, purchaseOrder, grn, br10Status, kpiStatus,
  supplyEnquiry, supplyQuoteStage, supplySourcingStage, supplyRevision, supplyResponse, supplyOrder, supplyAuthorisation, supplyReservation, supplyChange,
  supplyOutward, supplyOutwardLine, supplyDelivery, invoiceReadiness, invoiceStatus, stockMovement, journalStatus, locationRole,
  quarantineHold, returnCase, returnLine, returnReceipt, returnReceiptLine, replacementOutward, approval, supplierReturn,
  supplierReturnLine, supplierOutward, supplierAck, supplierDispute, supplierAp, dispatchStage, supportCase, warranty, cnRequest,
} as const;
export type ToneDomain = keyof typeof TONES;

export function toneOf(domain: ToneDomain, value: string): Tone {
  return (TONES[domain] as Record<string, Tone>)[value] ?? 'neutral';
}
