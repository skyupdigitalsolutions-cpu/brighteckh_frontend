// Stock pill shared pieces: page header + the tab bar, and the desk-aware links. Non-component helpers: ./stockUtils.
//
// Purchase (/p/stock): one "Stock" pill with the merged 4-tab bar (Figma sections 13 177:105341 / 12 177:104932: tab
// instances Availability · Journal · Items · Assemblies on D·I1 / D·I2 / D·M1 / D·M2).
// Management (M-D panel 177:140121, view only): the same screens split over two pills, as drawn —
//   Inventory /mg/inventory (MI0 Availability 177:142296 · MI1 Journal 177:142357), header "Inventory";
//   Masters /mg/masters (MM0 Items 177:142520 · MM1 Assemblies 177:142645), header "Item master";
//   meta gains " · view only". /stock/* is PURCHASE + MANAGEMENT (product owner 28 Nov 2026); nothing on these screens writes.
// Master data (036): Purchase adds Equipment models · HSN codes · Suppliers · Customers; Management Masters adds Customers ·
// Suppliers (it can approve them when Settings names Management the approver).
import type { ReactNode } from 'react';
import { PageHeader, TabBar, TabLink } from '../../../ui/desktop';
import { useStockNav } from './stockNav';

export type StockGroup = 'inventory' | 'masters';

const MG_TITLE: Record<StockGroup, string> = { inventory: 'Inventory', masters: 'Item master' };

export function StockHeader({ group, title, meta, action }: { group: StockGroup; title?: ReactNode; meta: ReactNode; action?: ReactNode }) {
  const nav = useStockNav();
  const t = title ?? (nav.mg ? MG_TITLE[group] : 'Stock');
  return <PageHeader title={t} meta={nav.mg ? <>{meta}{' · view only'}</> : meta} action={action} />;
}

export function StockTabs({ group }: { group: StockGroup }) {
  const nav = useStockNav();
  if (nav.mg) {
    return group === 'inventory' ? (
      <TabBar shadow label="Inventory sections">
        <TabLink to={nav.availability} end label="Availability" />
        <TabLink to={nav.journal} label="Journal" />
      </TabBar>
    ) : (
      <TabBar shadow label="Master sections">
        <TabLink to={nav.items} end label="Items" />
        <TabLink to={nav.assemblies} label="Assemblies" />
        <TabLink to={nav.customers} label="Customers" />
        <TabLink to={nav.suppliers} label="Suppliers" />
      </TabBar>
    );
  }
  return (
    <TabBar shadow label="Stock sections">
      <TabLink to={nav.availability} end label="Availability" />
      <TabLink to={nav.journal} label="Journal" />
      <TabLink to={nav.items} label="Items" />
      <TabLink to={nav.assemblies} label="Assemblies" />
      {nav.equipment && <TabLink to={nav.equipment} label="Equipment models" />}
      {nav.hsn && <TabLink to={nav.hsn} label="HSN codes" />}
      <TabLink to={nav.suppliers} label="Suppliers" />
      <TabLink to={nav.customers} label="Customers" />
      {nav.externalEngineers && <TabLink to={nav.externalEngineers} label="External engineers" />}
    </TabBar>
  );
}
