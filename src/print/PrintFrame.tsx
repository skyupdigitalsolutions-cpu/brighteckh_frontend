// Print route frame: NO app shell (no nav, logo bar, search, bell, badges). Renders a small toolbar (Back + Print, hidden
// in print) above the A4 document(s) on a grey desk. Mounted at /print/* in App.tsx, outside DesktopShell, so a printed
// page holds the document only. Loading / not-found / error states use the kit cards.
import { useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconArrowLeft, IconFileOff, IconPrinter } from '@tabler/icons-react';
import { apiStatus } from '../api/http';
import { useMe } from '../auth/AuthProvider';
import { homeFor } from '../auth/access';
import { Button, EmptyState, ErrorState, Ic, StateCard, errorBody } from '../ui/desktop';
import { api } from '../api/endpoints';
import { useQuery } from '@tanstack/react-query';
import type { Issuer } from './PrintableDocument';

type Q = { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown; isFetching: boolean };

/** Caller's company letterhead (GET /br08/entity-profile, any role; same cache key as AuthProvider). Used when the document
 *  carries no frozen issuer snapshot of its own (challans and invoices do, and those snapshots win). */
export function useIssuer(): Issuer | null {
  const me = useMe();
  const q = useQuery({ queryKey: ['entity-profile', me.company_id], queryFn: api.entityProfile, staleTime: Infinity, retry: false });
  const p = q.data as Record<string, unknown> | undefined;
  if (!p) return null;
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    name: s(p.legal_name) ?? s(p.name) ?? '',
    address: s(p.registered_address),
    gstin: s(p.gstin),
    state: s(p.state_name) ? `${s(p.state_name)}${s(p.state_code) ? ` (${s(p.state_code)})` : ''}` : null,
  };
}

export function PrintFrame({ title, q, docTitle, children }: {
  /** Document kind for states, e.g. "Delivery challan". */
  title: string;
  q: Q;
  /** Browser tab title while open = the default PDF file name ("68-BIAPL-NA-2026-27"). */
  docTitle?: string | null;
  children: () => ReactNode;
}) {
  const nav = useNavigate();
  const me = useMe();
  useEffect(() => {
    if (!docTitle) return;
    const prev = document.title;
    document.title = docTitle.replace(/[\\/:*?"<>|]+/g, '-');
    return () => { document.title = prev; };
  }, [docTitle]);
  const back = () => (window.history.length > 1 ? nav(-1) : nav(homeFor(me.role)));
  const ready = !q.isPending && !q.isError;

  return (
    <div className="print-root min-h-full bg-[#e4e4e7] print:min-h-0 print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-[12px] border-b border-[#d4d4d8] bg-[#f4f4f5]/95 px-[24px] py-[10px] backdrop-blur print:hidden"
        data-theme-island="light">
        <Button kind="secondary" icon={<Ic icon={IconArrowLeft} size={18} />} onClick={back}>Back</Button>
        <p className="min-w-px flex-1 truncate text-center text-[14px] font-medium text-[#1a1a1a]">{docTitle ? `${title} · ${docTitle}` : title}</p>
        <Button icon={<Ic icon={IconPrinter} size={18} />} onClick={() => window.print()} disabled={!ready}>Print</Button>
      </div>
      <main className="flex flex-col items-center gap-[24px] px-[16px] py-[24px] print:block print:p-0">
        {q.isPending && <div role="status" aria-label="Loading" className="print-sheet h-[297mm] w-[210mm] max-w-full bg-white" />}
        {q.isError && (
          <StateCard className="w-[560px] max-w-full">
            {apiStatus(q.error) === 404 || apiStatus(q.error) === 403
              ? <EmptyState icon={IconFileOff} title={`${title} not found`} body="It may belong to another company, or your role can't open it." />
              : <ErrorState title={`Couldn't load the ${title.toLowerCase()}`} body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />}
          </StateCard>
        )}
        {ready && children()}
      </main>
    </div>
  );
}

/** Merge several reads into one state for PrintFrame (first error wins; pending until all enabled reads settle). */
export function mergeQ(...qs: (Q | null | undefined | false)[]): Q {
  const list = qs.filter(Boolean) as Q[];
  const err = list.find((q) => q.isError);
  return {
    isPending: !err && list.some((q) => q.isPending),
    isError: !!err,
    error: err?.error ?? null,
    refetch: () => list.forEach((q) => q.refetch()),
    isFetching: list.some((q) => q.isFetching),
  };
}
