// Notification bell + panel (backend migration 042). Mounted in the desktop top nav (DesktopShell) and in the engineer's
// mobile app bar (src/ui/mobile.tsx AppBarMobile, every /jobs screen).
// Figma "Global · Notifications panel" 177:110497 → menu 177:110687: 420 wide, right-aligned 8px under the bell, scrim .4,
// popover surface (glass-strong, radius 20, shadow-popover, p-8), head 15/20 SemiBold.
//
// - Badge: unread count from GET /notifications/unread-count (polled every 30 s + on window focus); hidden at 0, "99+" above 99.
// - Panel: the newest 20 alerts (GET /notifications?page_size=20), fetched while open. Unread rows = brand-subtle fill, accent
//   dot, SemiBold title. Clicking a row marks it read (POST /notifications/:id/read) and opens `link` when it has one.
//   "Mark all read" = POST /notifications/read-all. Both invalidate the count and the list.
// - Keyboard: the panel takes focus when it opens (Tab reaches every row and button), Escape closes it (Popover's
//   useDismiss) and focus returns to the bell.
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconBell, IconBellCheck, IconChecks, IconCircleCheck } from '@tabler/icons-react';
import { useMarkAllRead, useMarkRead, useNotificationList, useUnreadCount, type NotificationRow } from '../api/notifications';
import { formatDateTime } from '../lib/format';
import { Button, IconButton } from '../ui/desktop/Button';
import { Ic, cx } from '../ui/desktop/Icon';
import { Popover, useAnchor } from '../ui/desktop/Popover';
import type { ListSort } from '../ui/desktop/SortMenu';
import { EmptyState, ErrorState, errorBody } from '../ui/desktop/States';
import { FormErrors } from '../ui/desktop/Feedback';

const PANEL_SIZE = 20;

/** "just now", "5 min ago", "3 h ago", "2 d ago", else the date. */
function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} d ago`;
  return formatDateTime(iso);
}

const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

export function NotificationBell({ variant = 'desktop' }: { variant?: 'desktop' | 'mobile' }) {
  const anchor = useAnchor<HTMLButtonElement>();
  const count = useUnreadCount();
  const unread = count.data?.unread ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  const close = anchor.close;
  const bellRef = anchor.ref;
  const closeAndFocus = useCallback(() => { close(); bellRef.current?.focus(); }, [close, bellRef]);

  const badge = unread > 0 && (
    <span
      data-testid="notification-badge"
      aria-hidden
      className={cx(
        'pointer-events-none absolute flex h-[18px] min-w-[18px] items-center justify-center rounded-t-button bg-danger px-[5px] font-mono text-[11px] font-semibold leading-[14px] text-fg-inverse',
        variant === 'desktop' ? 'right-[3px] top-[3px]' : 'right-[4px] top-[4px]',
      )}
    >
      {badgeText(unread)}
    </span>
  );

  return (
    <>
      {variant === 'desktop' ? (
        <IconButton ref={anchor.ref} label={label} onClick={anchor.toggle} aria-expanded={anchor.open} aria-haspopup="dialog" data-notification-bell>
          <Ic icon={IconBell} size={20} />
          {badge}
        </IconButton>
      ) : (
        <button
          ref={anchor.ref}
          type="button"
          aria-label={label}
          title={label}
          aria-expanded={anchor.open}
          aria-haspopup="dialog"
          data-notification-bell
          onClick={anchor.toggle}
          className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-fg-inverse hover:bg-inverse-raised"
        >
          <IconBell size={22} stroke={2} />
          {badge}
        </button>
      )}
      <Popover
        open={anchor.open}
        onClose={closeAndFocus}
        anchorRef={anchor.ref}
        align="end"
        scrim={0.4}
        width={variant === 'desktop' ? 420 : undefined}
        className={variant === 'mobile' ? 'w-[min(420px,calc(100vw-16px))]' : 'max-w-[calc(100vw-16px)]'}
        label="Notifications"
      >
        <NotificationPanel unread={unread} onClose={closeAndFocus} />
      </Popover>
    </>
  );
}

/** The alert list. Popover body on desktop / in the app bar; `asPage` = the engineer's full-screen Alerts tab (/jobs/alerts).
 *  `sort` = the page's Sort control choice (sent to the server; the popover omits it = newest first). */
export function NotificationPanel({ unread, onClose, asPage, sort }: { unread: number; onClose: () => void; asPage?: boolean; sort?: ListSort }) {
  const navigate = useNavigate();
  const list = useNotificationList(PANEL_SIZE, true, sort);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!asPage) panelRef.current?.focus(); }, [asPage]);

  const open = (n: NotificationRow) => {
    if (!n.read_at) markRead.mutate(n.id);
    // Only in-app paths are followed (the server writes route paths such as /p/jobs/<id>).
    if (n.link && n.link.startsWith('/')) {
      onClose();
      navigate(n.link);
    }
  };
  const anyUnread = unread > 0 || !!list.data?.rows.some((r) => !r.read_at);

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-testid="notification-panel"
      className={asPage
        ? 'flex flex-col gap-[2px] rounded-[10px] border border-line bg-surface p-[4px] focus:outline-none'
        : 'glass-strong flex max-h-[min(600px,calc(100vh-96px))] flex-col gap-[2px] overflow-clip rounded-t-popover p-[8px] shadow-popover focus:outline-none'}
    >
      <div className="flex w-full items-center gap-[8px] px-[12px] py-[8px]">
        <p className="min-w-0 flex-1 text-[15px] font-semibold leading-[20px] text-fg">
          Notifications
          {unread > 0 && <span className="ml-[8px] text-[12px] font-medium leading-[16px] text-fg-2">{unread} unread</span>}
        </p>
        <Button
          kind="ghost"
          className="h-[32px] px-[10px] text-[13px]"
          icon={<Ic icon={IconChecks} size={16} />}
          disabled={!anyUnread}
          busy={markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          Mark all read
        </Button>
      </div>
      {markAll.isError && <div className="px-[4px]"><FormErrors error={markAll.error} title="Couldn't mark them read" /></div>}
      {markRead.isError && <div className="px-[4px]"><FormErrors error={markRead.error} title="Couldn't mark it read" /></div>}

      <div className={asPage ? '' : 'min-h-0 flex-1 overflow-y-auto'}>
        {list.isPending ? (
          <div role="status" aria-label="Loading notifications" className="flex flex-col gap-[6px] p-[4px]">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex flex-col gap-[6px] rounded-t-field bg-subtle px-[12px] py-[10px]">
                <div className="h-[10px] w-[60%] animate-pulse rounded-[4px] bg-disabled" />
                <div className="h-[8px] w-[85%] animate-pulse rounded-[4px] bg-disabled" />
              </div>
            ))}
          </div>
        ) : list.isError ? (
          <div className="px-[12px] py-[20px]">
            <ErrorState title="Couldn't load notifications" body={errorBody(list.error)} onRetry={() => list.refetch()} retrying={list.isFetching} />
          </div>
        ) : list.data.rows.length === 0 ? (
          <div className="flex justify-center">
            <EmptyState icon={IconBellCheck} title="You're all caught up" body="New alerts for your work will appear here." className="py-[28px]" />
          </div>
        ) : (
          <ul aria-label="Latest notifications" className="flex flex-col gap-[2px]">
            {list.data.rows.map((n) => <NotificationItem key={n.id} n={n} onOpen={open} />)}
          </ul>
        )}
      </div>
      {list.data && list.data.total > list.data.rows.length && (
        <p className="px-[12px] pb-[4px] pt-[6px] text-[12px] leading-[16px] text-fg-muted">
          Showing the {sort === 'updated_asc' ? 'oldest' : 'newest'} {list.data.rows.length} of {list.data.total}.
        </p>
      )}
    </div>
  );
}

function NotificationItem({ n, onOpen }: { n: NotificationRow; onOpen: (n: NotificationRow) => void }) {
  const isUnread = !n.read_at;
  // a resolved task (e.g. the invoice was raised): kept for the record, labelled done; its link opens the result
  const done = n.resolved_at ? `Done${n.resolved_reason ? ` · ${n.resolved_reason}` : ''}` : null;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(n)}
        data-unread={isUnread || undefined}
        aria-label={`${isUnread ? 'Unread: ' : ''}${n.title}${done ? ` (${done})` : ''}`}
        className={cx(
          'flex w-full items-start gap-[10px] rounded-t-field px-[12px] py-[10px] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-line-focus',
          isUnread ? 'bg-brand-subtle hover:bg-subtle' : 'hover:bg-subtle',
        )}
      >
        <span className={cx('mt-[6px] h-[8px] w-[8px] shrink-0 rounded-full', isUnread ? 'bg-accent' : 'bg-transparent')} aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className={cx('text-[14px] leading-[20px]', isUnread ? 'font-semibold text-fg' : 'font-normal text-fg-2')}>{n.title}</span>
          {n.body && <span className="line-clamp-2 text-[12px] leading-[16px] text-fg-2">{n.body}</span>}
          {done && (
            <span data-resolved className="inline-flex items-center gap-[4px] text-[12px] font-medium leading-[16px] text-st-success-fg">
              <Ic icon={IconCircleCheck} size={14} />{done}
            </span>
          )}
          <time dateTime={n.created_at} title={formatDateTime(n.created_at)} className="text-[12px] leading-[16px] text-fg-muted">
            {relativeTime(n.created_at)}
          </time>
        </span>
      </button>
    </li>
  );
}
