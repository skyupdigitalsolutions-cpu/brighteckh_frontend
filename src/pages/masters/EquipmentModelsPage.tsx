// Equipment models (the shared `assemblies` table a JIN picks: BR-01B Assembly Master as used by BR-02; backend migration 036).
// Kit build, no Figma frame. Purchase adds a model (duplicate review); since backend 059 (B-161, 30 Dec 2026) a Purchase-created model is
// APPROVED at once. Approve / reject stays for any model still pending (legacy, or created by another role). Before 059 Purchase approved it
// (item / assembly approver = PURCHASE, the same as the Item Master approve endpoint; BR-01 proposes Technical + Data Steward,
// flagged). Management views. Data: GET /equipment-models (+ counts_by_status), POST /equipment-models(/duplicate-check),
// POST /equipment-models/:id/approve|reject, GET /master-data/config.
import { useState } from 'react';
import { IconCheck, IconCpu, IconPlus } from '@tabler/icons-react';
import {
  Button, ChoiceChips, Drawer, EmptyState, ErrorState, FieldRow, FormErrors, Ic, PageContent, Pagination, SearchField, SkeletonRows,
  StateCard, TD, TH, THead, TR, TableCard, TextAreaField, TextInput, ToolbarCard, ToolbarSpacer, errorBody, useRequired, useToast,
} from '../../ui/desktop';
import { useMe } from '../../auth/AuthProvider';
import { formatDate, formatDateTime } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { DuplicateReview } from './DuplicateReview';
import { useDuplicateCheck } from './useDuplicateCheck';
import { MastersHeader, MastersTabs } from './chrome';
import { DecisionBox, Facts, StatusBadge, StatusStrip } from './parts';
import { duplicateOf, mdApi, useEquipmentModels, useMdMutation, type EquipmentModel, type EquipmentStatus } from './api';
import { useSortControl } from '../../ui/desktop/listSort';

const PAGE_SIZE = 25;
const GAP = 12;
const STATUSES: { value: EquipmentStatus; label: string }[] = [
  { value: 'PENDING_APPROVAL', label: 'Pending approval' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' },
];
const YES_NO = [{ value: 'yes' as const, label: 'Yes' }, { value: 'no' as const, label: 'No' }];

export function EquipmentModelsPage() {
  const canWrite = useMe().role === 'PURCHASE';
  const [status, setStatus] = useState<EquipmentStatus | ''>('PENDING_APPROVAL');
  const [text, setText] = useState('');
  const search = useDebouncedValue(text.trim());
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<EquipmentModel | null>(null);
  const [creating, setCreating] = useState(false);
  // list sort (server-side, remembered per user): no priority on these rows
  const sortC = useSortControl('masters.equipment-models', { onChange: () => setPage(1) });
  const q = useEquipmentModels({ page, page_size: PAGE_SIZE, sort: sortC.sort, ...(status ? { status } : {}), ...(search ? { search } : {}) });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <MastersHeader
        meta="Equipment models picked on a job inward · Purchase adds and approves them"
        action={canWrite ? <Button kind="primary" icon={<Ic icon={IconPlus} size={18} />} onClick={() => setCreating(true)}>New equipment model</Button> : undefined}
      />
      <PageContent className="flex-1">
        <MastersTabs />
        <ToolbarCard className="pl-[20px]">
          <StatusStrip value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUSES} counts={q.data?.counts_by_status} />
          <ToolbarSpacer />
          <SearchField value={text} onChange={(v) => { setText(v); setPage(1); }} placeholder="Search model name or code" />
          {sortC.control}
        </ToolbarCard>
        {q.isError ? (
          <StateCard><ErrorState title="Couldn't load equipment models" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard>
        ) : (
          <TableCard fill>
            <THead gap={GAP}>
              <TH w={130}>Code</TH><TH grow>Equipment model</TH><TH w={120}>Repairable</TH><TH w={110}>Saleable</TH><TH w={150}>Status</TH><TH w={160}>Added</TH>
            </THead>
            {q.isPending ? <SkeletonRows rows={8} widths={[100, 260, 60, 60, 110, 120]} /> : q.data.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={IconCpu} title={search ? 'No model matches' : status === 'PENDING_APPROVAL' ? 'Nothing waiting for approval' : 'No equipment models'} />
              </div>
            ) : q.data.rows.map((m) => (
              <TR key={m.id} gap={GAP} onClick={() => setOpen(m)} selected={open?.id === m.id}>
                <TD w={130} kind="id">{m.assembly_code}</TD>
                <TD grow kind="strong">{m.assembly_name}</TD>
                <TD w={120} kind="text">{m.repairable ? 'Yes' : 'No'}</TD>
                <TD w={110} kind="text">{m.saleable ? 'Yes' : 'No'}</TD>
                <TD w={150}><StatusBadge status={m.status} /></TD>
                <TD w={160} kind="small">{formatDate(m.created_at)}{m.created_by_name ? ` · ${m.created_by_name}` : ''}</TD>
              </TR>
            ))}
          </TableCard>
        )}
        {pages > 1 && <Pagination page={page} pages={pages} onChange={setPage} />}
      </PageContent>
      {creating && <NewEquipmentDrawer onClose={() => setCreating(false)} onSaved={(m) => { setStatus(m.status); setOpen(m); }} />}
      <EquipmentDetail model={open} canDecide={canWrite} onClose={() => setOpen(null)} />
    </>
  );
}

function EquipmentDetail({ model, canDecide, onClose }: { model: EquipmentModel | null; canDecide: boolean; onClose: () => void }) {
  const toast = useToast();
  const decide = useMdMutation(({ approve, text }: { approve: boolean; text?: string }) => mdApi.decideEquipment(model!.id, approve, text));
  const m = model;
  return (
    <Drawer
      open={!!m}
      onClose={() => { decide.reset(); onClose(); }}
      busy={decide.isPending}
      width={560}
      title={m?.assembly_name ?? 'Equipment model'}
      subtitle={m ? <span className="font-mono">{m.assembly_code}</span> : undefined}
      footer={<Button kind="secondary" onClick={onClose}>Close</Button>}
    >
      {m && (
        <>
          <div className="flex items-center gap-[8px]"><StatusBadge status={m.status} />
            {m.decided_at && <span className="text-[12px] leading-[16px] text-fg-2">Decided {formatDateTime(m.decided_at)}{m.decided_by_name ? ` by ${m.decided_by_name}` : ''}</span>}
          </div>
          {m.decision_note && <p className="text-[14px] leading-[20px] text-fg">{m.status === 'REJECTED' ? 'Reason: ' : 'Note: '}{m.decision_note}</p>}
          <Facts rows={[
            ['Repairable', m.repairable ? 'Yes' : 'No'], ['Saleable', m.saleable ? 'Yes' : 'No'],
            ['Warranty', m.warranty_months ? `${m.warranty_months} months` : 'Default (3 months)'],
            ['Duplicate review', m.duplicate_review_note],
            ['Added', `${formatDateTime(m.created_at)}${m.created_by_name ? ` by ${m.created_by_name}` : ''}`],
          ]} />
          {canDecide && m.status === 'PENDING_APPROVAL' && (
            <DecisionBox
              noun="equipment model"
              busy={decide.isPending}
              error={decide.error}
              onDecide={(approve, text) => decide.mutate({ approve, text }, {
                onSuccess: () => { toast({ tone: approve ? 'success' : 'neutral', title: `${m.assembly_code} ${approve ? 'approved' : 'rejected'}` }); onClose(); },
              })}
            />
          )}
        </>
      )}
    </Drawer>
  );
}

/** Also opened inline from the inward "Add equipment group" drawer (receive a unit whose model isn't in the master yet). */
export function NewEquipmentDrawer({ onClose, onSaved }: { onClose: () => void; onSaved: (m: EquipmentModel) => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [repairable, setRepairable] = useState<'yes' | 'no' | null>('yes');
  const [saleable, setSaleable] = useState<'yes' | 'no' | null>('no');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const n = name.trim();
  const dup = useDuplicateCheck(n.length >= 3 ? n : '', () => mdApi.equipmentDuplicates(n));
  const req = useRequired({
    assembly_name: { label: 'Equipment model name', value: name },
    repairable: { label: 'Repairable', value: repairable },
    saleable: { label: 'Saleable', value: saleable },
    duplicate_review_note: { label: 'Duplicate review note', value: note, message: 'Say what you checked' },
    confirm: { label: 'Confirm it is a different model', value: confirmed ? 'yes' : null, when: dup.sameName },
  });
  const m = useMdMutation(mdApi.createEquipment);
  const serverDup = duplicateOf(m.error);
  function submit() {
    if (!req.ok) { req.showAll(); return; }
    m.mutate({
      assembly_name: n, repairable: repairable === 'yes', saleable: saleable === 'yes', duplicate_review_note: note.trim(),
      ...(confirmed ? { confirm_not_duplicate: true } : {}),
    }, { onSuccess: (r) => { toast({ tone: 'success', title: `${r.assembly_code} saved`, body: r.status === 'APPROVED' ? 'Approved: ready to use on an inward and to invoice.' : 'It now waits for approval.' }); onSaved(r); onClose(); } });
  }
  return (
    <Drawer
      open
      onClose={onClose}
      busy={m.isPending}
      width={560}
      bodyGap={16}
      title="New equipment model"
      subtitle="Code EQM-###### is assigned when you save · approved straight away, ready to use"
      onSubmit={submit}
      missing={req.missing}
      footer={(
        <>
          <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} icon={<Ic icon={IconCheck} size={18} />}>Save model</Button>
        </>
      )}
    >
      <TextInput label="Equipment model name" helper="Make + model as written on the unit, e.g. Siemens 6SE7021 drive" value={name} maxLength={250} onChange={(e) => setName(e.target.value)} {...req.bind('assembly_name')} />
      <FieldRow gap={12}>
        <ChoiceChips label="Repairable" value={repairable} options={YES_NO} onChange={setRepairable} required error={req.error('repairable')} />
        <ChoiceChips label="Saleable" value={saleable} options={YES_NO} onChange={setSaleable} required error={req.error('saleable')} />
      </FieldRow>
      <DuplicateReview noun="equipment model" matches={dup.matches} checking={dup.checking} confirmed={confirmed} onConfirm={setConfirmed} />
      {req.error('confirm') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">Tick the box to confirm this is a different model</p>}
      <TextAreaField label="Duplicate review note" rows={2} maxLength={1000} value={note} placeholder="e.g. Searched name and code: no existing model"
        onChange={(e) => setNote(e.target.value)} {...req.bind('duplicate_review_note')} />
      {serverDup && !dup.matches.length && (
        <DuplicateReview noun="equipment model" matches={serverDup.matches} checking={false} confirmed={confirmed} onConfirm={setConfirmed} />
      )}
      <FormErrors error={m.error} title="The equipment model wasn't saved" />
    </Drawer>
  );
}
