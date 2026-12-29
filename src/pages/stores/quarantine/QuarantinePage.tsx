// SQ0 · Quarantine (/st/quarantine) — Figma 177:140016 (ST-D panel 177:139285), read-only.
// Header "Quarantine" + "Held and rejected stock · not usable until Purchase decides"; Inline alert 177:140020 (neutral,
// 68 high) "Stores can't release quarantine stock" / "Purchase returns it to the supplier or decides to accept it. You'll see
// the result here."; Table card 177:140021 (glass-strong, radius 24, p-16, 720 high, 20 below the alert): Item 348 ·
// Qty 90 (mono) · From 220 (GRN link "GRN-00020 · line 2", mono 13) · State 140 (badge) · Reason 260 · Next 200; gap 12.
// Rows are not clickable; the GRN link opens the GRN (STG detail).
//
// DATA: GET /stores/quarantine (STORES_QUALITY). One row per posted GRN line and hold type (HELD / REJECTED). In-quarantine
// rows first, then those Purchase returned to the supplier ("the result"). Deviations (GapNotes):
//   GAP-SQ-1 Reason: no hold / reject reason is captured when a GRN line is posted → "—".
//   GAP-SQ-2 "decides to accept it": there is no path from quarantine back to the main store; a held line can only leave
//            quarantine by a Purchase supplier return today.
//   GAP-SQ-3 shown only when the ledger's QUARANTINE balance of an item differs from its open GRN quarantine quantity.
// The supplier return itself stays Purchase only (client-confirmed): Stores has no action here.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { IconShieldCheck } from '@tabler/icons-react';
import { formatDayTime } from '../../../lib/format';
import {
  EmptyState, ErrorState, GapNote, GlassCard, InlineAlert, PageContent, PageHeader, Pagination, SkeletonRows, StatusPill,
  TD, TH, THead, TR, errorBody,
} from '../../../ui/desktop';
import { qtyText, num } from '../../purchase/stock/stockUtils';
import { useSortControl } from '../../../ui/desktop/listSort';
import { useQuarantine, type QuarantineRow } from '../api';

const GAP = 12;
const COLS = { item: 348, qty: 90, from: 220, state: 140, reason: 260, next: 200 } as const;
const PAGE_SIZE = 25;

const NEXT: Record<QuarantineRow['next_step'], string> = {
  PURCHASE_DECIDES: 'Purchase decides',
  SUPPLIER_RETURN_BY_PURCHASE: 'Supplier return by Purchase',
  RETURNED: 'Returned to supplier',
};

export function QuarantinePage() {
  const [page, setPage] = useState(1);
  const sortC = useSortControl('stores.quarantine', { onChange: () => setPage(1) });
  const q = useQuarantine({ page, page_size: PAGE_SIZE, sort: sortC.sort });
  const rows = q.data?.rows ?? [];
  const pages = q.data ? Math.ceil(q.data.total / PAGE_SIZE) : 0;
  const mismatches = q.data?.ledger_mismatches ?? [];

  return (
    <>
      <PageHeader title="Quarantine" meta="Held and rejected stock · not usable until Purchase decides" />
      <PageContent>
        <InlineAlert tone="neutral" title="Stores can't release quarantine stock">
          Purchase returns it to the supplier or decides to accept it. You&apos;ll see the result here.
        </InlineAlert>
        <div className="flex w-full items-center justify-end">{sortC.control}</div>
        <GlassCard strong radius="rounded-[24px]" className="flex min-h-[720px] w-full min-w-0 flex-1 flex-col items-stretch overflow-x-auto p-[16px]">
          {q.isError ? (
            <div className="flex flex-1 items-center justify-center">
              <ErrorState title="Couldn't load quarantine" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
            </div>
          ) : !q.isPending && rows.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                icon={IconShieldCheck}
                title="Nothing in quarantine"
                body="Held or rejected quantities from a posted GRN line show here until Purchase deals with them."
              />
            </div>
          ) : (
            <>
              <THead gap={GAP}>
                <TH w={COLS.item}>Item</TH>
                <TH w={COLS.qty}>Qty</TH>
                <TH w={COLS.from}>From</TH>
                <TH w={COLS.state}>State</TH>
                <TH w={COLS.reason}>Reason</TH>
                <TH w={COLS.next}>Next</TH>
              </THead>
              {q.isPending ? <SkeletonRows rows={4} widths={[240, 42, 140, 60, 120, 110]} /> : (
                <div className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
                  {rows.map((r) => <Row key={`${r.grn_line_id}-${r.hold_type}`} r={r} />)}
                </div>
              )}
              {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} className="mt-auto" />}
            </>
          )}
        </GlassCard>
        {q.data && (
          <div className="flex w-full flex-col gap-[8px]">
            <GapNote code="GAP-SQ-1">No hold or reject reason is recorded when a GRN line is posted, so Reason shows “—”.</GapNote>
            <GapNote code="GAP-SQ-2">There is no way yet to accept held stock back into the main store: a held line leaves quarantine only through a Purchase supplier return.</GapNote>
            {mismatches.length > 0 && (
              <GapNote code="GAP-SQ-3">
                The quarantine ledger and the GRN lines disagree for {mismatches.length === 1 ? '1 item' : `${mismatches.length} items`}
                {' '}(stock put into quarantine without a GRN):{' '}
                {mismatches.slice(0, 5).map((m) => `${m.item_code} ledger ${qtyText(num(m.ledger_qty))} vs GRN ${qtyText(num(m.grn_open_qty))} ${m.uom}`).join(' · ')}
                {mismatches.length > 5 ? ' · …' : ''}
              </GapNote>
            )}
          </div>
        )}
      </PageContent>
    </>
  );
}

function Row({ r }: { r: QuarantineRow }) {
  const returned = r.status === 'RETURNED_TO_SUPPLIER';
  return (
    <TR gap={GAP} className={returned ? 'opacity-70' : undefined}>
      <TD w={COLS.item} kind="strong">{r.item_code} · {r.item_name}</TD>
      <TD w={COLS.qty}>
        <span className="whitespace-nowrap font-mono text-[14px] leading-[20px] text-fg">{qtyText(num(r.qty))} {r.uom}</span>
      </TD>
      <TD w={COLS.from}>
        <Link
          to={`/st/grns/${r.grn_id}`}
          className="truncate whitespace-nowrap font-mono text-[13px] leading-[18px] text-fg-2 hover:text-fg hover:underline"
          title={`${r.po_number} · ${r.supplier_name}`}
        >
          {r.grn_number} · line {r.line_no}
        </Link>
      </TD>
      <TD w={COLS.state}><StatusPill domain="quarantineHold" value={r.hold_type} /></TD>
      <TD w={COLS.reason} kind="text">{r.reason ?? '—'}</TD>
      <TD w={COLS.next} kind="text">
        {NEXT[r.next_step]}{returned && r.returned_at ? ` · ${formatDayTime(r.returned_at)}` : ''}
      </TD>
    </TR>
  );
}
