// Shared bits of the master-data screens: status tab strip, read-only facts, the approver notice and the approve / reject box.
import { useState, type ReactNode } from 'react';
import { IconCheck, IconX } from '@tabler/icons-react';
import { Badge, Button, FormErrors, Ic, InlineAlert, TextAreaField } from '../../ui/desktop';
import { ROLE_NAME, statusLabel, statusTone } from './api';

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)} label={statusLabel(status)} />;
}

/** Tab strip with counts; `value` '' = all. */
export function StatusStrip<V extends string>({ value, onChange, options, counts }: {
  value: V | ''; onChange: (v: V | '') => void; options: { value: V; label: string }[]; counts?: Record<string, number>;
}) {
  const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  const item = (v: V | '', label: string, n?: number) => (
    <button
      key={v || 'all'}
      type="button"
      role="tab"
      aria-selected={value === v}
      onClick={() => onChange(v)}
      className={`rounded-full px-[12px] py-[6px] text-[14px] leading-[20px] ${value === v ? 'bg-brand-subtle font-medium text-fg' : 'text-fg-2 hover:bg-subtle'}`}
    >
      {label}{n !== undefined && <span className="ml-[6px] text-fg-2">{n}</span>}
    </button>
  );
  return (
    <div role="tablist" className="flex flex-wrap items-center gap-[4px]">
      {options.map((o) => item(o.value, o.label, counts?.[o.value]))}
      {item('', 'All', all)}
    </div>
  );
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid w-full grid-cols-[170px_1fr] gap-x-[12px] gap-y-[8px] text-[14px] leading-[20px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-fg-2">{k}</dt>
          <dd className="min-w-0 break-words text-fg">{v === null || v === undefined || v === '' ? '—' : v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Who approves this master here; when nobody is configured, say so (approval is blocked, never defaulted). */
export function ApproverNotice({ noun, role, canApprove }: { noun: string; role: string | null | undefined; canApprove: boolean }) {
  if (role === undefined) return null;
  if (!role) {
    return (
      <InlineAlert tone="progress" title={`${noun[0].toUpperCase()}${noun.slice(1)} approval isn't set up yet`}>
        A System Admin must choose who approves new {noun}s (Settings › Authorisers). Until then new {noun}s stay pending approval.
      </InlineAlert>
    );
  }
  return (
    <p className="text-[14px] leading-[20px] text-fg-2">
      New {noun}s are approved by <span className="font-medium text-fg">{ROLE_NAME[role] ?? role}</span>{canApprove ? ' — that is you.' : '.'}
    </p>
  );
}

/** Approve (optional note) / reject (reason required) for a pending record. */
export function DecisionBox({ noun, rejectLabel = 'Reject', onDecide, busy, error }: {
  noun: string; rejectLabel?: string; busy: boolean; error: unknown;
  onDecide: (approve: boolean, text?: string) => void;
}) {
  const [mode, setMode] = useState<'approve' | 'reject' | null>(null);
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  if (!mode) {
    return (
      <div className="flex w-full flex-col gap-[8px]" data-testid="decision-box">
        <p className="text-[14px] font-medium leading-[20px] text-fg">Your decision</p>
        <div className="flex gap-[8px]">
          <Button kind="primary" icon={<Ic icon={IconCheck} size={18} />} onClick={() => setMode('approve')}>Approve</Button>
          <Button kind="secondary" icon={<Ic icon={IconX} size={18} />} onClick={() => setMode('reject')}>{rejectLabel}</Button>
        </div>
      </div>
    );
  }
  const reject = mode === 'reject';
  const missing = reject && !text.trim();
  return (
    <div className="flex w-full flex-col gap-[10px] rounded-t-md border border-line bg-subtle p-[12px]" data-testid="decision-box">
      <TextAreaField
        label={reject ? 'Reason' : 'Note (optional)'}
        required={reject}
        rows={2}
        maxLength={500}
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={tried && missing ? 'Say why, so the creator can fix it' : null}
        helper={reject ? `Shown to whoever created the ${noun}; they can fix it and resubmit.` : undefined}
      />
      <div className="flex justify-end gap-[8px]">
        <Button kind="secondary" onClick={() => { setMode(null); setText(''); setTried(false); }} disabled={busy}>Cancel</Button>
        <Button
          kind={reject ? 'danger' : 'primary'}
          busy={busy}
          disabled={missing}
          onClick={() => { setTried(true); if (!missing) onDecide(!reject, text.trim() || undefined); }}
        >
          {reject ? `Confirm ${rejectLabel.toLowerCase()}` : `Approve ${noun}`}
        </Button>
      </div>
      <FormErrors error={error} title="The decision wasn't saved" />
    </div>
  );
}
