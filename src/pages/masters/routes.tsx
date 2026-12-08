// Master-data onboarding routes (backend migration 036; kit build, no Figma frames). Mounted per desk:
//   Purchase   /p/stock/{equipment,hsn,suppliers,customers}  (via StockRoutes)
//   Management /mg/masters/{customers,suppliers}             (view; approves if configured as approver)
//   Sales      /s/customers                                  (creates customers)
//   Finance    /f/masters (HSN codes), /f/masters/{customers,suppliers}
//   Admin      /a/masters (customers), /a/masters/suppliers   (approves if configured)
import { Route } from 'react-router-dom';
import { CustomersPage } from './CustomersPage';
import { SuppliersPage } from './SuppliersPage';
import { EquipmentModelsPage } from './EquipmentModelsPage';
import { HsnPage } from './HsnPage';

export const PurchaseMasterDataRoutes = (
  <>
    <Route path="equipment" element={<EquipmentModelsPage />} />
    <Route path="hsn" element={<HsnPage />} />
    <Route path="suppliers" element={<SuppliersPage />} />
    <Route path="customers" element={<CustomersPage />} />
  </>
);

export const ManagementMasterDataRoutes = (
  <>
    <Route path="customers" element={<CustomersPage />} />
    <Route path="suppliers" element={<SuppliersPage />} />
  </>
);

export const SalesMasterDataRoutes = <Route path="customers" element={<CustomersPage />} />;

export const FinanceMasterDataRoutes = (
  <Route path="masters">
    <Route index element={<HsnPage />} />
    <Route path="customers" element={<CustomersPage />} />
    <Route path="suppliers" element={<SuppliersPage />} />
  </Route>
);

export const AdminMasterDataRoutes = (
  <Route path="masters">
    <Route index element={<CustomersPage />} />
    <Route path="suppliers" element={<SuppliersPage />} />
  </Route>
);
