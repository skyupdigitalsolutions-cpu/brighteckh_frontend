// HSN codes for Item Master rows (BR-01B IM-026; product invoices need a valid item HSN, CLAUDE.md §4j). Kit build, no Figma
// frame. Finance (/f/masters) and Purchase (/p/stock/hsn) enter / correct the code inline; Management views via the Stock pill.
// Data: GET /masters/items-hsn (+ live_items_missing_hsn, open_sales_missing_hsn), PATCH /masters/items/:id { hsn_tax }, GET /master-data/config.
// "Needed for open sales" (default) = items an open product order / quote uses with no usable HSN: the Finance task + /f/masters badge.
// Deep links: ?view=NEEDED|MISSING|ALL_ITEMS and ?search=<item code> (the Next step "Open HSN codes" button uses them).
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { IconCheck, IconPencil, IconReceiptTax, IconX } from '@tabler/icons-react';
import {
  Badge, Button, EmptyState, ErrorState, Ic, IconButton, InlineAlert, PageContent, Pagination, SearchField, SkeletonRows, StateCard, TD, TH,
  THead, TR, TableCard, TextInput, ToolbarCard, ToolbarSpacer, errorBody, useToast,
} from '../../ui/desktop';
import { enumLabel } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { MastersHeader, MastersTabs } from './chrome';
import { StatusStrip } from './parts';
import { HSN_RE, mdApi, useHsnItems, useMasterConfig, useMdMutation, type HsnRow } from './api';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const GAP = 12;
type View = 'NEEDED' | 'MISSING' | 'ALL_ITEMS';
const VIEWS: View[] = ['NEEDED', 'MISSING', 'ALL_ITEMS'];

export function HsnPage() {
  const cfg = useMasterConfig().data;
  const [params] = useSearchParams();
  const initialSearch = params.get('search') ?? '';
  const asked = params.get('view') as View | null;
  // a deep link to one item searches across every item (it may already be fixed); otherwise start on what open sales need
  const [view, setView] = useState<View>(asked && VIEWS.includes(asked) ? asked : initialSearch ? 'ALL_ITEMS' : 'NEEDED');
  const [text, setText] = useState(initialSearch);
  const [page, setPage] = useState(1);
  // a later deep link while this page is already open (same route, new query) re-applies the item / view
  useEffect(() => {
    if (initialSearch) { setText(initialSearch); setView('ALL_ITEMS'); setPage(1); }
    else if (asked && VIEWS.includes(asked)) { setView(asked); setPage(1); }
  }, [initialSearch, asked]);
  const search = useDebouncedValue(text.trim());
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('masters.hsn', { onChange: () => setPage(1) });
  const q = useHsnItems({
    page, page_size: PAGE_SIZE, sort: sortC.sort, ...(view === 'MISSING' ? { missing_hsn: true } : view === 'NEEDED' ? { needed_for_sales: true } : {}),
    ...(search ? { search } : {}),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  const missing = q.data?.live_items_missing_hsn;
  const needed = q.data?.open_sales_missing_hsn;
  const canEdit = !!cfg?.can_edit_hsn;

  return (
    <>
      <MastersHeader meta="HSN code per item · product invoices refuse a line whose item has no valid HSN (4 to 8 digits)" />
      <PageContent className="flex-1">
        <MastersTabs />
        {needed !== undefined && needed > 0 ? (
          <InlineAlert tone="blocked" title={`${needed} item${needed === 1 ? ' on an open sale has' : 's on open sales have'} no HSN code`}>
            {canEdit ? 'A product invoice cannot be issued for these items. Enter the HSN code now so invoicing is not held up.'
              : 'A product invoice cannot be issued for these items until Finance or Purchase enters the HSN code.'}
          </InlineAlert>
        ) : missing !== undefined && missing > 0 && (
          <InlineAlert tone="progress" title={`${missing} approved item${missing === 1 ? '' : 's'} without an HSN code`}>
            {canEdit ? 'None is on an open sale yet. Enter the HSN code so these items can be invoiced on a product sale.' : 'Finance or Purchase must enter them before these items can be invoiced on a product sale.'}
          </InlineAlert>
        )}
        <ToolbarCard className="pl-[20px]">
          <StatusStrip<View>
            value={view}
            onChange={(v) => { setView(v || 'ALL_ITEMS'); setPage(1); }}
            options={[
              { value: 'NEEDED', label: needed ? `Needed for open sales · ${needed}` : 'Needed for open sales' },
              { value: 'MISSING', label: 'Missing HSN' }, { value: 'ALL_ITEMS', label: 'All items' },
            ]}
          />
          <ToolbarSpacer />
          <SearchField value={text} onChange={(v) => { setText(v); setPage(1); }} placeholder="Search item code, name or HSN" />
          {sortC.control}
        </ToolbarCard>
        {q.isError ? (
          <StateCard><ErrorState title="Couldn't load items" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard>
        ) : (
          <TableCard fill>
            <THead gap={GAP}>
              <TH w={140}>Item code</TH><TH grow>Item</TH><TH w={110}>Type</TH><TH w={120}>Status</TH><TH w={260}>HSN code</TH>
            </THead>
            {q.isPending ? <SkeletonRows rows={8} widths={[110, 260, 70, 80, 120]} /> : q.data.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={IconReceiptTax}
                  title={search ? 'No item matches' : view === 'NEEDED' ? 'Every item on an open sale has an HSN code' : view === 'MISSING' ? 'Every item has an HSN code' : 'No items'} />
              </div>
            ) : q.data.rows.map((r) => <HsnRowView key={r.id} r={r} canEdit={canEdit} />)}
          </TableCard>
        )}
        {pages > 1 && <Pagination page={page} pages={pages} onChange={setPage} />}
      </PageContent>
    </>
  );
}

function HsnRowView({ r, canEdit }: { r: HsnRow; canEdit: boolean }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(r.hsn_tax ?? '');
  const m = useMdMutation((hsn: string | null) => mdApi.updateItem(r.id, { hsn_tax: hsn }));
  const v = value.trim();
  const bad = !!v && !HSN_RE.test(v);
  function save() {
    if (bad) return;
    m.mutate(v || null, {
      onSuccess: () => { setEditing(false); toast({ tone: 'success', title: `${r.item_code} HSN ${v ? `set to ${v}` : 'cleared'}` }); },
      onError: (e) => toast({ tone: 'blocked', title: "HSN code wasn't saved", body: errorBody(e) }),
    });
  }
  return (
    <TR gap={GAP}>
      <TD w={140} kind="id">{r.item_code}</TD>
      <TD grow>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{r.standard_name}</span>
          {r.short_description && <span className="truncate text-[12px] leading-[16px] text-fg-2">{r.short_description}</span>}
        </div>
      </TD>
      <TD w={110} kind="text">{enumLabel(r.record_type)}</TD>
      <TD w={120} kind="text">{enumLabel(r.status)}</TD>
      <TD w={260} kind="custom">
        {editing ? (
          <form className="flex items-start gap-[6px]" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <TextInput
              label={<span className="sr-only">HSN code for {r.item_code}</span>}
              mono
              autoFocus
              inputMode="numeric"
              maxLength={8}
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
              error={bad ? '4 to 8 digits' : null}
              className="w-[130px]"
            />
            <IconButton size={40} label="Save HSN code" type="submit" disabled={bad || m.isPending}><Ic icon={IconCheck} size={18} /></IconButton>
            <IconButton size={40} label="Cancel" onClick={() => { setEditing(false); setValue(r.hsn_tax ?? ''); }}><Ic icon={IconX} size={18} /></IconButton>
          </form>
        ) : (
          <div className="flex items-center gap-[8px]">
            {r.hsn_valid ? <span className="font-mono text-[14px] text-fg">{r.hsn_tax}</span>
              : r.hsn_tax ? <Badge tone="blocked" label={`Invalid: ${r.hsn_tax}`} />
                : <Badge tone={r.hsn_needed ? 'blocked' : 'progress'} label={r.hsn_needed ? `Missing · on ${r.open_sales} open sale${r.open_sales === 1 ? '' : 's'}` : 'Missing'} />}
            {canEdit && (
              <Button kind="ghost" icon={<Ic icon={IconPencil} size={16} />} onClick={() => setEditing(true)} aria-label={`Edit HSN for ${r.item_code}`}>
                {r.hsn_tax ? 'Edit' : 'Add'}
              </Button>
            )}
          </div>
        )}
      </TD>
    </TR>
  );
}
