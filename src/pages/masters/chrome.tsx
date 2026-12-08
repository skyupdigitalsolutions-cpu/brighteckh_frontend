// Page header + section tabs for the master-data screens, per desk (kit build, no Figma frames):
//   Purchase    /p/stock/{equipment,hsn,suppliers,customers}  -> the Stock header + the Stock tab bar
//   Management  /mg/masters/{customers,suppliers}            -> the "Item master" header + Masters tabs (view; approves if configured)
//   Sales       /s/customers                                 -> "Customers"
//   Finance     /f/masters (HSN codes), /customers, /suppliers -> "Masters" + its own tabs
//   Admin       /a/masters (customers), /suppliers            -> "Masters" + its own tabs
// <MastersHeader> goes above <PageContent>, <MastersTabs> first inside it (same layout as the Stock pill).
import type { ReactNode } from 'react';
import { useMe } from '../../auth/AuthProvider';
import { PageHeader, TabBar, TabLink } from '../../ui/desktop';
import { StockHeader, StockTabs } from '../purchase/stock/shared';

export function MastersHeader({ meta, action }: { meta: ReactNode; action?: ReactNode }) {
  const role = useMe().role;
  if (role === 'PURCHASE' || role === 'MANAGEMENT') return <StockHeader group="masters" meta={meta} action={action} />;
  return <PageHeader title={role === 'SALES' ? 'Customers' : 'Masters'} meta={meta} action={action} />;
}

export function MastersTabs() {
  const role = useMe().role;
  if (role === 'PURCHASE' || role === 'MANAGEMENT') return <StockTabs group="masters" />;
  if (role === 'FINANCE') {
    return (
      <TabBar shadow label="Master sections">
        <TabLink to="/f/masters" end label="HSN codes" />
        <TabLink to="/f/masters/customers" label="Customers" />
        <TabLink to="/f/masters/suppliers" label="Suppliers" />
      </TabBar>
    );
  }
  if (role === 'SYSTEM_ADMIN') {
    return (
      <TabBar shadow label="Master sections">
        <TabLink to="/a/masters" end label="Customers" />
        <TabLink to="/a/masters/suppliers" label="Suppliers" />
      </TabBar>
    );
  }
  return null;
}
