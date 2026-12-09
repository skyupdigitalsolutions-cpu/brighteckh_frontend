// Shared pieces for the BR-08 billing screens (kit build, no Figma frames): sub-tab strips, the page loading / error frame,
// a themed checkbox, and the plain "who / when" line. Tokens only (light + dark).
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IconFileOff } from '@tabler/icons-react';
import { apiStatus } from '../../api/http';
import { EmptyState, ErrorState, PageContent, PageHeader, StateCard, TabLink, cx, errorBody } from '../../ui/desktop';
import { Bar, Card } from '../supply/order/ui';

const strip = 'glass-strong flex w-full items-start gap-[32px] overflow-x-auto overflow-y-clip rounded-t-card px-[24px] py-[6px]';

export function DispatchTabs() {
  return (
    <nav aria-label="Dispatch" className={strip}>
      <TabLink to="/p/dispatch" end label="Ready to dispatch" />
      <TabLink to="/p/dispatch/batches" label="Batches" />
    </nav>
  );
}

export function RepairInvoiceTabs() {
  return (
    <nav aria-label="Repair invoices" className={strip}>
      <TabLink to="/f/repair-invoices" end label="To invoice" />
      <TabLink to="/f/repair-invoices/register" label="Invoice register" />
    </nav>
  );
}

/** Loading / not found / error frame for a detail read. */
export function DetailFrame({ title, q, backTo, backLabel, children }: {
  title: string; q: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown; isFetching: boolean };
  backTo: string; backLabel: string; children: () => ReactNode;
}) {
  if (q.isPending) {
    return (
      <>
        <PageHeader title={title} meta=" " />
        <PageContent>
          <Card><div role="status" aria-label="Loading" className="flex flex-col gap-[14px]"><Bar w={220} /><Bar w="70%" /><Bar w="60%" /><Bar w="40%" /></div></Card>
        </PageContent>
      </>
    );
  }
  if (q.isError) {
    return (
      <>
        <PageHeader title={title} />
        <PageContent>
          <StateCard>
            {apiStatus(q.error) === 404 || apiStatus(q.error) === 403
              ? <EmptyState icon={IconFileOff} title={`${title} not found`} body={<>It may belong to another company. <Link className="underline" to={backTo}>{backLabel}</Link></>} />
              : <ErrorState title={`Couldn't load the ${title.toLowerCase()}`} body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />}
          </StateCard>
        </PageContent>
      </>
    );
  }
  return <>{children()}</>;
}

/** Themed checkbox (accent fill, token border). */
export function Check({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <input
      type="checkbox" aria-label={label} checked={checked} disabled={disabled}
      onClick={(e) => e.stopPropagation()} onChange={(e) => onChange(e.target.checked)}
      className={cx('h-[16px] w-[16px] shrink-0 accent-accent', disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer')}
    />
  );
}

/** Two-line cell: main text over a small secondary line. */
export function Two({ main, sub, mono }: { main: ReactNode; sub?: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className={cx('truncate whitespace-nowrap leading-[20px] text-fg', mono ? 'font-mono text-[13px] font-medium' : 'text-[14px] font-medium')}>{main}</span>
      {sub != null && sub !== '' && <span className="truncate whitespace-nowrap text-[12px] leading-[16px] text-fg-2">{sub}</span>}
    </div>
  );
}

/** A printable A4-ish sheet: card on screen, plain page when printed (shell hidden via print:hidden on the header). */
export function PrintSheet({ title, subtitle, children, copy }: { title: string; subtitle?: string; children: ReactNode; copy?: string }) {
  return (
    <section className="flex w-full max-w-[900px] flex-col gap-[16px] rounded-t-card border border-line bg-surface p-[28px] text-fg print:max-w-none print:break-after-page print:border-0 print:p-0">
      <header className="flex items-start justify-between gap-[16px] border-b border-line-strong pb-[10px]">
        <div className="flex flex-col gap-[2px]">
          <h2 className="text-[18px] font-semibold leading-[24px]">{title}</h2>
          {subtitle && <p className="text-[12px] leading-[16px] text-fg-2">{subtitle}</p>}
        </div>
        {copy && <p className="text-[12px] font-medium uppercase tracking-[0.5px] text-fg-2">{copy}</p>}
      </header>
      {children}
    </section>
  );
}
