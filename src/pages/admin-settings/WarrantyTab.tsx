// AST · Warranty (migration 028) — /a/settings/warranty, SYSTEM_ADMIN. No Figma frame: kit build in the Settings card style.
// Client-confirmed: the warranty period "varies by product". The term lives on the ASSEMBLY (the customer-equipment master
// every repair job points at) because every warranty check today is about a repaired job:
//   - BR-08 WARRANTY_FAILURE credit note: allowed until proof of delivery + the job's assembly term;
//   - BR-09 after-sales case: warranty end / IN_WARRANTY from the same term when the original job is matched.
// No term set = the default 3 months. GLOBAL (assemblies are shared by both companies), so there is no company switcher.
//
// DATA: GET /admin/settings/warranty-terms?search=&only_set=&page=&sort= (Sort control, default newest first) ·
//       PUT /admin/settings/warranty-terms/:assemblyId { warranty_months: 1-120 | null } (audited).
// Four states: loading skeleton, error + retry, empty (no assembly matches), list. Row editor: months box + Save, and
// "Use default" to clear a set term.
import { useState } from 'react';
import { IconShieldCheck } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Badge, Button, EmptyState, ErrorState, FormErrors, Pagination, SearchField, StateCard, StatusPill, errorBody,
} from '../../ui/desktop';
import { settingsApi, useWarrantyTerms, type WarrantyTermRow } from './api';
import { CardsSkeleton, Note, NumBox, SCard, SChip } from './local';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;

export function WarrantyTab() {
  const [search, setSearch] = useState('');
  const [onlySet, setOnlySet] = useState(false);
  const [page, setPage] = useState(1);
  const sortC = useSortControl('admin.warranty-terms', { onChange: () => setPage(1) });
  const q = useWarrantyTerms({ search: search.trim() || undefined, only_set: onlySet, page, page_size: PAGE_SIZE, sort: sortC.sort });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <div className="flex w-full items-center gap-[12px] px-[12px]">
        <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search assembly code or name" />
        <SChip label="ALL" on={!onlySet} onClick={() => { setOnlySet(false); setPage(1); }} />
        <SChip label="WITH OWN TERM" on={onlySet} onClick={() => { setOnlySet(true); setPage(1); }} />
        <p className="min-w-px flex-1 text-right text-[12px] leading-[16px] text-fg-2">Applies to every company · repair warranty from proof of delivery</p>
        {sortC.control}
      </div>
      {q.isPending ? <CardsSkeleton titles={['Warranty terms']} /> : q.isError ? (
        <StateCard>
          <ErrorState title="Couldn't load the warranty terms" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
        </StateCard>
      ) : (
        <SCard title="Warranty terms" right={<Badge tone="neutral" label={`DEFAULT ${q.data.default_months} MONTHS`} />}>
          {q.data.rows.length === 0 ? (
            <div className="flex w-full justify-center py-[40px]">
              <EmptyState
                icon={IconShieldCheck}
                title={onlySet ? 'No assembly has its own term' : 'No assembly matches'}
                body={onlySet ? `Every assembly uses the default ${q.data.default_months} months.` : 'Try another code or name.'}
              />
            </div>
          ) : (
            <div role="table" className={q.isPlaceholderData ? 'flex w-full flex-col opacity-60' : 'flex w-full flex-col'}>
              <div role="row" className="flex w-full items-center gap-[10px] rounded-[14px] bg-subtle px-[10px] py-[8px] text-[12px] font-medium leading-[16px] text-fg-2">
                <span role="columnheader" className="w-[180px] shrink-0">Assembly</span>
                <span role="columnheader" className="min-w-px flex-1">Name</span>
                <span role="columnheader" className="w-[150px] shrink-0">Status</span>
                <span role="columnheader" className="w-[130px] shrink-0">In use</span>
                <span role="columnheader" className="w-[320px] shrink-0">Warranty term</span>
              </div>
              {q.data.rows.map((r) => <TermRow key={r.assembly_id} r={r} defaultMonths={q.data.default_months} />)}
            </div>
          )}
          {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} />}
          <Note>
            The term drives the warranty credit-note window (Finance) and the after-sales case warranty status. Clearing it falls back
            to the default. Changes apply to open warranty checks immediately (the term is not frozen at dispatch).
          </Note>
        </SCard>
      )}
    </>
  );
}

function TermRow({ r, defaultMonths }: { r: WarrantyTermRow; defaultMonths: number }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(r.warranty_months != null ? String(r.warranty_months) : '');
  const n = Number(value);
  const valid = value === '' || (Number.isInteger(n) && n >= 1 && n <= 120);
  const target = value === '' ? null : n;
  const dirty = target !== r.warranty_months;
  const m = useMutation({
    mutationFn: (months: number | null) => settingsApi.setWarrantyTerm(r.assembly_id, months),
    onSuccess: (row) => {
      setValue(row.warranty_months != null ? String(row.warranty_months) : '');
      void qc.invalidateQueries({ queryKey: ['admin-settings', 'warranty-terms'] });
    },
  });
  return (
    <div role="row" className="flex w-full flex-col gap-[6px] border-b border-line px-[10px] py-[10px]">
      <div className="flex w-full items-center gap-[10px]">
        <span role="cell" className="w-[180px] shrink-0 truncate font-mono text-[13px] font-medium leading-[18px] text-fg">{r.assembly_code}</span>
        <span role="cell" className="min-w-px flex-1 truncate text-[14px] leading-[20px] text-fg" title={r.assembly_name}>{r.assembly_name}</span>
        <span role="cell" className="w-[150px] shrink-0"><StatusPill domain="itemStatus" value={r.status} /></span>
        <span role="cell" className="w-[130px] shrink-0 text-[13px] leading-[18px] text-fg-2">
          {r.warranty_months != null ? `${r.effective_months} months` : `Default · ${defaultMonths} months`}
        </span>
        <span role="cell" className="flex w-[320px] shrink-0 items-center gap-[8px]">
          <NumBox
            value={value} onChange={setValue} unit="months" placeholder={String(defaultMonths)} error={!valid}
            label={`Warranty months for ${r.assembly_code}`}
          />
          <Button kind="secondary" disabled={!dirty || !valid} busy={m.isPending && m.variables !== null} onClick={() => m.mutate(target)}>Save</Button>
          {r.warranty_months != null && (
            <Button kind="ghost" busy={m.isPending && m.variables === null} onClick={() => m.mutate(null)}>Use default</Button>
          )}
        </span>
      </div>
      {!valid && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Whole months from 1 to 120, or empty for the default.</p>}
      <FormErrors error={m.error} title="The warranty term wasn't saved" />
    </div>
  );
}
