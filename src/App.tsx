import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NAV_COUNTS_KEY } from './api/notifications';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { PrintRoutes } from './print/routes';
import { apiStatus } from './api/http';
import { AuthProvider, RequireAuth, useMe } from './auth/AuthProvider';
import { homeFor } from './auth/access';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { LoginPage } from './pages/LoginPage';
import { DesktopShell, NotBuiltPage, RoleGate } from './layout/DesktopShell';
import { ErrorBoundary } from './layout/ErrorBoundary';
import { JobWorkspace, JobWorkspaceIndex } from './pages/purchase/job/JobWorkspace';
import { InspectionTab } from './pages/purchase/jobtabs/InspectionTab';
import { MaterialTab } from './pages/purchase/jobtabs/MaterialTab';
import { AuthorisationTab } from './pages/purchase/jobtabs/AuthorisationTab';
import { PurchaseOrderTab } from './pages/purchase/jobtabs/PurchaseOrderTab';
import { RepairTestTab } from './pages/purchase/jobtabs/RepairTestTab';
import { OverviewRoutes } from './pages/purchase/overview/routes';
import { InwardRegisterRoutes } from './pages/purchase/inward/register/routes';
import { JinDetailRoutes } from './pages/purchase/inward/detail/routes';
import { JobsListRoutes } from './pages/purchase/jobs/routes';
import { OutsourcedJobsPage } from './pages/purchase/outsourcing/OutsourcedJobsPage';
import { RequestsRoutes } from './pages/purchase/requests/routes';
import { OrdersRoutes } from './pages/purchase/orders/routes';
import { StockRoutes } from './pages/purchase/stock/routes';
import { AdminMasterDataRoutes, FinanceMasterDataRoutes, SalesMasterDataRoutes } from './pages/masters/routes';
import { JobOverviewTab } from './pages/purchase/jobs/JobOverviewTab';
import { JobSourcingTab } from './pages/purchase/sourcing/JobSourcingTab';
import { SourcingRoutes } from './pages/purchase/sourcing/routes';
import { RfqRoutes } from './pages/purchase/sourcing/rfq-routes';
import { JobQuoteTab } from './pages/purchase/quotes/JobQuoteTab';
import { QuotesRoutes } from './pages/purchase/quotes/routes';
import { SalesRoutes } from './pages/sales/routes';
import { StoresRoutes } from './pages/stores/routes';
import { AdminRoutes, ManagementRoutes } from './pages/mis/routes';
import { ManagementDeskRoutes } from './pages/management/routes';
import { PurchaseQuoteRoutes, SalesEnquiryQuoteRoutes } from './pages/supply/quote/routes';
import { PurchaseOrderRoutes, SalesOrderRoutes } from './pages/supply/order/routes';
import { FinanceInvoiceRoutes, PurchaseOutwardRoutes } from './pages/supply/outward/routes';
import { AdminSalesPolicyRoutes, FinanceAdvanceRoutes } from './pages/supply/finance-admin/routes';
import { AdminSettingsRoutes } from './pages/admin-settings/SettingsLayout';
import { FinanceReturnRoutes, PurchaseReturnDetail, PurchaseReturnIndex, SalesReturnRoutes } from './pages/returns/routes';
import { FinanceSupplierApRoutes, PurchaseSupplierReturnRoutes } from './pages/supplier-returns/routes';
import { MyJobsPage } from './pages/engineer/MyJobsPage';
import { JobDetailPage } from './pages/engineer/JobDetailPage';
import { InspectPage } from './pages/engineer/InspectPage';
import { InspectionReportPage } from './pages/engineer/InspectionReportPage';
import { MaterialRequestPage } from './pages/engineer/MaterialRequestPage';
import { RepairMaterialPage } from './pages/engineer/RepairMaterialPage';
import { RepairTimerPage } from './pages/engineer/RepairTimerPage';
import { RepairReportPage } from './pages/engineer/RepairReportPage';
import { TestPage } from './pages/engineer/TestPage';
import { HandoffPage } from './pages/engineer/HandoffPage';
import { ReturnsWorklistPage } from './pages/engineer/returns/ReturnsWorklistPage';
import { InspectReturnPage, SupplierOpinionPage } from './pages/engineer/returns/ReturnActionPages';
// BR-08 dispatch / repair invoicing / receipts + BR-09 warranty (kit build, 9 Dec 2026).
import { FinanceBillingRoutes, PurchaseDispatchRoutes } from './pages/billing/routes';
import { FinanceWarrantyRoutes, PurchaseWarrantyRoutes, SalesWarrantyRoutes } from './pages/support/routes';
import { WarrantyAssessmentPage, WarrantyWorklistPage } from './pages/engineer/warranty/WarrantyPages';
import { EngineerShell } from './pages/engineer/shell/EngineerShell';
import { EngineerAccountPage, EngineerAlertsPage } from './pages/engineer/shell/EngineerTabPages';
import { ACTIVE_SESSIONS_KEY } from './pages/engineer/shell/activeSessions';

// Any successful save may add or clear pending work: refresh the nav badges + bell straight away (P4: badges update live,
// not only on the 30 s poll).
const queryClient: QueryClient = new QueryClient({
  mutationCache: new MutationCache({
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: NAV_COUNTS_KEY });
      // Engineer running timer: a session start / pause / resume / stop shows in the top bar at once.
      void queryClient.invalidateQueries({ queryKey: ACTIVE_SESSIONS_KEY });
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      // 4xx are answers, not blips — don't hammer the API with retries for them.
      retry: (n, e) => { const s = apiStatus(e); return !(s && s >= 400 && s < 500) && n < 2; },
    },
    mutations: { retry: false },
  },
});

function Home() {
  const me = useMe();
  return <Navigate to={homeFor(me.role)} replace />;
}

export function App() {
  return (
    <ErrorBoundary variant="app">
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {/* Any role: forced after an admin password reset (RequireAuth redirects here), or from the user menu. */}
            <Route path="/change-password" element={<RequireAuth><ChangePasswordPage /></RequireAuth>} />
            <Route path="/" element={<RequireAuth><Home /></RequireAuth>} />
            {/* Printable documents: document only, no app shell (src/print/routes.tsx). */}
            <Route path="/print" element={<RequireAuth><Outlet /></RequireAuth>}>{PrintRoutes}</Route>

            {/* Engineer — mobile-first BR-03 + BR-07 flow */}
            <Route path="/jobs" element={<RequireAuth><RoleGate roles={['ENGINEER']} /></RequireAuth>}>
              {/* Engineer shell: running timer bar (top) + tab bar (bottom), mounted once for every /jobs screen. */}
              <Route element={<EngineerShell />}>
                <Route index element={<MyJobsPage />} />
                {/* BR-12 inspection + BR-13 engineer opinion (no Figma frames; kit build). Static paths win over :jobId. */}
                <Route path="returns" element={<ReturnsWorklistPage />} />
                <Route path="returns/inspect/:caseId/:lineId" element={<InspectReturnPage />} />
                <Route path="returns/opinion/:caseId/:lineId" element={<SupplierOpinionPage />} />
                {/* BR-09 warranty technical assessment (kit build). */}
                <Route path="warranty" element={<WarrantyWorklistPage />} />
                <Route path="warranty/:caseId/:jobId" element={<WarrantyAssessmentPage />} />
                <Route path=":jobId" element={<JobDetailPage />} />
                <Route path=":jobId/inspect" element={<InspectPage />} />
                <Route path=":jobId/report" element={<InspectionReportPage />} />
                <Route path=":jobId/material" element={<MaterialRequestPage />} />
                <Route path=":jobId/repair/material" element={<RepairMaterialPage />} />
                <Route path=":jobId/repair/timer" element={<RepairTimerPage />} />
                <Route path=":jobId/repair/report" element={<RepairReportPage />} />
                <Route path=":jobId/repair/test" element={<TestPage />} />
                <Route path=":jobId/repair/handoff" element={<HandoffPage />} />
                <Route path="alerts" element={<EngineerAlertsPage />} />
                <Route path="account" element={<EngineerAccountPage />} />
              </Route>
            </Route>

            {/* Purchase — desktop shell. Placeholders are replaced by the screen groups' <…Routes>. */}
            <Route path="/p" element={<RequireAuth><RoleGate roles={['PURCHASE']} /></RequireAuth>}>
              <Route element={<DesktopShell />}>
                {OverviewRoutes}
                <Route path="inward">
                  {InwardRegisterRoutes}
                  {JinDetailRoutes}
                </Route>
                <Route path="jobs">{JobsListRoutes}</Route>
                <Route path="jobs/:jobId" element={<JobWorkspace />}>
                  <Route index element={<JobWorkspaceIndex />} />
                  <Route path="overview" element={<JobOverviewTab />} />
                  <Route path="sourcing" element={<JobSourcingTab />} />
                  <Route path="quote" element={<JobQuoteTab />} />
                  <Route path="inspection" element={<InspectionTab />} />
                  <Route path="material" element={<MaterialTab />} />
                  <Route path="authorisation" element={<AuthorisationTab />} />
                  <Route path="purchase-order" element={<PurchaseOrderTab />} />
                  <Route path="repair-test" element={<RepairTestTab />} />
                  {/* 052 alert links: the job's send-out lives on the Repair & test tab */}
                  <Route path="outsourcing" element={<Navigate to="../repair-test" replace />} />
                </Route>
                <Route path="requests">{RequestsRoutes}</Route>
                <Route path="orders">{OrdersRoutes}</Route>
                <Route path="stock">{StockRoutes}</Route>
                {/* BR-12 customer returns (RMA) + BR-13 supplier returns (no Figma frames; kit build). */}
                <Route path="returns">
                  {PurchaseReturnIndex}
                  {PurchaseSupplierReturnRoutes}
                  {PurchaseReturnDetail}
                </Route>
                {/* BR-08 dispatch + BR-09 warranty cases (kit build). */}
                {PurchaseDispatchRoutes}
                {/* 052: jobs sent to external vendors (own top-nav pill, next to Dispatch) */}
                <Route path="outsourced" element={<OutsourcedJobsPage />} />
                {PurchaseWarrantyRoutes}
                <Route path="sourcing">{SourcingRoutes}</Route>
                <Route path="rfqs">{RfqRoutes}</Route>
                <Route path="quotes">{QuotesRoutes}</Route>
                {/* BR-11 Sales & Supply (PS-D 238:41629). */}
                <Route path="supply">
                  <Route index element={<Navigate to="quotes" replace />} />
                  {PurchaseQuoteRoutes}
                  {PurchaseOrderRoutes}
                  {PurchaseOutwardRoutes}
                </Route>
                <Route path="*" element={<NotBuiltPage />} />
              </Route>
            </Route>

            {/* Sales — desktop shell (S-D panel 177:137224). */}
            <Route path="/s" element={<RequireAuth><RoleGate roles={['SALES']} /></RequireAuth>}>
              <Route element={<DesktopShell />}>
                {SalesRoutes}
                {/* BR-11 product sales (SS-D 237:40367). */}
                {SalesEnquiryQuoteRoutes}
                {SalesOrderRoutes}
                {/* BR-12 customer returns (no Figma frames; kit build). */}
                {SalesReturnRoutes}
                {/* Customer master (036; kit build). */}
                {SalesMasterDataRoutes}
                {/* BR-09 warranty cases (kit build). */}
                {SalesWarrantyRoutes}
                <Route path="*" element={<NotBuiltPage />} />
              </Route>
            </Route>

            {/* Stores / Quality — desktop shell (ST-D panel 177:139285). */}
            <Route path="/st" element={<RequireAuth><RoleGate roles={['STORES_QUALITY']} /></RequireAuth>}>
              <Route element={<DesktopShell />}>
                {StoresRoutes}
                <Route path="*" element={<NotBuiltPage />} />
              </Route>
            </Route>

            {/* Management — M-D desk (Overview / Jobs / Quotes, view only) + BR-10 MIS (no Figma MIS frames; kit build). */}
            <Route path="/mg" element={<RequireAuth><RoleGate roles={['MANAGEMENT']} /></RequireAuth>}>
              <Route element={<DesktopShell />}>
                {ManagementDeskRoutes}
                {ManagementRoutes}
                <Route path="*" element={<NotBuiltPage />} />
              </Route>
            </Route>

            {/* SYSTEM_ADMIN — BR-10 RBAC admin (role bindings, report grants) + reports, BR-11 sales policy, Settings (AST-D). */}
            <Route path="/a" element={<RequireAuth><RoleGate roles={['SYSTEM_ADMIN']} /></RequireAuth>}>
              <Route element={<DesktopShell />}>
                {AdminRoutes}
                {AdminSalesPolicyRoutes}
                {AdminSettingsRoutes}
                {AdminMasterDataRoutes}
                <Route path="*" element={<NotBuiltPage />} />
              </Route>
            </Route>

            {/* Finance — BR-11 product invoices + advances (F-D 247:51039). */}
            <Route path="/f" element={<RequireAuth><RoleGate roles={['FINANCE']} /></RequireAuth>}>
              <Route element={<DesktopShell />}>
                {FinanceInvoiceRoutes}
                {FinanceAdvanceRoutes}
                {/* BR-12 sales-return credit notes + refunds, BR-13 supplier AP (no Figma frames; kit build). */}
                {FinanceReturnRoutes}
                {FinanceSupplierApRoutes}
                {/* HSN codes + customer / supplier masters (036; kit build). */}
                {FinanceMasterDataRoutes}
                {/* BR-08 repair invoices, receipts, credit notes + BR-09 warranty (kit build). */}
                {FinanceBillingRoutes}
                {FinanceWarrantyRoutes}
                <Route path="*" element={<NotBuiltPage />} />
              </Route>
            </Route>

            {/* Every other role — desktop shell; modules land flow by flow. */}
            <Route path="/m" element={<RequireAuth><DesktopShell /></RequireAuth>}>
              <Route path="*" element={<NotBuiltPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
    </ErrorBoundary>
  );
}
