// In-app notifications (backend migration 042, src/modules/notifications). Every role reads ONLY its own alerts;
// settings / outbox / run are SYSTEM_ADMIN. The generated schema.d.ts doesn't carry these routes yet, so the types are local.
//
//   GET  /notifications?page=&page_size=(<=100)&unread=true&sort=   newest first by default (sort = Sort control)
//   GET  /notifications/unread-count                         { unread }
//   GET  /notifications/nav-counts                           { unread, tabs } (bell + tab badges, 047)
//   POST /notifications/nav-seen { nav_key }                 the caller opened that tab
//   POST /notifications/:id/read                             the row (404 if it isn't the caller's)
//   POST /notifications/read-all                             { marked }
//   GET  /notifications/settings  · PUT /notifications/settings   (SYSTEM_ADMIN)
//   GET  /notifications/outbox?status=&page=&page_size=&sort=     (SYSTEM_ADMIN)
//   POST /notifications/run                                       (SYSTEM_ADMIN) { added, dispatched }
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { http } from './http';
import type { ListSort } from '../ui/desktop/SortMenu';

export type NotificationRow = {
  id: string;
  notif_type: string;
  title: string;
  body: string | null;
  entity_table: string | null;
  entity_id: string | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
  /** Task alerts (invoice to raise / due): set once the thing it asked for is done; the row is then also read. */
  resolved_at?: string | null;
  resolved_reason?: string | null;
};
export type NotificationPage = { rows: NotificationRow[]; total: number; unread: number; page: number; page_size: number };

export type NotificationChannel = 'EMAIL' | 'WHATSAPP' | 'SMS';
export type NotificationSettings = {
  notifications_enabled: boolean;
  po_followup_days: number;
  grn_followup_days: number;
  payment_reminder_days: number;
  notification_email_from: string | null;
  notification_email_from_name: string | null;
  notification_whatsapp_sender: string | null;
  notification_sms_sender_id: string | null;
  providers: Record<NotificationChannel, boolean>;
};
export type NotificationSettingsBody = Partial<Omit<NotificationSettings, 'providers'>>;

export const OUTBOX_STATUSES = ['SUPPRESSED', 'QUEUED', 'SENT', 'FAILED', 'SKIPPED'] as const;
export type OutboxStatus = typeof OUTBOX_STATUSES[number];
export type OutboxRow = {
  id: string;
  event_code: string;
  recipient_kind: string;
  recipient_name: string | null;
  status: OutboxStatus;
  status_reason: string | null;
  channel: string | null;
  entity_table: string | null;
  entity_id: string | null;
  payload: unknown;
  created_at: string;
  processed_at: string | null;
};
export type OutboxPage = { rows: OutboxRow[]; total: number; page: number; page_size: number };
export type OutboxQuery = { status?: OutboxStatus; page?: number; page_size?: number; sort?: ListSort };

// Nav badges (backend 047 + 051): GET /notifications/nav-counts = { unread, tabs, groups }.
//   tabs   = one count per SUB-TAB route (leaf), with the top-nav pill it sits under (`parent`);
//   groups = one per top-nav pill = the sum of its sub-tabs, so a pill and its sub-tabs always agree.
// The bell's unread number comes from the SAME response, so the bell and every badge agree.
export type NavTabCount = { key: string; parent: string; label: string; pending: number; fresh: number };
export type NavGroupCount = { key: string; pending: number; fresh: number };
export type NavCounts = { unread: number; tabs: NavTabCount[]; groups: NavGroupCount[] };

const k = {
  all: ['notifications'] as const,
  unread: ['notifications', 'nav-counts'] as const,
  list: (pageSize: number, sort?: ListSort) => ['notifications', 'list', pageSize, sort ?? null] as const,
  settings: ['notifications-admin', 'settings'] as const,
  outbox: (q: OutboxQuery) => ['notifications-admin', 'outbox', q] as const,
};

export const notificationsApi = {
  list: (pageSize: number, sort?: ListSort) =>
    http.get<NotificationPage>('/notifications', { params: { page: 1, page_size: pageSize, ...(sort ? { sort } : {}) } }).then((r) => r.data),
  unreadCount: () => http.get<{ unread: number }>('/notifications/unread-count').then((r) => r.data),
  navCounts: () => http.get<NavCounts>('/notifications/nav-counts').then((r) => r.data),
  navSeen: (navKey: string) => http.post<{ nav_key: string; seen_at: string }>('/notifications/nav-seen', { nav_key: navKey }).then((r) => r.data),
  markRead: (id: string) => http.post<NotificationRow>(`/notifications/${id}/read`, {}).then((r) => r.data),
  markAllRead: () => http.post<{ marked: number }>('/notifications/read-all', {}).then((r) => r.data),
  settings: () => http.get<NotificationSettings>('/notifications/settings').then((r) => r.data),
  saveSettings: (b: NotificationSettingsBody) => http.put<NotificationSettings>('/notifications/settings', b).then((r) => r.data),
  outbox: (q: OutboxQuery) => http.get<OutboxPage>('/notifications/outbox', {
    params: { ...(q.status ? { status: q.status } : {}), page: q.page ?? 1, page_size: q.page_size ?? 25, ...(q.sort ? { sort: q.sort } : {}) },
  }).then((r) => r.data),
  run: () => http.post<{ added: number; dispatched: number }>('/notifications/run', {}).then((r) => r.data),
};

const navCountsQuery = {
  queryKey: k.unread,
  queryFn: notificationsApi.navCounts,
  refetchInterval: 30_000,
  refetchOnWindowFocus: true,
  staleTime: 10_000,
};

/** Bell badge: unread alerts, read from the nav-counts response (polled every 30 s, on focus, and after every save). */
export const useUnreadCount = () => useQuery({ ...navCountsQuery, select: (r: NavCounts) => ({ unread: r.unread }) });

/** Sub-tab badges: exact sub-tab route -> its own count (leaves). */
export const useNavCounts = () => useQuery({
  ...navCountsQuery,
  select: (r: NavCounts) => Object.fromEntries(r.tabs.map((t) => [t.key, t])) as Record<string, NavTabCount>,
});

/** Top-nav pill badges: pill route -> the sum of its sub-tabs. */
export const useNavGroups = () => useQuery({
  ...navCountsQuery,
  select: (r: NavCounts) => Object.fromEntries((r.groups ?? []).map((g) => [g.key, g])) as Record<string, NavGroupCount>,
});

/**
 * The sub-tab (leaf) the user is looking at: the longest leaf route that equals the path or is a parent folder of it
 * (`/p/returns/supplier/abc` -> `/p/returns/supplier`, `/p/returns/abc` -> `/p/returns`), optionally only among the leaves of
 * one pill. Opening that sub-tab marks it seen.
 */
export function activeNavLeaf(pathname: string, counts: Record<string, NavTabCount> | undefined, pill?: string): string | undefined {
  let best: string | undefined;
  for (const t of Object.values(counts ?? {})) {
    if (pill && t.parent !== pill) continue;
    if ((pathname === t.key || pathname.startsWith(`${t.key}/`)) && (!best || t.key.length > best.length)) best = t.key;
  }
  return best;
}

/** The caller opened a tab: its badge clears (POST /notifications/nav-seen), then the counts refresh. */
export function useMarkNavSeen() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: notificationsApi.navSeen, onSettled: () => qc.invalidateQueries({ queryKey: k.unread }) });
}

export const NAV_COUNTS_KEY = k.unread;

/** The first `pageSize` alerts (the bell panel; newest first unless `sort` says otherwise); only fetched while the panel is open. */
export const useNotificationList = (pageSize: number, enabled: boolean, sort?: ListSort) => useQuery({
  queryKey: k.list(pageSize, sort),
  queryFn: () => notificationsApi.list(pageSize, sort),
  enabled,
  refetchOnWindowFocus: true,
});

function useInvalidateNotifications() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: k.all });
}

export function useMarkRead() {
  const invalidate = useInvalidateNotifications();
  return useMutation({ mutationFn: notificationsApi.markRead, onSettled: invalidate });
}

export function useMarkAllRead() {
  const invalidate = useInvalidateNotifications();
  return useMutation({ mutationFn: notificationsApi.markAllRead, onSettled: invalidate });
}

// ---- SYSTEM_ADMIN
export const useNotificationSettings = () => useQuery({ queryKey: k.settings, queryFn: notificationsApi.settings });
export const useOutbox = (q: OutboxQuery) =>
  useQuery({ queryKey: k.outbox(q), queryFn: () => notificationsApi.outbox(q), placeholderData: keepPreviousData });

export function useSaveNotificationSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.saveSettings,
    onSuccess: (data) => qc.setQueryData(k.settings, data),
    onSettled: () => qc.invalidateQueries({ queryKey: k.settings }),
  });
}

export function useRunReminders() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: notificationsApi.run,
    // a run can add in-app alerts for the admin too, and always adds outbox rows
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['notifications-admin', 'outbox'] }); void qc.invalidateQueries({ queryKey: k.all }); },
  });
}
