// Figma "D·P2b · JIN detail · assign engineer" 177:103201 → kit Drawer variant="side" 177:103290 (480 wide).
// Body: success Inline alert "Unit verified · Job … created" (only right after verify) · "Choose an engineer"
// (Desktop/H3) · engineer option cards = kit LookupRadioList over engineerSource (GET /lookups/engineers: active
// ENGINEERs; sub-line "n open jobs · n awaiting custody").
// Footer (flex-col gap 12, buttons hug): primary "Assign to <name>" with check icon + ghost "Assign later".
// POST /jobs/{id}/assign { engineer_id, reassignment_reason? } → assignment row, response PENDING until the
// engineer acknowledges custody (spec note 37:1424).
// C1 (23 Dec 2026): two tabs, Internal engineers (this list) / External engineers (ExternalAssign: send-out to the engineer's vendor).
// The reassignment reason field appears when the job already has a current assignment and is then mandatory (the API
// refuses a reassignment without it). Submit stays disabled until an engineer (and that reason) is given.
import { useState } from 'react';
import { IconCheck } from '@tabler/icons-react';
import { Button, Drawer, FormErrors, Ic, InlineAlert, LookupRadioList, TextInput, useRequired } from '../../../../ui/desktop';
import { engineerSource, useAssignEngineer, useEngineersByIds, useJob, type EngineerLookupRow } from '../../api';
import { shortId } from './local';
import { EngineerKindTabs, useExternalAssign, type EngineerKind } from '../../outsourcing/ExternalAssign';

export function AssignEngineerDrawer({ open, onClose, jobId, jobNumber, unitText, created, onAssigned }: {
  open: boolean;
  onClose: () => void;
  jobId: string;
  jobNumber: string;
  /** "unit 3 of JIN-BLR-000061" */
  unitText: string;
  /** Present right after verify: "3 of 3 units on JIN-… now have Job IDs." */
  created?: { verified: number; total: number; jin: string };
  onAssigned?: (engineerName: string) => void;
}) {
  const [engineer, setEngineer] = useState<EngineerLookupRow | null>(null);
  const [kind, setKind] = useState<EngineerKind>('internal');
  const ext = useExternalAssign(jobId, open && kind === 'external');
  const [reason, setReason] = useState('');
  const job = useJob(jobId);
  const assign = useAssignEngineer(jobId);
  const current = job.data?.current_assignment ?? null;
  const currentEng = useEngineersByIds([current?.engineer_id]);
  const currentName = current ? currentEng.data?.[current.engineer_id]?.full_name : undefined;
  const req = useRequired({
    engineer: { label: 'Engineer', value: engineer?.id, message: 'Choose an engineer' },
    reason: { label: 'Reassignment reason', value: reason, when: !!current, message: 'Say why the job moves to another engineer' },
  });

  const reset = () => { assign.reset(); setEngineer(null); setReason(''); setKind('internal'); req.reset(); };
  const close = () => { reset(); onClose(); };
  const submit = () => {
    if (kind === 'external') { ext.submit((name) => { reset(); onAssigned?.(name); onClose(); }); return; }
    if (!req.ok || !engineer) { req.showAll(); return; }
    const name = engineer.full_name;
    assign.mutate(
      { engineer_id: engineer.id, ...(reason.trim() ? { reassignment_reason: reason.trim() } : {}) },
      { onSuccess: () => { reset(); onAssigned?.(name); onClose(); } },
    );
  };

  return (
    <Drawer
      variant="side"
      open={open}
      onClose={close}
      busy={assign.isPending || ext.pending}
      title="Assign engineer"
      subtitle={`${jobNumber} · ${unitText}`}
      onSubmit={submit}
      missing={kind === 'external' ? ext.missing : req.missing}
      footer={
        <div className="flex w-full flex-col items-start gap-[12px]">
          {kind === 'internal' && <FormErrors error={assign.error} />}
          {kind === 'external' ? (
            <Button kind="primary" type="submit" busy={ext.pending} disabled={!ext.ok} icon={<Ic icon={IconCheck} size={18} />}>{ext.label}</Button>
          ) : (
            <Button kind="primary" type="submit" busy={assign.isPending} disabled={!req.ok} icon={<Ic icon={IconCheck} size={18} />}>
              {engineer ? `Assign to ${engineer.full_name}` : 'Assign engineer'}
            </Button>
          )}
          <Button kind="ghost" onClick={close} disabled={assign.isPending}>Assign later</Button>
        </div>
      }
    >
      {created && (
        <InlineAlert tone="success" title={`Unit verified · Job ${jobNumber} created`}>
          {created.verified} of {created.total} units on {created.jin} now have Job IDs. Assign an engineer to start inspection.
        </InlineAlert>
      )}
      {current && (
        <InlineAlert tone="neutral" title={`Currently assigned · ${current.response}`}>
          {currentName ?? <span className="font-mono">{shortId(current.engineer_id)}</span>} holds this job. A new assignment replaces it.
        </InlineAlert>
      )}
      <EngineerKindTabs value={kind} onChange={setKind} disabled={assign.isPending || ext.pending} />
      {kind === 'external' ? ext.node : (<>
      <LookupRadioList
        title="Choose an engineer"
        value={engineer?.id ?? null}
        onChange={(_id, row) => setEngineer(row)}
        source={engineerSource}
        searchPlaceholder="Search engineers"
        emptyText="No active engineers in this company."
        error={req.error('engineer')}
      />
      {current && (
        <TextInput label="Reassignment reason" placeholder="Why the job moves to another engineer" value={reason} onChange={(e) => setReason(e.target.value)} {...req.bind('reason')} />
      )}
      </>)}
    </Drawer>
  );
}
