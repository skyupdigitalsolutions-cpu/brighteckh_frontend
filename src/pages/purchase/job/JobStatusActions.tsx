// 041 · Job hold / resume / cancel (PURCHASE). Header action on the job workspace.
//   Hold   (reason) → ON_HOLD: nothing moves the job until it is resumed (server + DB enforce it).
//   Resume          → back to the status it was held from.
//   Cancel (reason) → CANCELLED, terminal. The server refuses while the job is invoiced, dispatched, holds parts or
//                      reservations, has an open supplier PO or an open session, and says which (plain text).
import { useState } from 'react';
import { IconPlayerPause, IconPlayerPlay, IconX } from '@tabler/icons-react';
import { Button, Drawer, FormErrors, Ic, InlineAlert, TextAreaField, useRequired } from '../../../ui/desktop';
import { useJobStatusAction } from '../api';

type Mode = 'hold' | 'cancel' | null;

export function JobStatusActions({ jobId, jobNumber, status, cancelBlocker = null }: { jobId: string; jobNumber: string; status: string; cancelBlocker?: string | null }) {
  const [mode, setMode] = useState<Mode>(null);
  const [reason, setReason] = useState('');
  const m = useJobStatusAction(jobId);
  const req = useRequired({ reason: { label: 'Reason', value: reason, message: mode === 'hold' ? 'Say why the job is on hold' : 'Say why the job is cancelled' } });
  const close = () => { setMode(null); setReason(''); req.reset(); m.reset(); };
  if (status === 'CANCELLED' || status === 'CLOSED') return null;
  const held = status === 'ON_HOLD';
  // pre-flight (server): hold is refused while the unit is with an external vendor (052); cancel says what is still in flight (041)
  const holdBlocker = status === 'OUTSOURCED' ? 'The unit is with an external vendor; receive it back before putting the job on hold.' : null;
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-[8px]">
      {held ? (
        <Button kind="secondary" busy={m.isPending && !mode} icon={<Ic icon={IconPlayerPlay} size={18} />} data-testid="job-resume"
          onClick={() => m.mutate({ action: 'resume' })}>Resume job</Button>
      ) : (
        <Button kind="secondary" icon={<Ic icon={IconPlayerPause} size={18} />} data-testid="job-hold" disabled={!!holdBlocker} title={holdBlocker ?? undefined} onClick={() => setMode('hold')}>Put on hold</Button>
      )}
      <Button kind="ghost" icon={<Ic icon={IconX} size={18} />} data-testid="job-cancel" disabled={!!cancelBlocker} title={cancelBlocker ?? undefined}
        onClick={() => setMode('cancel')}>Cancel job</Button>
      {(cancelBlocker || holdBlocker) && (
        <p data-testid="job-status-blocker" className="w-full max-w-[420px] text-right text-[12px] leading-[16px] text-fg-2">
          {holdBlocker ?? `Can't cancel yet: ${cancelBlocker}`}
        </p>
      )}
      {!mode && m.error ? <FormErrors error={m.error} title="The job wasn't resumed" /> : null}
      <Drawer
        open={mode !== null}
        onClose={close}
        busy={m.isPending}
        width={520}
        bodyGap={16}
        title={mode === 'hold' ? 'Put job on hold' : 'Cancel job'}
        subtitle={jobNumber}
        missing={req.missing}
        onSubmit={() => {
          if (!req.ok || !mode) { req.showAll(); return; }
          m.mutate({ action: mode, reason: reason.trim() }, { onSuccess: close });
        }}
        footer={(
          <>
            <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
            <Button kind={mode === 'cancel' ? 'danger' : 'primary'} type="submit" busy={m.isPending} disabled={!req.ok}>
              {mode === 'hold' ? 'Put on hold' : 'Cancel job'}
            </Button>
          </>
        )}
      >
        <InlineAlert tone={mode === 'cancel' ? 'blocked' : 'progress'} title={mode === 'hold' ? 'Work stops until you resume it' : 'This cannot be undone'}>
          {mode === 'hold'
            ? 'The engineer is told. No assignment, inspection, repair, test or parts issue can start while the job is on hold.'
            : 'A cancelled job never changes again. Parts, reservations, open purchase orders and invoices must be cleared first.'}
        </InlineAlert>
        <TextAreaField label="Reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
        <FormErrors error={m.error} title={mode === 'hold' ? "The job wasn't put on hold" : "The job wasn't cancelled"} />
      </Drawer>
    </div>
  );
}
