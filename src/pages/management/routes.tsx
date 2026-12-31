// Management desk routes (M-D panel 177:140121, view only), mounted in App.tsx under /mg next to the BR-10 MIS routes.
//   overview               → MD0 Business overview (landing page)
//   jobs                   → MJ0 jobs list (Purchase JobsListPage, read-only for MANAGEMENT)
//   jobs/engineer-work     → completed jobs by internal vs external engineers (062)
//   jobs/:jobId/overview   → MJ1 job (Purchase JobWorkspace + JobOverviewTab, no tab bar, read-only)
//   quotes                 → MQ0 quotes list (Purchase QuotesList, read-only)
//   quotes/:quoteId        → MQ1 quote (JobWorkspace + JobQuoteTab, read-only, no Cost & margin)
//   orders                 → MP0 PO register (GET /management/purchase-orders: no supplier money)
//   orders/:id             → MP1 PO (GET /management/purchase-orders/:id)
//   inventory              → MI0 availability (Purchase AvailabilityTab, Management header / tabs)
//   inventory/journal      → MI1 journal (Purchase JournalTab)
//   masters                → MM0 items (Purchase ItemsTab)
//   masters/assemblies(/:id) → MM1 assemblies (Purchase AssembliesTab / AssemblyDetail)
import { Navigate, Route } from 'react-router-dom';
import { JobsListPage } from '../purchase/jobs/JobsListPage';
import { JobOverviewTab } from '../purchase/jobs/JobOverviewTab';
import { JobWorkspace } from '../purchase/job/JobWorkspace';
import { QuotesList } from '../purchase/quotes/QuotesList';
import { JobQuoteTab } from '../purchase/quotes/JobQuoteTab';
import { ManagementOverviewPage } from './OverviewPage';
import { MgQuoteWorkspace } from './QuoteWorkspace';
import { MgOrdersPage } from './orders/MgOrdersPage';
import { MgOrderDetail } from './orders/MgOrderDetail';
import { AvailabilityTab } from '../purchase/stock/AvailabilityTab';
import { JournalTab } from '../purchase/stock/JournalTab';
import { ItemsTab } from '../purchase/stock/ItemsTab';
import { AssembliesTab } from '../purchase/stock/AssembliesTab';
import { AssemblyDetail } from '../purchase/stock/AssemblyDetail';
import { ManagementMasterDataRoutes } from '../masters/routes';
import { OutsourcedJobsPage } from '../purchase/outsourcing/OutsourcedJobsPage';
import { EngineerWorkPage } from './EngineerWorkPage';

export const ManagementDeskRoutes = (
  <>
    <Route path="overview" element={<ManagementOverviewPage />} />
    <Route path="jobs">
      <Route index element={<JobsListPage />} />
      <Route path="outsourced" element={<OutsourcedJobsPage />} />
      <Route path="engineer-work" element={<EngineerWorkPage />} />
      <Route path=":jobId" element={<JobWorkspace />}>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<JobOverviewTab />} />
      </Route>
    </Route>
    <Route path="quotes">
      <Route index element={<QuotesList />} />
      <Route path=":quoteId" element={<MgQuoteWorkspace />}>
        <Route index element={<JobQuoteTab />} />
      </Route>
    </Route>
    <Route path="orders">
      <Route index element={<MgOrdersPage />} />
      <Route path=":id" element={<MgOrderDetail />} />
    </Route>
    <Route path="inventory">
      <Route index element={<AvailabilityTab />} />
      <Route path="journal" element={<JournalTab />} />
    </Route>
    <Route path="masters">
      <Route index element={<ItemsTab />} />
      <Route path="assemblies" element={<AssembliesTab />} />
      <Route path="assemblies/:id" element={<AssemblyDetail />} />
      {ManagementMasterDataRoutes}
    </Route>
  </>
);
