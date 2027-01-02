// Purchase · Sales & Supply › Enquiries (/p/supply/enquiries), client-demo feedback 23 Dec 2026 (B1-B4, A2). Kit build, no Figma frame.
// Brightech buys to order: each customer enquiry is priced FROM supplier quotes. This list is the Purchase worklist for it, one row per
// customer enquiry with its stage: New parts to link -> Send to suppliers -> Awaiting supplier quotes -> Ready to price -> Pricing ->
// Quoted. "Overdue" = still unquoted 2 days after registration (the same rule as the Purchase reminder).
// Data: GET /sales-sourcing/enquiries (stage csv, search, page, page_size; counts_by_stage under search only). PURCHASE only.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IconPackage, IconSearch } from '@tabler/icons-react';
import { useNavCounts } from '../../../api/notifications';
import { useSeenOnOpen } from '../../../layout/DesktopShell';
import { formatDayTime } from '../../../lib/format';
import { toneOf } from '../../../lib/tones';
import { useDebouncedValue } from '../../../lib/useDebouncedValue';
import { useSortControl } from '../../../ui/desktop/listSort';
import {
  Badge, EmptyState, PageContent, PageHeader, Pagination, SearchField, SkeletonRows, TD, TH, THead, TR, ToolbarSpacer, cx,
} from '../../../ui/desktop';
import { SalesTableCard } from '../../sales/ui';
import { SupplyTabs } from '../ui';
import { ListToolbar, TableError } from '../quote/local';
import { SOURCING_STAGES, STAGE_LABEL, useSourcingList, type SourcingRow, type SourcingStage } from './api';

const PAGE_SIZE = 25;
const COLS = { enquiry: 150, lines: 70, suppliers: 110, quotes: 120, quote: 150, stage: 200, received: 130 };
const GAP = 12;

export function SourcingStagePill({ stage }: { stage: SourcingStage }) {
  return <Badge tone={toneOf('supplySourcingStage', stage)} label={STAGE_LABEL[stage]} />;
}

export function OverdueBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-t-badge border border-warn-border bg-warn-bg px-[8px] py-[3px] text-[11px] font-semibold leading-[14px] tracking-[0.44px] text-warn-fg whitespace-nowrap">
      Unquoted 2+ days
    </span>
  );
}

export function SourcingEnquiriesPage() {
  useSeenOnOpen('/p/supply/enquiries', useNavCounts().data);
  const [params, setParams] = useSearchParams();
  const raw = params.get('stage');
  const stage: SourcingStage | null = (SOURCING_STAGES as readonly string[]).includes(raw ?? '') ? (raw as SourcingStage) : null;
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim());
  const [page, setPage] = useState(1);
  const sortC = useSortControl('supply.sourcing-enquiries', { onChange: () => setPage(1) });
  const q = useSourcingList({ ...(stage ? { stage: [stage] } : { stage: SOURCING_STAGES.filter((s) => s !== 'CANCELLED' && s !== 'QUOTED') }),
    page, page_size: PAGE_SIZE, sort: sortC.sort, ...(search ? { search } : {}) });
  const data = q.data;
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rows = data?.rows ?? [];
  const counts = data?.counts_by_stage ?? {};

  const pick = (s: SourcingStage | null) => {
    setPage(1);
    setParams((p) => { const n = new URLSearchParams(p); if (!s) n.delete('stage'); else n.set('stage', s); return n; }, { replace: true });
  };

  return (
    <>
      <PageHeader title="Sales & Supply" meta="Customer enquiries · get supplier prices, add your margin, issue the quote" />
      <PageContent className="flex-1">
        <SupplyTabs />
        <ListToolbar pl={16}>
          <div role="radiogroup" aria-label="Stage" className="flex items-center gap-[6px] overflow-x-auto">
            <Chip label="Open" on={!stage} onClick={() => pick(null)} />
            {SOURCING_STAGES.map((s) => (
              <Chip key={s} label={`${STAGE_LABEL[s]}${counts[s] ? ` · ${counts[s]}` : ''}`} on={stage === s} onClick={() => pick(s)} />
            ))}
          </div>
          <ToolbarSpacer />
          <SearchField value={text} onChange={(v) => { setText(v); setPage(1); }} width={260} placeholder="Search enquiry / customer / quote" label="Search enquiries" />
          {sortC.control}
        </ListToolbar>

        <SalesTableCard>
          <THead gap={GAP}>
            <TH w={COLS.enquiry}>Enquiry</TH>
            <TH grow>Customer</TH>
            <TH w={COLS.lines} align="right">Lines</TH>
            <TH w={COLS.suppliers} align="right">Suppliers asked</TH>
            <TH w={COLS.quotes} align="right">Quotes received</TH>
            <TH w={COLS.quote}>Customer quote</TH>
            <TH w={COLS.stage}>Stage</TH>
            <TH w={COLS.received}>Received</TH>
          </THead>
          {q.isPending ? <SkeletonRows rows={8} widths={[110, 220, 30, 40, 40, 110, 120, 90]} /> : q.isError ? (
            <TableError title="Couldn't load enquiries" error={q.error} onRetry={() => q.refetch()} retrying={q.isFetching} />
          ) : rows.length === 0 ? (
            <div className="flex w-full justify-center">
              <EmptyState
                icon={search ? IconSearch : IconPackage}
                title={search ? `No enquiries match “${search}”` : 'No enquiries waiting'}
                body={search ? 'Search covers enquiry, customer, supplier enquiry (RFQ) and quote numbers.' : 'New customer enquiries from Sales appear here to source from suppliers.'}
              />
            </div>
          ) : (
            <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
              {rows.map((r) => <Row key={r.id} r={r} />)}
            </div>
          )}
          {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto" />}
        </SalesTableCard>
      </PageContent>
    </>
  );
}

function Row({ r }: { r: SourcingRow }) {
  return (
    <TR to={`/p/supply/enquiries/${r.id}`} gap={GAP}>
      <TD w={COLS.enquiry} kind="id">{r.enquiry_number}</TD>
      <TD grow>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{r.customer_name}</span>
          {r.new_parts > 0 && <span className="truncate text-[12px] leading-[16px] text-fg-2">{r.new_parts} new part{r.new_parts === 1 ? '' : 's'} to link</span>}
        </div>
      </TD>
      <TD w={COLS.lines} align="right" kind="number">{r.lines_count}</TD>
      <TD w={COLS.suppliers} align="right" kind="number">{r.suppliers_invited}</TD>
      <TD w={COLS.quotes} align="right" kind="number">{r.supplier_quotes}</TD>
      <TD w={COLS.quote} kind="id">{r.quote_number ?? '—'}</TD>
      <TD w={COLS.stage}>
        <div className="flex min-w-0 flex-col items-start gap-[4px]">
          <SourcingStagePill stage={r.stage} />
          {r.overdue && <OverdueBadge />}
        </div>
      </TD>
      <TD w={COLS.received} kind="text">{formatDayTime(r.created_at)}</TD>
    </TR>
  );
}

function Chip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cx(
        'flex shrink-0 items-start overflow-clip whitespace-nowrap rounded-[16px] border px-[12px] py-[7px] text-[11px] font-semibold leading-[14px] tracking-[0.44px]',
        on ? 'border-brand-border bg-brand-subtle text-fg' : 'border-line bg-subtle text-fg-2 hover:bg-surface',
      )}
    >
      {label}
    </button>
  );
}
