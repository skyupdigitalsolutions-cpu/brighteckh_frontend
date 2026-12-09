// BR-09 case action drawers (kit Drawer). Each posts to its endpoint; refusals show as plain text (FormErrors).
import { useEffect, useState } from 'react';
import { formatDate } from '../../lib/format';
import { Button, ChoiceChips, Drawer, FormErrors, InlineAlert, SelectField, SkeletonRows, TextAreaField, TextInput, useRequired, useToast } from '../../ui/desktop';
import { useEvidence } from '../supply/order/evidence';
import { EvidenceUpload } from '../supply/order/ui';
import {
  CHANNELS, COMM_TYPES, EVIDENCE_TYPES, supportApi, useCustomerJobs, useRepeatCandidates, useSupportMutation, type CaseDetail, type RepeatCandidate,
} from './api';
import { nice } from '../billing/api';

const Footer = ({ onClose, busy, label, disabled }: { onClose: () => void; busy: boolean; label: string; disabled?: boolean }) => <>
  <Button kind="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
  <Button type="submit" busy={busy} disabled={disabled}>{label}</Button>
</>;

export function MatchJobDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const toast = useToast();
  const [job, setJob] = useState('');
  const jobs = useCustomerJobs({ case_id: c.id, page_size: 100 }, open);
  const req = useRequired({ job: { label: 'Original job', value: job } });
  const m = useSupportMutation(() => supportApi.match(c.id, job));
  useEffect(() => { if (open) { setJob(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = jobs.data?.rows ?? [];
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Find the original repair job" subtitle={`${c.case_number} · ${c.customer_name ?? ''}`} missing={req.missing}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Original job matched' }); } }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Match job" disabled={!req.ok} />}>
      <InlineAlert tone="neutral" title="A case is matched once">The original invoice, delivery date and warranty are copied from this job and can't be changed later.</InlineAlert>
      {c.customer_reference && <p className="text-[14px] leading-[20px] text-fg-2">Customer reference: {c.customer_reference}</p>}
      <SelectField label="Original job" value={job} onChange={(e) => setJob(e.target.value)} {...req.bind('job')}
        placeholder={jobs.isPending ? 'Loading dispatched jobs…' : rows.length ? 'Pick the job' : 'This customer has no dispatched jobs'}>
        {rows.map((j) => <option key={j.job_id} value={j.job_id}>{j.job_number} · {j.assembly_name}{j.serial_number ? ` · S/N ${j.serial_number}` : ''} · {j.challan_number}{j.delivered_on ? ` · delivered ${formatDate(j.delivered_on)}` : ''}</option>)}
      </SelectField>
      <FormErrors error={m.error} />
    </Drawer>
  );
}

const ACTION_TEXT: Record<RepeatCandidate['action'], string> = {
  ATTACH: 'Already a repeat of the original job',
  LINK_AND_ATTACH: 'Will be linked as a repeat of the original job',
  OTHER_ORIGINAL: 'Repeat of a different job: cannot be used',
};

export function LinkRepeatDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const toast = useToast();
  const [pick, setPick] = useState<RepeatCandidate | null>(null);
  const [reason, setReason] = useState('');
  const q = useRepeatCandidates({ case_id: c.id, page_size: 100 }, open);
  const req = useRequired({
    job: { label: 'Returned unit', value: pick?.job_id },
    reason: { label: 'Return reason', value: reason, when: pick?.action === 'LINK_AND_ATTACH' },
  });
  const m = useSupportMutation(async () => {
    if (pick!.action === 'LINK_AND_ATTACH') await supportApi.repeatLink(pick!.job_id, { repeat_of_job_id: c.original_job_id!, return_reason: reason.trim() });
    return supportApi.attachRepeat(c.id, pick!.job_id);
  });
  useEffect(() => { if (open) { setPick(null); setReason(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = q.data?.rows ?? [];
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Link returned unit" subtitle={c.case_number} missing={req.missing} width={640}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Returned unit linked' }); } }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Link to case" disabled={!req.ok} />}>
      <InlineAlert tone="neutral" title="The returned unit needs its own job">
        Register it through normal inward (new JIN, verify the unit) first. Jobs of this customer created after the original dispatch are listed here.
      </InlineAlert>
      {q.isPending ? <SkeletonRows rows={3} widths={[120, 260]} /> : rows.length === 0 ? (
        <p className="text-[14px] leading-[20px] text-fg-2">No candidate jobs. Create the inward for the returned unit first.</p>
      ) : (
        <div role="radiogroup" aria-label="Returned unit" className="flex flex-col gap-[6px]">
          {rows.map((r) => {
            const disabled = r.action === 'OTHER_ORIGINAL';
            const on = pick?.job_id === r.job_id;
            return (
              <button key={r.job_id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => setPick(r)}
                className={`flex w-full flex-col items-start gap-[2px] rounded-[12px] border px-[12px] py-[10px] text-left ${on ? 'border-line-strong bg-subtle' : 'border-line'} ${disabled ? 'cursor-not-allowed opacity-50' : 'hover:bg-subtle'}`}>
                <span className="text-[14px] font-medium leading-[20px] text-fg"><span className="font-mono text-[13px]">{r.job_number}</span> · {r.jin_number} · {r.assembly_name}{r.serial_number ? ` · S/N ${r.serial_number}` : ''}</span>
                <span className="text-[12px] leading-[16px] text-fg-2">{ACTION_TEXT[r.action]}{r.repeat_ref ? ` (${r.repeat_ref})` : ''} · created {formatDate(r.created_at)}</span>
              </button>
            );
          })}
        </div>
      )}
      {pick?.action === 'LINK_AND_ATTACH' && (
        <TextAreaField label="Return reason" rows={2} placeholder="Why the customer sent the unit back" value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
      )}
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function CommunicationDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const toast = useToast();
  const [type, setType] = useState<(typeof COMM_TYPES)[number] | null>(null);
  const [channel, setChannel] = useState('');
  const [summary, setSummary] = useState('');
  const req = useRequired({
    type: { label: 'Message type', value: type, message: 'Pick one' },
    channel: { label: 'Channel', value: channel },
    summary: { label: 'Summary', value: summary },
  });
  const m = useSupportMutation(() => supportApi.communicate(c.id, { comm_type: type!, channel, summary: summary.trim() }));
  useEffect(() => { if (open) { setType(null); setChannel(''); setSummary(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Record customer message" subtitle={c.case_number} missing={req.missing}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Message recorded' }); } }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record" disabled={!req.ok} />}>
      <ChoiceChips label="Message type" required value={type} onChange={setType} error={req.error('type')} options={COMM_TYPES.map((v) => ({ value: v, label: nice(v) }))}
        helper="A resolution message after the decision is needed to close the case." />
      <SelectField label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Pick one" {...req.bind('channel')}>
        {CHANNELS.map((x) => <option key={x} value={x}>{nice(x)}</option>)}
      </SelectField>
      <TextAreaField label="Summary" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} {...req.bind('summary')} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function EvidenceDrawer({ open, onClose, c, decisionId }: { open: boolean; onClose: () => void; c: CaseDetail; decisionId: string | null }) {
  const toast = useToast();
  const [type, setType] = useState('');
  const [by, setBy] = useState<'CUSTOMER' | 'STAFF' | null>(null);
  const [desc, setDesc] = useState('');
  const [link, setLink] = useState(false);
  const ev = useEvidence();
  const req = useRequired({
    type: { label: 'Evidence type', value: type },
    by: { label: 'From', value: by, message: 'Pick one' },
    file: { label: 'File', value: ev.uri },
  });
  const m = useSupportMutation(() => supportApi.evidence(c.id, {
    evidence_type: type, file_uri: ev.uri!, file_name: ev.ev?.name ?? 'file', submitted_by_kind: by!,
    ...(desc.trim() ? { description: desc.trim() } : {}), ...(link && decisionId ? { claim_decision_id: decisionId } : {}),
  }));
  useEffect(() => { if (open) { setType(''); setBy(null); setDesc(''); setLink(false); ev.clear(); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = req.ok && !ev.busy;
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Add evidence" subtitle={c.case_number} missing={req.missing}
      onSubmit={() => { if (!ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Evidence added' }); } }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Add evidence" disabled={!ok} />}>
      <SelectField label="Evidence type" value={type} onChange={(e) => setType(e.target.value)} placeholder="Pick one" {...req.bind('type')}>
        {EVIDENCE_TYPES.map((x) => <option key={x} value={x}>{nice(x)}</option>)}
      </SelectField>
      <ChoiceChips label="From" required value={by} onChange={setBy} error={req.error('by')} options={[{ value: 'CUSTOMER', label: 'Customer' }, { value: 'STAFF', label: 'Our staff' }]} />
      <EvidenceUpload label="File" required prompt="Upload a photo, video, email or PDF" evidence={ev} error={req.error('file')} />
      <TextInput label="Description (optional)" value={desc} onChange={(e) => setDesc(e.target.value)} />
      {decisionId && <ChoiceChips label="Supports the current decision?" value={link ? 'Y' : 'N'} onChange={(v) => setLink(v === 'Y')} options={[{ value: 'N', label: 'No' }, { value: 'Y', label: 'Yes' }]} />}
      <p className="text-[12px] leading-[16px] text-fg-2">Evidence can't be edited or removed once added.</p>
      <FormErrors error={m.error} />
    </Drawer>
  );
}

export function FeedbackDrawer({ open, onClose, c }: { open: boolean; onClose: () => void; c: CaseDetail }) {
  const toast = useToast();
  const [rating, setRating] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const req = useRequired({ any: { label: 'Rating or comment', value: rating || comment.trim() } });
  const m = useSupportMutation(() => supportApi.feedback(c.id, { ...(rating ? { rating: Number(rating) } : {}), ...(comment.trim() ? { comment: comment.trim() } : {}) }));
  useEffect(() => { if (open) { setRating(null); setComment(''); req.reset(); m.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Drawer open={open} onClose={onClose} busy={m.isPending} title="Customer feedback" subtitle={c.case_number} missing={req.missing}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate(undefined, { onSuccess: () => { onClose(); toast({ title: 'Feedback recorded' }); } }); }}
      footer={<Footer onClose={onClose} busy={m.isPending} label="Record" disabled={!req.ok} />}>
      <ChoiceChips label="Rating" value={rating} onChange={setRating} options={['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: `${v} / 5` }))} />
      <TextAreaField label="Comment" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
      <FormErrors error={m.error} />
    </Drawer>
  );
}
