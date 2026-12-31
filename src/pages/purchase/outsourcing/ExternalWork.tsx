// The external engineer's path (backend migrations 062 + 063, client feedback 31 Dec 2026).
// External engineers have NO login. Purchase does every step for them, in their name, and these records ARE the job's official
// ones (063 supersedes 062's "records only"):
//   1. inspection + the parts they say are needed -> the job's inspection report (accepted at once) + a material request that
//      Purchase sources the normal way (stock check, RFQ, quote, customer acceptance, PO, GRN)
//   2. reserved parts handed to them (BR-07 issue, confirmed in the same step)
//   3. their repair result -> the job's repair report (+ the issued parts they used)
//   4. parts they did not use -> back to stock in one step
//   5. release for dispatch (Repair & test tab, right panel): no in-house test / handoff for an external job
// Photos are still added as work entries. Shown inside the send-out view (job Repair & test tab + Outsourced drawer) when the
// send-out names an engineer. MANAGEMENT reads the same section (no buttons).
//   GET /outsourcings/:id/work-entries (entries + `official`)  · POST /outsourcings/:id/external-inspection | external-parts |
//   external-repair | issues/:issueId/return | work-entries (PHOTO) · POST /jobs/:id/material-issues (issue a reservation)
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconCamera, IconClipboardList, IconPackage, IconPackageExport, IconArrowBackUp, IconTool, IconTrash } from '@tabler/icons-react';
import {
  Badge, Button, Drawer, FormErrors, Ic, InlineAlert, SelectField, SkeletonRows, TextAreaField, TextInput, useRequired, useStepFocus,
} from '../../../ui/desktop';
import { PhotoStrip } from '../../../ui/desktop/Evidence';
import { http } from '../../../api/http';
import type { S } from '../../../api/types';
import { enumLabel, formatDayTime } from '../../../lib/format';
import { UploadButton } from '../../returns/ReturnDrawers';
import { H3 } from '../jobtabs/ui';
import { useItemBridgeLookup } from '../api';
import type { Outsourcing } from './api';

export type WorkList = S<'ExternalWorkList'>;
export type WorkEntry = S<'ExternalWorkEntry'>;
type Official = S<'ExternalOfficialPath'>;
type Issue = Official['issues'][number];
type Mode = 'inspection' | 'parts' | 'repair' | 'photo' | { returnIssue: Issue };

const OUTCOMES = ['REPAIR_REQUIRED', 'NO_FAULT_FOUND', 'NOT_REPAIRABLE', 'EXTERNAL_REPAIR_REQUIRED', 'FURTHER_INSPECTION_REQUIRED'];
const OLD_KIND: Record<string, string> = { INSPECTION: 'Inspection note', MATERIAL_NEED: 'Material note', REPAIR_RESULT: 'Repair note' };

const key = (id: string) => ['outsourcing', 'work', id] as const;
export const useExternalWork = (id: string, enabled = true) =>
  useQuery({ queryKey: key(id), queryFn: () => http.get<WorkList>(`/outsourcings/${id}/work-entries`).then((r) => r.data), enabled: !!id && enabled });

/** Every external-path write: the result replaces the section; job tabs, the Next step card and badges refetch. */
function useExternalWrite<A>(id: string, fn: (a: A) => Promise<WorkList | unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (d) => {
      if (d && typeof d === 'object' && 'entries' in (d as object)) qc.setQueryData(key(id), d);
      else void qc.invalidateQueries({ queryKey: key(id) });
      for (const k of [['purchase'], ['outsourcing'], ['next-step'], ['notifications']]) void qc.invalidateQueries({ queryKey: k });
    },
  });
}
const post = (url: string) => (b: unknown) => http.post<WorkList>(url, b).then((r) => r.data);

/** The external engineer's work on one send-out (renders nothing when the send-out names no engineer). */
export function ExternalWorkSection({ row, purchase }: { row: Outsourcing; purchase: boolean }) {
  const q = useExternalWork(row.id, !!row.external_engineer_id);
  const [mode, setMode] = useState<Mode | null>(null);
  const issue = useExternalWrite(row.id, (reservationId: string) =>
    http.post(`/jobs/${row.job_id}/material-issues`, { br05_material_reservation_id: reservationId }).then((r) => r.data));
  const o = q.data?.official ?? null;
  // Next step deep links (?step=KEY) open the matching drawer here
  useStepFocus(purchase && o ? {
    ...(o.can_record_inspection && !o.inspection ? { RECORD_EXTERNAL_INSPECTION: () => setMode('inspection') } : {}),
    ...(o.can_add_parts ? { ADD_EXTERNAL_PARTS: () => setMode('parts') } : {}),
    ...(o.can_record_repair ? { RECORD_EXTERNAL_REPAIR: () => setMode('repair') } : {}),
  } : {});
  if (!row.external_engineer_id) return null;
  const d = q.data;
  const photos = (d?.entries ?? []).filter((e) => e.entry_kind === 'PHOTO');
  const notes = (d?.entries ?? []).filter((e) => e.entry_kind !== 'PHOTO');
  const name = row.external_engineer_name ?? 'the external engineer';
  const held = (o?.issues ?? []).filter((i) => Number(i.held) > 0);
  return (
    <section className="flex w-full flex-col gap-[12px] rounded-[8px] border border-line p-[14px]" data-testid="external-work"
      data-step-anchor="RECORD_EXTERNAL_INSPECTION ADD_EXTERNAL_PARTS RECORD_EXTERNAL_REPAIR RETURN_EXTERNAL_PARTS">
      <div className="flex w-full items-center gap-[10px]">
        <H3 className="min-w-0 flex-1">External engineer · {name}</H3>
        {o && !o.is_current_engineer && <Badge tone="neutral" label="No longer the job's engineer" />}
      </div>
      <p className="text-[12px] leading-[16px] text-fg-2">
        No login: Purchase records each step in their name. Their inspection and repair result are the job&apos;s own records, and the
        job goes straight to dispatch after the repair (no in-house test).
      </p>
      {q.isPending && <SkeletonRows rows={3} />}
      {q.isError && <InlineAlert tone="blocked" title="The external engineer's work didn't load">Reload the page to try again.</InlineAlert>}

      {o && (
        <ol className="flex w-full flex-col gap-[10px]">
          <Step n={1} title="Inspection & parts needed" done={!!o.inspection}>
            {o.inspection ? (
              <p className="text-[14px] leading-[20px] text-fg" data-testid="xw-inspection">
                <Badge tone="success" label={enumLabel(o.inspection.outcome)} /> {o.inspection.inspection_description}
                <span className="block text-[12px] leading-[16px] text-fg-2">{formatDayTime(o.inspection.submitted_at)}{o.inspection.recorded_by_name ? ` · entered by ${o.inspection.recorded_by_name}` : ''}</span>
              </p>
            ) : <p className="text-[14px] leading-[20px] text-fg-2">Ask {name} what they found and which parts they need.</p>}
            {o.material_requests.map((m) => (
              <div key={m.id} className="flex w-full flex-col gap-[2px] rounded-[6px] bg-subtle px-[10px] py-[8px]" data-testid="xw-mr">
                <span className="text-[12px] font-semibold leading-[16px] text-fg-2">{m.request_number} · {enumLabel(m.status)} · sourced by Purchase</span>
                {m.lines.map((l, i) => <span key={i} className="text-[14px] leading-[20px] text-fg"><span className="font-mono">{l.quantity} {l.uom}</span> · {l.item_code} · {l.item_name}</span>)}
              </div>
            ))}
            {purchase && (
              <div className="flex flex-wrap gap-[8px]">
                {!o.inspection && <Button kind="primary" icon={<Ic icon={IconClipboardList} size={18} />} disabled={!o.can_record_inspection} data-testid="xw-inspect" onClick={() => setMode('inspection')}>Record inspection &amp; parts</Button>}
                {o.inspection && o.can_record_inspection && <Button kind="ghost" onClick={() => setMode('inspection')}>Record a new inspection</Button>}
                {o.inspection && <Button kind="secondary" icon={<Ic icon={IconPackage} size={18} />} disabled={!o.can_add_parts} data-testid="xw-parts" onClick={() => setMode('parts')}>Add parts needed</Button>}
              </div>
            )}
            {purchase && !o.inspection && o.inspection_blocker && <Blocker text={o.inspection_blocker} />}
          </Step>

          <Step n={2} title="Parts handed to the engineer" done={o.issues.length > 0 && o.parts_to_issue.length === 0}>
            {o.parts_to_issue.length === 0 && o.issues.length === 0 && (
              <p className="text-[14px] leading-[20px] text-fg-2">Parts are handed over once they are reserved for the job (after the customer accepts and stock or the supplier PO arrives).</p>
            )}
            {o.parts_to_issue.map((p) => (
              <div key={p.reservation_id} className="flex w-full items-center gap-[10px]">
                <span className="min-w-0 flex-1 text-[14px] leading-[20px] text-fg"><span className="font-mono">{p.quantity} {p.uom}</span> · {p.item_code} · {p.item_name} <Badge tone="progress" label="Reserved" /></span>
                {purchase && o.can_issue_parts && (
                  <Button kind="secondary" icon={<Ic icon={IconPackageExport} size={18} />} busy={issue.isPending && issue.variables === p.reservation_id}
                    disabled={issue.isPending} data-testid="xw-issue" onClick={() => issue.mutate(p.reservation_id)}>Issue to {name}</Button>
                )}
              </div>
            ))}
            {o.issues.map((i) => (
              <div key={i.id} className="flex w-full items-center gap-[10px]" data-testid="xw-issue-row">
                <span className="min-w-0 flex-1 text-[14px] leading-[20px] text-fg">
                  {i.item_code} · {i.item_name}
                  <span className="block text-[12px] leading-[16px] text-fg-2 font-mono">issued {i.issued} · used {i.used} · returned {i.returned} · with engineer {i.held} {i.uom}</span>
                </span>
                {purchase && Number(i.held) > 0 && o.repair && (
                  <Button kind="ghost" icon={<Ic icon={IconArrowBackUp} size={18} />} disabled={!o.can_return_parts} data-testid="xw-return"
                    onClick={() => setMode({ returnIssue: i })}>Return unused</Button>
                )}
              </div>
            ))}
            <FormErrors error={issue.error} title="The parts weren't issued" />
          </Step>

          <Step n={3} title="Repair result" done={!!o.repair}>
            {o.repair ? (
              <p className="text-[14px] leading-[20px] text-fg" data-testid="xw-repair-result">
                {o.repair.work_performed}
                {o.repair.root_cause && <span className="block">Root cause: {o.repair.root_cause}</span>}
                {o.repair.parts_replaced_summary && <span className="block">Parts replaced: {o.repair.parts_replaced_summary}</span>}
                <span className="block text-[12px] leading-[16px] text-fg-2">{formatDayTime(o.repair.submitted_at)}{o.repair.recorded_by_name ? ` · entered by ${o.repair.recorded_by_name}` : ''}</span>
              </p>
            ) : (
              <>
                {purchase && <Button kind="primary" className="self-start" icon={<Ic icon={IconTool} size={18} />} disabled={!o.can_record_repair} data-testid="xw-repair" onClick={() => setMode('repair')}>Record repair result</Button>}
                {o.repair_blocker && <Blocker text={o.repair_blocker} />}
              </>
            )}
            {purchase && o.repair && held.length > 0 && <Blocker text={`${held.length === 1 ? 'One part is' : `${held.length} parts are`} still with ${name}: return what they did not use.`} />}
          </Step>

          <Step n={4} title="Released for dispatch" done={!!o.dispatch_released_at}>
            <p className="text-[14px] leading-[20px] text-fg-2">
              {o.dispatch_released_at ? `Released ${formatDayTime(o.dispatch_released_at)}. Dispatch and invoice follow.`
                : o.release_blocker ?? 'Ready: release it for dispatch in the panel on the right (no in-house test).'}
            </p>
          </Step>
        </ol>
      )}

      {photos.length > 0 && <PhotoStrip photos={photos.map((p) => ({ id: p.id, file_uri: p.file_uri!, file_name: p.file_name }))} />}
      {purchase && d?.can_record && (
        <Button kind="ghost" className="self-start" icon={<Ic icon={IconCamera} size={18} />} data-testid="xw-PHOTO" onClick={() => setMode('photo')}>Add photo</Button>
      )}
      {notes.length > 0 && (
        <details className="w-full text-[14px] leading-[20px]">
          <summary className="cursor-pointer text-fg-2">Earlier notes ({notes.length})</summary>
          <ul className="mt-[6px] flex w-full flex-col gap-[6px]">
            {notes.map((e) => <EntryRow key={e.id} e={e} />)}
          </ul>
        </details>
      )}
      {mode === 'inspection' && <InspectionDrawer row={row} onClose={() => setMode(null)} />}
      {mode === 'parts' && <PartsDrawer row={row} onClose={() => setMode(null)} />}
      {mode === 'repair' && o && <RepairDrawer row={row} issues={o.issues} onClose={() => setMode(null)} />}
      {mode === 'photo' && <PhotoDrawer row={row} onClose={() => setMode(null)} />}
      {mode && typeof mode === 'object' && <ReturnDrawer row={row} issue={mode.returnIssue} onClose={() => setMode(null)} />}
    </section>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex w-full flex-col gap-[6px] border-b border-line pb-[10px] last:border-b-0">
      <div className="flex items-center gap-[8px]">
        <span className={`flex size-[22px] items-center justify-center rounded-full text-[12px] font-semibold ${done ? 'bg-success text-white' : 'bg-subtle text-fg-2'}`}>{n}</span>
        <span className="text-[14px] font-semibold leading-[20px] text-fg">{title}</span>
      </div>
      <div className="flex w-full flex-col gap-[6px] pl-[30px]">{children}</div>
    </li>
  );
}
const Blocker = ({ text }: { text: string }) => <p className="text-[12px] leading-[16px] text-fg-2">{text}</p>;

function EntryRow({ e }: { e: WorkEntry }) {
  const detail =
    e.entry_kind === 'INSPECTION' ? [e.inspection_outcome ? enumLabel(e.inspection_outcome) : null, e.description]
      : e.entry_kind === 'MATERIAL_NEED' ? [`${e.quantity} ${e.uom}`, e.item_code ? `${e.item_code} · ${e.item_name ?? ''}` : null, e.description]
        : [e.description, e.root_cause ? `Root cause: ${e.root_cause}` : null, e.parts_replaced_summary ? `Parts replaced: ${e.parts_replaced_summary}` : null];
  return (
    <li className="flex w-full flex-col gap-[2px]">
      <span className="text-[12px] leading-[16px] text-fg-2">{OLD_KIND[e.entry_kind] ?? e.entry_kind} · {formatDayTime(e.recorded_at)}{e.recorded_by_name ? ` · entered by ${e.recorded_by_name}` : ''}</span>
      <span className="break-words text-fg">{detail.filter(Boolean).join(' · ')}</span>
    </li>
  );
}

const Attribution = ({ row }: { row: Outsourcing }) => (
  <InlineAlert tone="neutral" title={`Recorded for ${row.external_engineer_name ?? 'the external engineer'}`}>
    They have no login: you are entering what they told you. Your name is kept as the person who entered it.
  </InlineAlert>
);

// ---------------------------------------------------------------- parts picker (approved Item Master items only)
type Line = { item_id: string; label: string; uom: string; quantity: string };
function PartsEditor({ lines, setLines }: { lines: Line[]; setLines: (l: Line[]) => void }) {
  const [search, setSearch] = useState('');
  const q = useItemBridgeLookup({ search, page_size: 8 }, search.trim().length >= 2);
  const pick = (r: S<'ItemBridgeLookupRow'>) => {
    if (!lines.some((l) => l.item_id === r.br01_item_id)) setLines([...lines, { item_id: r.br01_item_id, label: `${r.item_code} · ${r.item_name}`, uom: r.uom, quantity: '1' }]);
    setSearch('');
  };
  return (
    <div className="flex w-full flex-col gap-[8px]">
      <TextInput label="Find a part" placeholder="Item code or name (2+ letters)" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="xw-part-search" />
      {search.trim().length >= 2 && (
        <ul className="flex w-full flex-col rounded-[6px] border border-line">
          {(q.data?.rows ?? []).map((r) => {
            const ok = r.approval_status === 'APPROVED' && r.is_active;
            return (
              <li key={r.item_bridge_id}>
                <button type="button" disabled={!ok} onClick={() => pick(r)} data-testid="xw-part-option"
                  className="flex w-full items-center gap-[8px] px-[10px] py-[6px] text-left text-[14px] leading-[20px] hover:bg-subtle disabled:opacity-60">
                  <span className="font-mono text-[12px] text-fg-2">{r.item_code}</span><span className="min-w-0 flex-1 truncate">{r.item_name}</span>
                  {!ok && <span className="text-[12px] text-fg-2">not approved yet</span>}
                </button>
              </li>
            );
          })}
          {q.data && !q.data.rows.length && <li className="px-[10px] py-[6px] text-[14px] text-fg-2">No part found. Add it in Stock › Items first.</li>}
        </ul>
      )}
      {lines.map((l, n) => (
        <div key={l.item_id} className="flex w-full items-end gap-[8px]" data-testid="xw-part-line">
          <span className="min-w-0 flex-1 pb-[8px] text-[14px] leading-[20px] text-fg">{l.label}</span>
          <div className="w-[110px]"><TextInput label={`Qty (${l.uom})`} inputMode="decimal" value={l.quantity}
            onChange={(e) => setLines(lines.map((x, i) => (i === n ? { ...x, quantity: e.target.value } : x)))} /></div>
          <Button kind="ghost" aria-label="Remove part" icon={<Ic icon={IconTrash} size={18} />} onClick={() => setLines(lines.filter((_, i) => i !== n))} />
        </div>
      ))}
    </div>
  );
}
const linesOk = (lines: Line[]) => lines.every((l) => Number(l.quantity) > 0);
const linesBody = (lines: Line[]) => ({ lines: lines.map((l) => ({ item_id: l.item_id, quantity: Number(l.quantity) })) });

function InspectionDrawer({ row, onClose }: { row: Outsourcing; onClose: () => void }) {
  const m = useExternalWrite(row.id, post(`/outsourcings/${row.id}/external-inspection`));
  const [outcome, setOutcome] = useState('');
  const [desc, setDesc] = useState('');
  const [photos, setPhotos] = useState<{ file_uri: string; file_name: string }[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const req = useRequired({
    outcome: { label: 'Inspection outcome', value: outcome },
    desc: { label: 'Findings', value: desc },
    photo: { label: 'Inspection photo', value: photos.length ? 'ok' : '', message: 'Upload at least one photo' },
    qty: { label: 'Part quantities', value: linesOk(lines) ? 'ok' : '', message: 'More than 0' },
  });
  const close = () => { m.reset(); onClose(); };
  return (
    <Drawer open onClose={close} busy={m.isPending} width={560} bodyGap={16} title="Record inspection & parts"
      subtitle={`${row.job_number} · ${row.external_engineer_name ?? ''}`} missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate({ inspection_description: desc.trim(), outcome, photos, ...(lines.length ? { parts: linesBody(lines) } : {}) }, { onSuccess: close });
      }}
      footer={(<>
        <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
        <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} data-testid="xw-submit">Save inspection</Button>
      </>)}>
      <Attribution row={row} />
      <SelectField label="Inspection outcome" placeholder="Choose the outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} {...req.bind('outcome')}>
        {OUTCOMES.map((o) => <option key={o} value={o}>{enumLabel(o)}</option>)}
      </SelectField>
      <TextAreaField label="Findings" rows={4} maxLength={4000} placeholder="What the engineer found" value={desc} onChange={(e) => setDesc(e.target.value)} {...req.bind('desc')} />
      <div className="flex flex-col gap-[6px]">
        <span className="text-[14px] font-medium leading-[20px] text-fg">Inspection photo <span className="text-danger">*</span></span>
        <UploadButton label={photos.length ? 'Add another photo' : 'Upload photo'} onUploaded={async (file_uri, file_name) => setPhotos((p) => [...p, { file_uri, file_name: file_name || 'photo' }])} />
        {photos.length > 0 && <PhotoStrip photos={photos} />}
        {req.error('photo') && <p className="text-[12px] leading-[16px] text-danger">Upload at least one photo.</p>}
      </div>
      <div className="flex flex-col gap-[6px]">
        <span className="text-[14px] font-medium leading-[20px] text-fg">Parts needed</span>
        <p className="text-[12px] leading-[16px] text-fg-2">Optional. They become a material request you source as usual (stock check, RFQ). They stay internal: the customer quote shows what the customer asked for.</p>
        <PartsEditor lines={lines} setLines={setLines} />
      </div>
      <FormErrors error={m.error} title="The inspection wasn't saved" />
    </Drawer>
  );
}

function PartsDrawer({ row, onClose }: { row: Outsourcing; onClose: () => void }) {
  const m = useExternalWrite(row.id, post(`/outsourcings/${row.id}/external-parts`));
  const [lines, setLines] = useState<Line[]>([]);
  const req = useRequired({ lines: { label: 'Parts', value: lines.length && linesOk(lines) ? 'ok' : '', message: 'Add at least one part with a quantity' } });
  const close = () => { m.reset(); onClose(); };
  return (
    <Drawer open onClose={close} busy={m.isPending} width={560} bodyGap={16} title="Add parts needed"
      subtitle={`${row.job_number} · ${row.external_engineer_name ?? ''}`} missing={req.missing}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate(linesBody(lines), { onSuccess: close }); }}
      footer={(<>
        <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
        <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} data-testid="xw-submit">Add parts</Button>
      </>)}>
      <Attribution row={row} />
      <PartsEditor lines={lines} setLines={setLines} />
      <FormErrors error={m.error} title="The parts weren't added" />
    </Drawer>
  );
}

function RepairDrawer({ row, issues, onClose }: { row: Outsourcing; issues: Issue[]; onClose: () => void }) {
  const m = useExternalWrite(row.id, post(`/outsourcings/${row.id}/external-repair`));
  const [work, setWork] = useState('');
  const [cause, setCause] = useState('');
  const [parts, setParts] = useState('');
  const withEngineer = issues.filter((i) => Number(i.held) > 0);
  const [used, setUsed] = useState<Record<string, string>>(() => Object.fromEntries(withEngineer.map((i) => [i.id, i.held])));
  const usedOk = withEngineer.every((i) => { const v = Number(used[i.id] ?? 0); return v >= 0 && v <= Number(i.held); });
  const req = useRequired({
    work: { label: 'Work performed', value: work },
    used: { label: 'Parts used', value: usedOk ? 'ok' : '', message: 'Between 0 and what they hold' },
  });
  const close = () => { m.reset(); onClose(); };
  return (
    <Drawer open onClose={close} busy={m.isPending} width={560} bodyGap={16} title="Record repair result"
      subtitle={`${row.job_number} · ${row.external_engineer_name ?? ''}`} missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate({
          work_performed: work.trim(), root_cause: cause.trim() || undefined, parts_replaced_summary: parts.trim() || undefined,
          parts_used: withEngineer.filter((i) => Number(used[i.id]) > 0).map((i) => ({ issue_id: i.id, quantity: Number(used[i.id]) })),
        }, { onSuccess: close });
      }}
      footer={(<>
        <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
        <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} data-testid="xw-submit">Save repair result</Button>
      </>)}>
      <Attribution row={row} />
      <InlineAlert tone="progress" title="This is the job's repair report">No in-house test follows: once the unit is back, release it for dispatch.</InlineAlert>
      <TextAreaField label="Work performed" rows={4} maxLength={4000} value={work} onChange={(e) => setWork(e.target.value)} {...req.bind('work')} />
      <TextAreaField label="Root cause" rows={2} maxLength={2000} value={cause} onChange={(e) => setCause(e.target.value)} />
      <TextAreaField label="Parts replaced (summary)" rows={2} maxLength={2000} value={parts} onChange={(e) => setParts(e.target.value)} />
      {withEngineer.length > 0 && (
        <div className="flex flex-col gap-[6px]">
          <span className="text-[14px] font-medium leading-[20px] text-fg">Parts used</span>
          <p className="text-[12px] leading-[16px] text-fg-2">What they used is posted as consumed; return the rest to stock afterwards.</p>
          {withEngineer.map((i) => (
            <div key={i.id} className="flex w-full items-end gap-[8px]">
              <span className="min-w-0 flex-1 pb-[8px] text-[14px] leading-[20px] text-fg">{i.item_code} · {i.item_name} <span className="text-fg-2">(holds {i.held} {i.uom})</span></span>
              <div className="w-[110px]"><TextInput label="Used" inputMode="decimal" value={used[i.id] ?? ''} onChange={(e) => setUsed((p) => ({ ...p, [i.id]: e.target.value }))} /></div>
            </div>
          ))}
          {req.error('used') && <p className="text-[12px] leading-[16px] text-danger">Enter between 0 and what they hold.</p>}
        </div>
      )}
      <FormErrors error={m.error} title="The repair result wasn't saved" />
    </Drawer>
  );
}

function ReturnDrawer({ row, issue, onClose }: { row: Outsourcing; issue: Issue; onClose: () => void }) {
  const m = useExternalWrite(row.id, post(`/outsourcings/${row.id}/issues/${issue.id}/return`));
  const [qty, setQty] = useState(issue.held);
  const [reason, setReason] = useState('');
  const n = Number(qty);
  const req = useRequired({ qty: { label: 'Quantity', value: n > 0 && n <= Number(issue.held) ? 'ok' : '', message: `More than 0, at most ${issue.held}` } });
  const close = () => { m.reset(); onClose(); };
  return (
    <Drawer open onClose={close} busy={m.isPending} width={480} bodyGap={16} title="Return unused parts to stock"
      subtitle={`${issue.item_code} · ${issue.item_name}`} missing={req.missing}
      onSubmit={() => { if (!req.ok) { req.showAll(); return; } m.mutate({ quantity: n, return_reason: reason.trim() || undefined }, { onSuccess: close }); }}
      footer={(<>
        <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
        <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} data-testid="xw-submit">Return to stock</Button>
      </>)}>
      <p className="text-[14px] leading-[20px] text-fg-2">{row.external_engineer_name ?? 'The external engineer'} holds {issue.held} {issue.uom}. The parts go back to the main store now (no second check).</p>
      <TextInput label={`Quantity (${issue.uom})`} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} {...req.bind('qty')} />
      <TextInput label="Reason" maxLength={500} placeholder="e.g. Not needed" value={reason} onChange={(e) => setReason(e.target.value)} />
      <FormErrors error={m.error} title="The parts weren't returned" />
    </Drawer>
  );
}

function PhotoDrawer({ row, onClose }: { row: Outsourcing; onClose: () => void }) {
  const m = useExternalWrite(row.id, post(`/outsourcings/${row.id}/work-entries`));
  const [f, setF] = useState<{ uri?: string; name?: string; caption?: string }>({});
  const req = useRequired({ photo: { label: 'Photo', value: f.uri ?? '', message: 'Upload the photo' } });
  const close = () => { m.reset(); onClose(); };
  return (
    <Drawer open onClose={close} busy={m.isPending} width={480} bodyGap={16} title="Add photo"
      subtitle={`${row.job_number} · ${row.external_engineer_name ?? ''}`} missing={req.missing}
      onSubmit={() => {
        if (!req.ok) { req.showAll(); return; }
        m.mutate({ entry_kind: 'PHOTO', file_uri: f.uri, file_name: f.name || 'photo', description: f.caption?.trim() || undefined }, { onSuccess: close });
      }}
      footer={(<>
        <Button kind="secondary" onClick={close} disabled={m.isPending}>Back</Button>
        <Button kind="primary" type="submit" busy={m.isPending} disabled={!req.ok} data-testid="xw-submit">Save</Button>
      </>)}>
      <UploadButton label={f.uri ? 'Replace photo' : 'Upload photo'} onUploaded={async (uri, name) => setF((p) => ({ ...p, uri, name }))} />
      {f.uri && <PhotoStrip photos={[{ file_uri: f.uri, file_name: f.name }]} />}
      {req.error('photo') && <p className="text-[12px] leading-[16px] text-danger">Upload the photo.</p>}
      <TextInput label="Caption" maxLength={4000} value={f.caption ?? ''} onChange={(e) => setF((p) => ({ ...p, caption: e.target.value }))} />
      <FormErrors error={m.error} title="The photo wasn't saved" />
    </Drawer>
  );
}
