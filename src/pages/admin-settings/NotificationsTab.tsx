// AST · Notifications (backend migration 042) — /a/settings/notifications, SYSTEM_ADMIN. No Figma frame: kit build in the
// Settings card style (SCard / SField / InlineNumber / Note).
//
// DATA: GET / PUT /notifications/settings (the admin's company, from the token — no company switcher), GET /notifications/outbox
// (?status=&page=&page_size=&sort=, Sort control default newest first), POST /notifications/run.
// - "Send external notifications" OFF = every external message is only logged to the outbox (status SUPPRESSED).
// - Reminder days: whole numbers 1-90 (server rule). Sender identities: optional; empty = cleared (null).
// - Provider credentials are server environment keys: shown read-only as configured / not configured per channel.
// - Nothing on this tab is mandatory, so no required markers.
import { useState } from 'react';
import { IconInbox, IconPlayerPlay } from '@tabler/icons-react';
import {
  Badge, Button, EmptyState, ErrorState, FormErrors, Ic, Pagination, Select, StateCard, cx, errorBody,
} from '../../ui/desktop';
import {
  OUTBOX_STATUSES, useNotificationSettings, useOutbox, useRunReminders, useSaveNotificationSettings,
  type NotificationChannel, type NotificationSettings, type NotificationSettingsBody, type OutboxRow, type OutboxStatus,
} from '../../api/notifications';
import type { Tone } from '../../lib/tones';
import { enumLabel, formatDateTime } from '../../lib/format';
import { useSortControl } from '../../ui/desktop/listSort';
import { CardsSkeleton, FixAlert, InlineNumber, Note, Pair, SCard, SField, SavedAlert } from './local';

type Form = {
  notifications_enabled: boolean;
  po_followup_days: string;
  grn_followup_days: string;
  payment_reminder_days: string;
  notification_email_from: string;
  notification_email_from_name: string;
  notification_whatsapp_sender: string;
  notification_sms_sender_id: string;
};

const DAY_FIELDS = [
  ['po_followup_days', 'PO follow-up', 'A released PO with no supplier acknowledgement after this many days gets a follow-up (repeats every period).'],
  ['grn_followup_days', 'GRN pending', 'An acknowledged / shipped PO with nothing received, or a GRN not yet posted, after this many days.'],
  ['payment_reminder_days', 'Payment reminder', 'Heads-up when an invoice falls due within this many days; overdue reminder every this many days after the due date.'],
] as const;

const SENDER_FIELDS = [
  ['notification_email_from', 'Email sender address', 'e.g. alerts@yourcompany.in'],
  ['notification_email_from_name', 'Email sender name', 'e.g. Brightech JMS'],
  ['notification_whatsapp_sender', 'WhatsApp sender number', 'e.g. +91 98450 00000'],
  ['notification_sms_sender_id', 'SMS sender ID', 'e.g. BRTECH'],
] as const;

const CHANNEL_LABEL: Record<NotificationChannel, string> = { EMAIL: 'Email', WHATSAPP: 'WhatsApp', SMS: 'SMS' };

const toForm = (s: NotificationSettings): Form => ({
  notifications_enabled: s.notifications_enabled,
  po_followup_days: String(s.po_followup_days),
  grn_followup_days: String(s.grn_followup_days),
  payment_reminder_days: String(s.payment_reminder_days),
  notification_email_from: s.notification_email_from ?? '',
  notification_email_from_name: s.notification_email_from_name ?? '',
  notification_whatsapp_sender: s.notification_whatsapp_sender ?? '',
  notification_sms_sender_id: s.notification_sms_sender_id ?? '',
});

const validDays = (v: string) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 90;

export function NotificationsTab() {
  const q = useNotificationSettings();
  return (
    <>
      {q.isPending ? <CardsSkeleton titles={['External notifications', 'Sender identity']} /> : q.isError ? (
        <StateCard>
          <ErrorState title="Couldn't load the notification settings" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
        </StateCard>
      ) : <SettingsForm data={q.data} />}
      <OutboxCard />
    </>
  );
}

function SettingsForm({ data }: { data: NotificationSettings }) {
  const [form, setForm] = useState<Form>(() => toForm(data));
  const [savedNow, setSavedNow] = useState(false);
  const save = useSaveNotificationSettings();
  const base = toForm(data);
  const set = <K extends keyof Form>(key: K, v: Form[K]) => { setForm((f) => ({ ...f, [key]: v })); setSavedNow(false); };

  const errors: Partial<Record<keyof Form, string>> = {};
  for (const [key, label] of DAY_FIELDS) {
    if (!validDays(form[key])) errors[key] = `${label}: whole days from 1 to 90.`;
  }
  const errorList = Object.values(errors);

  const body: NotificationSettingsBody = {};
  if (form.notifications_enabled !== base.notifications_enabled) body.notifications_enabled = form.notifications_enabled;
  for (const [key] of DAY_FIELDS) if (form[key].trim() !== base[key]) body[key] = Number(form[key]);
  for (const [key] of SENDER_FIELDS) if (form[key].trim() !== base[key]) body[key] = form[key].trim() || null;
  const dirty = Object.keys(body).length > 0;

  const onSave = () => save.mutate(body, {
    onSuccess: (s) => { setForm(toForm(s)); setSavedNow(true); },
  });

  return (
    <>
      <div className="flex w-full items-center gap-[10px] overflow-clip rounded-[30px] border border-glass-border glass-strong px-[10px] py-[8px]">
        <p className="min-w-0 truncate px-[8px] text-[14px] font-medium leading-[20px] text-fg">Your company · from your login</p>
        <div className="h-px min-w-0 flex-1" />
        <Button kind="secondary" onClick={() => { setForm(base); save.reset(); }} disabled={!dirty || save.isPending}>Discard</Button>
        <Button onClick={onSave} disabled={!dirty || errorList.length > 0} busy={save.isPending}>Save changes</Button>
      </div>
      {savedNow && <SavedAlert title="Notification settings saved">The new values apply to the next reminder run.</SavedAlert>}
      <FormErrors error={save.error} title="The notification settings weren't saved" />
      {dirty && <FixAlert errors={errorList} />}

      <div className="flex w-full items-stretch gap-[16px]">
        <SCard title="External notifications">
          <div className="flex w-full items-start gap-[12px] border-b border-line pb-[12px]">
            <div className="flex min-w-px flex-1 flex-col gap-[2px]">
              <p id="notif-enabled-label" className="text-[14px] font-medium leading-[20px] text-fg">Send external notifications (email / WhatsApp / SMS)</p>
              <p id="notif-enabled-help" className="text-[12px] leading-[16px] text-fg-2">Off = messages are only logged to the outbox</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.notifications_enabled}
              aria-labelledby="notif-enabled-label"
              aria-describedby="notif-enabled-help"
              onClick={() => set('notifications_enabled', !form.notifications_enabled)}
              className={cx(
                'relative h-[28px] w-[48px] shrink-0 rounded-t-button transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-line-focus',
                form.notifications_enabled ? 'bg-accent' : 'bg-line-strong',
              )}
            >
              <span className={cx('absolute top-[3px] h-[22px] w-[22px] rounded-t-button bg-fg-on-accent transition-all', form.notifications_enabled ? 'left-[23px]' : 'left-[3px]')} />
            </button>
          </div>
          {DAY_FIELDS.map(([key, label, sub]) => (
            <InlineNumber key={key} label={label} sub={sub} unit="days" value={form[key]} onChange={(v) => set(key, v)} error={errors[key]} />
          ))}
          <Note>In-app alerts (the bell) are always on. These settings only control messages sent outside the app.</Note>
        </SCard>

        <SCard title="Sender identity">
          <Pair>
            <SField label={SENDER_FIELDS[0][1]} placeholder={SENDER_FIELDS[0][2]} value={form.notification_email_from} onChange={(e) => set('notification_email_from', e.target.value)} />
            <SField label={SENDER_FIELDS[1][1]} placeholder={SENDER_FIELDS[1][2]} value={form.notification_email_from_name} onChange={(e) => set('notification_email_from_name', e.target.value)} />
          </Pair>
          <Pair>
            <SField label={SENDER_FIELDS[2][1]} placeholder={SENDER_FIELDS[2][2]} value={form.notification_whatsapp_sender} onChange={(e) => set('notification_whatsapp_sender', e.target.value)} />
            <SField label={SENDER_FIELDS[3][1]} placeholder={SENDER_FIELDS[3][2]} mono value={form.notification_sms_sender_id} onChange={(e) => set('notification_sms_sender_id', e.target.value)} />
          </Pair>
          <p className="text-[12px] leading-[16px] text-fg-2">Leave a field empty to clear it.</p>

          <div className="flex w-full flex-col gap-[8px] border-t border-line pt-[12px]">
            <p className="text-[14px] font-medium leading-[20px] text-fg">Provider credentials</p>
            <ul aria-label="Provider credentials" className="flex w-full flex-col gap-[6px]">
              {(Object.keys(CHANNEL_LABEL) as NotificationChannel[]).map((ch) => {
                const ok = !!data.providers?.[ch];
                return (
                  <li key={ch} className="flex w-full items-center gap-[10px] rounded-[12px] bg-subtle px-[12px] py-[8px]">
                    <span className="min-w-px flex-1 text-[14px] leading-[20px] text-fg">{CHANNEL_LABEL[ch]}</span>
                    <Badge tone={ok ? 'success' : 'neutral'} label={ok ? 'CONFIGURED' : 'NOT CONFIGURED'} />
                  </li>
                );
              })}
            </ul>
            <Note>Credentials are server settings and can't be changed here. A channel without credentials logs its messages as skipped.</Note>
          </div>
        </SCard>
      </div>
    </>
  );
}

const OUTBOX_PAGE = 25;
const STATUS_TONE: Record<OutboxStatus, Tone> = { SUPPRESSED: 'neutral', QUEUED: 'progress', SENT: 'success', FAILED: 'blocked', SKIPPED: 'neutral' };
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses', text: 'All statuses' },
  ...OUTBOX_STATUSES.map((s) => ({ value: s, label: enumLabel(s), text: enumLabel(s) })),
];

function OutboxCard() {
  const [status, setStatus] = useState<OutboxStatus | ''>('');
  const [page, setPage] = useState(1);
  const [openSel, setOpenSel] = useState(false);
  const sortC = useSortControl('admin.notification-outbox', { onChange: () => setPage(1) });
  const q = useOutbox({ status: status || undefined, page, page_size: OUTBOX_PAGE, sort: sortC.sort });
  const run = useRunReminders();
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / OUTBOX_PAGE)) : 1;

  return (
    <SCard
      title="Outbox"
      right={(
        <div className="flex items-center gap-[10px]">
          <div className={cx('flex h-[36px] w-[180px] items-center rounded-[12px] border border-line-strong bg-surface', openSel && 'ring-inside-brand')}>
            <Select
              aria-label="Outbox status"
              value={status}
              onChange={(v) => { setStatus(v as OutboxStatus | ''); setPage(1); }}
              onOpenChange={setOpenSel}
              options={STATUS_OPTIONS}
              className="h-full w-full gap-[8px] rounded-[12px] pl-[12px] pr-[10px] focus-visible:ring-inside-brand"
              valueClassName="text-[14px] leading-[20px] text-fg"
            />
          </div>
          <Button kind="secondary" icon={<Ic icon={IconPlayerPlay} size={18} />} busy={run.isPending} onClick={() => run.mutate()}>Run reminders now</Button>
          {sortC.control}
        </div>
      )}
    >
      {run.isSuccess && (
        <SavedAlert title="Reminders run">
          {run.data.added} new message{run.data.added === 1 ? '' : 's'} added, {run.data.dispatched} processed.
        </SavedAlert>
      )}
      <FormErrors error={run.error} title="The reminders didn't run" />
      {q.isPending ? (
        <div role="status" aria-label="Loading the outbox" className="flex w-full flex-col gap-[6px]">
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="h-[30px] w-full animate-pulse rounded-[8px] bg-subtle" />)}
        </div>
      ) : q.isError ? (
        <div className="flex w-full justify-center py-[24px]">
          <ErrorState title="Couldn't load the outbox" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} />
        </div>
      ) : q.data.rows.length === 0 ? (
        <div className="flex w-full justify-center">
          <EmptyState
            icon={IconInbox}
            title={status ? `No ${enumLabel(status).toLowerCase()} messages` : 'The outbox is empty'}
            body="Messages appear here when a reminder or event is due for someone outside the app."
          />
        </div>
      ) : (
        <div role="table" aria-label="Outbox messages" className={cx('flex w-full flex-col overflow-x-auto', q.isPlaceholderData && 'opacity-60')}>
          <div role="row" className="flex w-full min-w-[900px] items-center gap-[10px] rounded-[14px] bg-subtle px-[10px] py-[8px] text-[12px] font-medium leading-[16px] text-fg-2">
            <span role="columnheader" className="w-[150px] shrink-0">Created</span>
            <span role="columnheader" className="w-[200px] shrink-0">Event</span>
            <span role="columnheader" className="w-[180px] shrink-0">Recipient</span>
            <span role="columnheader" className="w-[90px] shrink-0">Channel</span>
            <span role="columnheader" className="w-[120px] shrink-0">Status</span>
            <span role="columnheader" className="min-w-px flex-1">Reason</span>
          </div>
          {q.data.rows.map((r) => <OutboxLine key={r.id} r={r} />)}
        </div>
      )}
      {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage} />}
      <Note>SUPPRESSED = external sending was off; SKIPPED = no contact, address, approved template or provider credentials for that channel; the reason column says which.</Note>
    </SCard>
  );
}

function OutboxLine({ r }: { r: OutboxRow }) {
  return (
    <div role="row" className="flex w-full min-w-[900px] items-center gap-[10px] border-b border-line px-[10px] py-[10px] text-[13px] leading-[18px]">
      <span role="cell" className="w-[150px] shrink-0 text-fg-2">{formatDateTime(r.created_at)}</span>
      <span role="cell" className="w-[200px] shrink-0 truncate font-mono text-fg" title={r.event_code}>{enumLabel(r.event_code)}</span>
      <span role="cell" className="w-[180px] shrink-0 truncate text-fg" title={r.recipient_name ?? undefined}>
        {r.recipient_name ?? '—'} <span className="text-fg-muted">· {enumLabel(r.recipient_kind).toLowerCase()}</span>
      </span>
      <span role="cell" className="w-[90px] shrink-0 text-fg-2">{r.channel ? (CHANNEL_LABEL[r.channel as NotificationChannel] ?? r.channel) : '—'}</span>
      <span role="cell" className="w-[120px] shrink-0"><Badge tone={STATUS_TONE[r.status] ?? 'neutral'} label={enumLabel(r.status)} /></span>
      <span role="cell" className="min-w-px flex-1 truncate text-fg-2" title={r.status_reason ?? undefined}>{r.status_reason ?? '—'}</span>
    </div>
  );
}
