// External engineer work entered by Purchase (backend migration 062, client feedback 31 Dec 2026).
// External engineers have NO login: Purchase talks to them and records, on the send-out, their inspection findings, material
// needs, repair result and photos. Every entry is attributed to the send-out's named external engineer and shows who typed it.
// Shown inside the send-out view (job Repair & test tab + Outsourced register drawer) when the send-out names an engineer.
// MANAGEMENT reads the same list (no buttons).
//   GET  /outsourcings/:id/work-entries  · POST /outsourcings/:id/work-entries (PURCHASE)
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconCamera, IconClipboardList, IconPackage, IconTool } from '@tabler/icons-react';
import {
  Badge, Button, Drawer, FormErrors, Ic, InlineAlert, SelectField, SkeletonRows, TextAreaField, TextInput, useRequired,
} from '../../../ui/desktop';
import { PhotoStrip } from '../../../ui/desktop/Evidence';
import { http } from '../../../api/http';
import type { S } from '../../../api/types';
import { enumLabel, formatDayTime } from '../../../lib/format';
import { UploadButton } from '../../returns/ReturnDrawers';
import { H3 } from '../jobtabs/ui';
import type { Outsourcing } from './api';

export type WorkList = S<'ExternalWorkList'>;
export type WorkEntry = S<'ExternalWorkEntry'>;
type Kind = 'INSPECTION' | 'MATERIAL_NEED' | 'REPAIR_RESULT' | 'PHOTO';
type Body = S<'CreateExternalWorkDto'>;

const OUTCOMES = ['REPAIR_REQUIRED', 'NO_FAULT_FOUND', 'NOT_REPAIRABLE', 'EXTERNAL_REPAIR_REQUIRED', 'FURTHER_INSPECTION_REQUIRED'];
const KIND_LABEL: Record<Kind, string> = {
  INSPECTION: 'Inspection', MATERIAL_NEED: 'Material needed', REPAIR_RESULT: 'Repair result', PHOTO: 'Photo',
};
const ACTIONS: { kind: Kind; label: string; icon: typeof IconTool }[] = [
  { kind: 'INSPECTION', label: 'Record inspection', icon: IconClipboardList },
  { kind: 'MATERIAL_NEED', label: 'Add material needed', icon: IconPackage },
  { kind: 'REPAIR_RESULT', label: 'Record repair result', icon: IconTool },
  { kind: 'PHOTO', label: 'Add photo', icon: IconCamera },
];

const key = (id: string) => ['outsourcing', 'work', id] as const;
export const useExternalWork = (id: string, enabled = true) =>
  useQuery({ queryKey: key(id), queryFn: () => http.get<WorkList>(`/outsourcings/${id}/work-entries`).then((r) => r.data), enabled: !!id && enabled });

function useRecordWork(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: Body) => http.post<WorkList>(`/outsourcings/${id}/work-entries`, b).then((r) => r.data),
    onSuccess: (d) => {
      qc.setQueryData(key(id), d);
      void qc.invalidateQueries({ queryKey: ['purchase', 'job'] });
    },
  });
}

/** The external engineer's work on one send-out (renders nothing when the send-out names no engineer). */
export function ExternalWorkSection({ row, purchase }: { row: Outsourcing; purchase: boolean }) {
  const q = useExternalWork(row.id, !!row.external_engineer_id);
  const [kind, setKind] = useState<Kind | null>(null);
  if (!row.external_engineer_id) return null;
  const d = q.data;
  const entries = d?.entries ?? [];
  const photos = entries.filter((e) => e.entry_kind === 'PHOTO');
  const notes = entries.filter((e) => e.entry_kind !== 'PHOTO');
  return (
    <section className="flex w-full flex-col gap-[10px] rounded-[8px] border border-line p-[14px]" data-testid="external-work">
      <div className="flex w-full items-center gap-[10px]">
        <H3 className="min-w-0 flex-1">External engineer work · {row.external_engineer_name}</H3>
        <Badge tone="neutral" label={`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`} />
      </div>
      <p className="text-[12px] leading-[16px] text-fg-2">
        External engineers have no login. Purchase records what they report, in their name.
      </p>
      {q.isPending && <SkeletonRows rows={2} />}
      {q.isError && <InlineAlert tone="blocked" title="The external engineer's work didn't load">Reload the page to try again.</InlineAlert>}
      {d && !entries.length && <p className="text-[14px] leading-[20px] text-fg-2">Nothing recorded yet.</p>}
      {notes.length > 0 && (
        <ul className="flex w-full flex-col gap-[8px]">
          {notes.map((e) => <EntryRow key={e.id} e={e} />)}
        </ul>
      )}
      {photos.length > 0 && <PhotoStrip photos={photos.map((p) => ({ id: p.id, file_uri: p.file_uri!, file_name: p.file_name }))} />}
      {purchase && d && !d.can_record && d.record_blocker && <p className="text-[12px] leading-[16px] text-fg-2">{d.record_blocker}</p>}
      {purchase && d?.can_record && (
        <div className="flex flex-wrap gap-[8px]">
          {ACTIONS.map((a) => (
            <Button key={a.kind} kind="secondary" icon={<Ic icon={a.icon} size={18} />} data-testid={`xw-${a.kind}`} onClick={() => setKind(a.kind)}>{a.label}</Button>
          ))}
        </div>
      )}
      <WorkDrawer kind={kind} row={row} onClose={() => setKind(null)} />
    </section>
  );
}

function EntryRow({ e }: { e: WorkEntry }) {
  const detail =
    e.entry_kind === 'INSPECTION' ? [e.inspection_outcome ? enumLabel(e.inspection_outcome) : null, e.description]
      : e.entry_kind === 'MATERIAL_NEED' ? [`${e.quantity} ${e.uom}`, e.item_code ? `${e.item_code} · ${e.item_name ?? ''}` : null, e.description]
        : [e.description, e.root_cause ? `Root cause: ${e.root_cause}` : null, e.parts_replaced_summary ? `Parts replaced: ${e.parts_replaced_summary}` : null];
  return (
    <li className="flex w-full flex-col gap-[2px] border-b border-line pb-[8px] last:border-b-0">
      <div className="flex w-full flex-wrap items-center gap-[8px]">
        <Badge tone="neutral" label={KIND_LABEL[e.entry_kind as Kind]} />
        <span className="text-[12px] leading-[16px] text-fg-2">
          {formatDayTime(e.recorded_at)} · by {e.external_engineer_name}{e.recorded_by_name ? ` (entered by ${e.recorded_by_name})` : ''}
        </span>
      </div>
      <p className="break-words text-[14px] leading-[20px] text-fg">{detail.filter(Boolean).join(' · ')}</p>
    </li>
  );
}

function WorkDrawer({ kind, row, onClose }: { kind: Kind | null; row: Outsourcing; onClose: () => void }) {
  const m = useRecordWork(row.id);
  const [f, setF] = useState<Record<string, string>>({});
  const v = (k: string) => f[k] ?? '';
  const set = (k: string) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const qty = Number(v('qty'));
  const req = useRequired({
    desc: { label: kind === 'MATERIAL_NEED' ? 'Part needed' : kind === 'REPAIR_RESULT' ? 'Work performed' : 'Findings', value: v('desc'), when: kind !== 'PHOTO' && !!kind },
    outcome: { label: 'Inspection outcome', value: v('outcome'), when: kind === 'INSPECTION' },
    qty: { label: 'Quantity', value: v('qty') && qty > 0 ? 'ok' : '', when: kind === 'MATERIAL_NEED', message: 'More than 0' },
    uom: { label: 'UoM', value: v('uom') || 'NOS', when: kind === 'MATERIAL_NEED' },
    photo: { label: 'Photo', value: v('uri'), when: kind === 'PHOTO', message: 'Upload the photo' },
  });
  const close = () => { setF({}); req.reset(); m.reset(); onClose(); };
  if (!kind) return null;
  const body: Body =
    kind === 'INSPECTION' ? { entry_kind: kind, description: v('desc').trim(), inspection_outcome: v('outcome') as Body['inspection_outcome'] }
      : kind === 'MATERIAL_NEED' ? { entry_kind: kind, description: v('desc').trim(), quantity: qty, uom: (v('uom') || 'NOS').trim() }
        : kind === 'REPAIR_RESULT' ? { entry_kind: kind, description: v('desc').trim(), root_cause: v('cause').trim() || undefined,
          parts_replaced_summary: v('parts').trim() || undefined }
          : { entry_kind: kind, file_uri: v('uri'), file_name: v('name') || 'photo', description: v('desc').trim() || undefined };
  const title = ACTIONS.find((a) => a.kind === kind)!.label;
  return (
    <Drawer
      open
      onClose={close}
      busy={m.isPending}
      width={520}
      bodyGap={16}
      title={title}
      subtitle={`${row.job_number} · ${row.external_engineer_name ?? ''}`}
      missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate(body, { onSuccess: close });
      }}
      footer={(
        <>
          <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
          <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} data-testid="xw-submit">Save</Button>
        </>
      )}
    >
      <InlineAlert tone="neutral" title={`Recorded for ${row.external_engineer_name ?? 'the external engineer'}`}>
        They have no login: you are entering what they reported. Your name is kept as the person who entered it. Entries can&apos;t be edited later; add a new one to correct.
      </InlineAlert>
      {kind === 'INSPECTION' && (
        <>
          <SelectField label="Inspection outcome" placeholder="Choose the outcome" value={v('outcome')} onChange={set('outcome')} {...req.bind('outcome')}>
            {OUTCOMES.map((o) => <option key={o} value={o}>{enumLabel(o)}</option>)}
          </SelectField>
          <TextAreaField label="Findings" rows={4} maxLength={4000} placeholder="What the engineer found" value={v('desc')} onChange={set('desc')} {...req.bind('desc')} />
        </>
      )}
      {kind === 'MATERIAL_NEED' && (
        <>
          <TextInput label="Part needed" maxLength={4000} placeholder="e.g. IGBT module 1200 V 75 A" value={v('desc')} onChange={set('desc')} {...req.bind('desc')} />
          <div className="flex w-full gap-[12px]">
            <TextInput label="Quantity" inputMode="decimal" value={v('qty')} onChange={set('qty')} {...req.bind('qty')} />
            <TextInput label="UoM" maxLength={18} placeholder="NOS" value={v('uom')} onChange={set('uom')} {...req.bind('uom')} />
          </div>
        </>
      )}
      {kind === 'REPAIR_RESULT' && (
        <>
          <TextAreaField label="Work performed" rows={4} maxLength={4000} value={v('desc')} onChange={set('desc')} {...req.bind('desc')} />
          <TextAreaField label="Root cause" rows={2} maxLength={2000} value={v('cause')} onChange={set('cause')} />
          <TextAreaField label="Parts replaced" rows={2} maxLength={2000} value={v('parts')} onChange={set('parts')} />
        </>
      )}
      {kind === 'PHOTO' && (
        <>
          <div className="flex flex-wrap items-center gap-[8px]">
            <UploadButton label={v('uri') ? 'Replace photo' : 'Upload photo'} onUploaded={async (uri, name) => setF((p) => ({ ...p, uri, name }))} />
          </div>
          {v('uri') && <PhotoStrip photos={[{ file_uri: v('uri'), file_name: v('name') }]} />}
          {req.error('photo') && <p className="text-[12px] leading-[16px] text-danger">Upload the photo.</p>}
          <TextInput label="Caption" maxLength={4000} value={v('desc')} onChange={set('desc')} />
        </>
      )}
      <FormErrors error={m.error} title="That wasn't saved" />
    </Drawer>
  );
}
