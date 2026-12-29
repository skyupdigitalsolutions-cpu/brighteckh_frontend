// BR-13 · Register a supplier return (PURCHASE). 1. Pick the BR-06 PO (GET /purchase-orders, searchable). 2. Pick the
// ORIGINAL GRN of that PO (PO detail grns[]). 3. Per GRN line (GET /grns/:id) enter quantities by source:
//   MAIN_STORE   accepted stock          · QUARANTINE rejected + held still in quarantine
//   UNPOSTED     received but never stocked on a posted line · NOT_RECEIVED shortage (PO outstanding; SHORTAGE_CORRECTION)
// The figures shown are GRN guides; the server's eligible quantity also subtracts every earlier return and checks the
// ledger (issued / reserved stock → the case goes ON_HOLD), and refuses over-returns with its own text.
// Reason + narrative per entry, problem description, then POST /supplier-returns. Mandatory upfront (29 Dec 2026): every physical
// entry (all but NOT_RECEIVED) needs its defect photo here (`defect_photos`), because authorisation refuses a line without one.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconFileSearch } from '@tabler/icons-react';
import { formatQty } from '../../lib/format';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import {
  Button, ChoiceChips, Drawer, EmptyState, FormErrors, InlineAlert, RequiredLabel, SearchField, SkeletonRows, TextAreaField, cx, useRequired,
} from '../../ui/desktop';
import { CompactInput, EvidenceUpload, MiniHead, MiniRow, Td, Th, TId, TStrong, TText } from '../supply/order/ui';
import { useEvidenceMap } from '../supply/order/evidence';
import { parseQty } from '../returns/helpers';
import { num, srApi, useGrn, usePo, usePoSearch, useSrMutation } from './api';

const SOURCES = ['MAIN_STORE', 'QUARANTINE', 'UNPOSTED', 'NOT_RECEIVED'] as const;
type Source = (typeof SOURCES)[number];
const REASONS = ['WRONG_ITEM', 'EXCESS', 'DAMAGED', 'FAILED_INSPECTION', 'WARRANTY_DEFECT', 'OTHER'] as const;
const SOURCE_LABEL: Record<Source, string> = { MAIN_STORE: 'Main store', QUARANTINE: 'Quarantine', UNPOSTED: 'Never stocked', NOT_RECEIVED: 'Not received (shortage)' };
const nice = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
type Entry = { qty: string; reason: string; narrative: string };
const EMPTY: Entry = { qty: '', reason: '', narrative: '' };

export function RegisterSupplierReturnDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search.trim(), 300);
  const [poId, setPoId] = useState<string | null>(null);
  const [grnId, setGrnId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [problem, setProblem] = useState('');
  const pos = usePoSearch(term, open && !poId);
  const po = usePo(poId);
  const grn = useGrn(grnId);
  const m = useSrMutation((b: Parameters<typeof srApi.register>[0]) => srApi.register(b));
  const photos = useEvidenceMap();

  useEffect(() => {
    if (!open) return;
    setSearch(''); setPoId(null); setGrnId(null); setEntries({}); setProblem(''); photos.clearAll(); req.reset(); m.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const key = (lineId: string, s: Source) => `${lineId}|${s}`;
  const set = (k: string, p: Partial<Entry>) => setEntries((x) => ({ ...x, [k]: { ...EMPTY, ...x[k], ...p } }));
  // An entry is "used" once a quantity or a narrative is typed. Each used entry needs qty > 0, a reason (shortage lines
  // are always SHORTAGE_CORRECTION) and a narrative -- all mandatory in the API + DB ("return: reason").
  const used = Object.entries(entries).filter(([, e]) => e.qty.trim() || e.narrative.trim());
  const errOf = (k: string): string | null => {
    const e = entries[k];
    if (!e || (!e.qty.trim() && !e.narrative.trim())) return null;
    if (parseQty(e.qty) == null) return 'Enter a quantity > 0';
    if (!k.endsWith('NOT_RECEIVED') && !e.reason) return 'Pick a reason';
    if (!e.narrative.trim()) return 'Narrative is required';
    return null;
  };
  const entriesOk = used.every(([k]) => !errOf(k));
  const needPhoto = used.filter(([k]) => !k.endsWith('NOT_RECEIVED') && !photos.uriOf(k));
  const req = useRequired({
    po: { label: 'Purchase order', value: poId, message: 'Choose the purchase order' },
    grn: { label: 'Original GRN', value: grnId, when: !!poId, message: 'Pick the original GRN' },
    lines: { label: 'Return quantities', value: used.length ? used : null, when: !!grnId, message: 'Enter a quantity, reason and narrative on at least one source' },
    lineDetails: { label: 'Quantity + reason + narrative', value: entriesOk ? 'ok' : null, when: used.length > 0 },
    photos: { label: 'Defect photo', value: needPhoto.length ? null : 'ok', when: used.length > 0, message: 'Add a defect photo for every line being sent back' },
    problem: { label: 'Problem description', value: problem },
  });
  const ok = !!grn.data && req.ok && !photos.anyBusy;
  const showLineErrors = req.error('lineDetails') !== null || req.error('lines') !== null;

  const submit = () => {
    if (!ok || !poId || !grnId) { req.showAll(); return; }
    m.mutate({
      po_id: poId, grn_id: grnId, problem_description: problem.trim(),
      lines: used.map(([k, e]) => {
        const [grn_line_id, source] = k.split('|') as [string, Source];
        return { grn_line_id, source_location: source, qty: parseQty(e.qty)!, reason_code: source === 'NOT_RECEIVED' ? 'SHORTAGE_CORRECTION' : e.reason as (typeof REASONS)[number], narrative: e.narrative.trim(),
          ...(source !== 'NOT_RECEIVED' ? { defect_photos: [{ file_uri: photos.uriOf(k)!, file_name: photos.nameOf(k) }] } : {}) };
      }),
    }, { onSuccess: (c) => { onClose(); nav(`/p/returns/supplier/${c.id}`); } });
  };

  const poLine = (id: string) => po.data?.lines.find((l) => l.id === id);
  return (
    <Drawer open={open} onClose={onClose} width={680} busy={m.isPending} onSubmit={submit} missing={req.missing}
      title="Register supplier return"
      subtitle={po.data ? `${po.data.po_number} · ${po.data.supplier_name_snapshot}` : 'On an existing BR-06 PO and its original GRN'}
      footer={<>
        <Button kind="secondary" onClick={onClose} disabled={m.isPending}>Cancel</Button>
        <Button type="submit" busy={m.isPending} disabled={!ok}>Register</Button>
      </>}>
      {!poId ? (
        <div className="flex w-full flex-col gap-[10px]">
          <p className="text-[14px] font-medium leading-[20px] text-fg"><RequiredLabel required>Purchase order</RequiredLabel></p>
          <SearchField value={search} onChange={setSearch} width="full" placeholder="PO number, supplier, job, sales order" autoFocus />
          {pos.isPending ? <SkeletonRows rows={4} widths={[110, 200, 80]} /> : pos.isError ? <FormErrors error={pos.error} title="Couldn't load POs" /> :
            pos.data.rows.filter((r) => r.grns_count > 0).length === 0 ? (
              <EmptyState icon={IconFileSearch} title="No received POs match" body="A supplier return needs a PO with at least one GRN." />
            ) : (
              <div className="flex w-full flex-col">
                <MiniHead size="draft"><Th w={140}>PO</Th><Th grow>Supplier</Th><Th w={70}>GRNs</Th><Th w={120}>Status</Th></MiniHead>
                {pos.data.rows.filter((r) => r.grns_count > 0).map((r) => (
                  <MiniRow key={r.id} size="draft" onClick={() => setPoId(r.id)}>
                    <Td w={140}><TId>{r.po_number}</TId></Td>
                    <Td grow><TStrong>{r.supplier_name}</TStrong></Td>
                    <Td w={70}><TText>{r.grns_count}</TText></Td>
                    <Td w={120}><TText>{nice(r.po_status)}</TText></Td>
                  </MiniRow>
                ))}
              </div>
            )}
        </div>
      ) : (
        <>
          <div className="flex w-full items-center gap-[10px]">
            <p className="min-w-px flex-1 text-[14px] leading-[20px] text-fg-2">
              {po.data?.supplier_id ? 'Supplier from the PO.' : 'The PO has no Supplier Master record — the return is a draft on the PO supplier snapshot; the formal claim stays blocked.'}
            </p>
            <Button kind="ghost" onClick={() => { setPoId(null); setGrnId(null); setEntries({}); }} disabled={m.isPending}>Change PO</Button>
          </div>
          {po.isPending ? <SkeletonRows rows={2} widths={[160, 100]} /> : po.isError ? <FormErrors error={po.error} title="Couldn't load the PO" /> : (
            <ChoiceChips label="Original GRN" required error={req.error('grn')} value={grnId} onChange={(v) => { setGrnId(v); setEntries({}); }}
              options={po.data.grns.map((g) => ({ value: g.grn_id, label: `${g.grn_number} · ${formatQty(g.received_quantity)} received` }))} />
          )}
          {grnId && (grn.isPending ? <SkeletonRows rows={3} widths={[200, 80, 80]} /> : grn.isError ? <FormErrors error={grn.error} title="Couldn't load the GRN" /> : (
            <div className="flex w-full flex-col gap-[10px]">
              <InlineAlert tone="neutral" title="Guides from the GRN — the server checks the real eligible quantity">
                Earlier returns are subtracted, and issued / reserved main-store stock puts the case ON HOLD instead of failing.
              </InlineAlert>
              {grn.data.lines.map((gl) => {
                const pl = poLine(gl.po_line_id);
                const posted = !!gl.posted_at;
                const guide: Record<Source, number | null> = {
                  MAIN_STORE: posted ? num(gl.accepted_quantity) : null,
                  QUARANTINE: posted ? num(gl.rejected_quantity) + num(gl.held_quantity) - num(gl.returned_quantity) : null,
                  UNPOSTED: posted ? num(gl.received_quantity) - num(gl.accepted_quantity) - num(gl.rejected_quantity) - num(gl.held_quantity) : null,
                  NOT_RECEIVED: gl.replacement_of_return_line_id ? null : pl ? num(pl.outstanding_quantity) : null,
                };
                const sources = SOURCES.filter((s) => (guide[s] ?? 0) > 0);
                return (
                  <div key={gl.id} className="flex w-full flex-col gap-[8px] rounded-[16px] bg-subtle px-[16px] py-[12px]">
                    <div className="flex w-full items-center gap-[10px]">
                      <span className="min-w-px flex-1 truncate text-[14px] font-medium leading-[20px] text-fg">{pl ? `${pl.item_code} · ${pl.item_name}` : 'GRN line'}</span>
                      <TText>{formatQty(gl.received_quantity, gl.uom)} received{posted ? '' : ' · not posted'}</TText>
                    </div>
                    {!posted && <p className="text-[12px] leading-[16px] text-fg-2">Not posted by Stores yet — only a shortage can be claimed on it.</p>}
                    {sources.length === 0 && <p className="text-[12px] leading-[16px] text-fg-2">Nothing returnable on this line.</p>}
                    {sources.map((s) => {
                      const k = key(gl.id, s);
                      const e = entries[k] ?? EMPTY;
                      const err = showLineErrors ? errOf(k) : null;
                      return (
                        <div key={s} className={cx('flex w-full flex-col gap-[8px] rounded-[12px] border border-line bg-surface px-[12px] py-[10px]', err && 'ring-inside-danger')}>
                          <div className="flex w-full flex-wrap items-start gap-[10px]">
                            <div className="flex w-[170px] min-w-0 max-w-full shrink flex-col pt-[6px]">
                              <span className="text-[14px] font-medium leading-[20px] text-fg">{SOURCE_LABEL[s]}</span>
                              <span className="text-[12px] leading-[16px] text-fg-2">up to {formatQty(guide[s])} (GRN)</span>
                            </div>
                            <CompactInput label={<RequiredLabel required>Qty</RequiredLabel>} aria-required mono inputMode="decimal" className="w-[90px] shrink-0" value={e.qty} onChange={(ev) => set(k, { qty: ev.target.value })} onBlur={() => req.touch('lineDetails')} />
                            <CompactInput label={<RequiredLabel required>Narrative</RequiredLabel>} aria-required className="min-w-[160px] flex-1" value={e.narrative} onChange={(ev) => set(k, { narrative: ev.target.value })} onBlur={() => req.touch('lineDetails')} />
                          </div>
                          {s !== 'NOT_RECEIVED' && (e.qty.trim() || e.narrative.trim()) && (
                            <ChoiceChips label="Reason" required value={(e.reason || null) as (typeof REASONS)[number] | null} onChange={(v) => set(k, { reason: v })}
                              options={REASONS.map((r) => ({ value: r, label: nice(r) }))} />
                          )}
                          {s !== 'NOT_RECEIVED' && (e.qty.trim() || e.narrative.trim()) && (
                            <div data-testid={`defect-photo-${s}`} className="w-full">
                              <EvidenceUpload label="Defect photo" required prompt="Photo of the part being sent back" evidence={photos.slot(k)}
                                error={req.error('photos') && !photos.uriOf(k) ? 'Required: authorisation needs a defect photo of this line' : undefined} />
                            </div>
                          )}
                          {s === 'NOT_RECEIVED' && <p className="text-[12px] leading-[16px] text-fg-2">Reason: shortage correction (nothing ships).</p>}
                          {err && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{err}</p>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {req.error('lines') && <p className="text-[12px] leading-[16px] text-st-blocked-fg">{req.error('lines')}.</p>}
            </div>
          ))}
          <TextAreaField label="Problem description" rows={3} value={problem} onChange={(e) => setProblem(e.target.value)} {...req.bind('problem')} />
          <InlineAlert tone="neutral" title="Next on the case: an engineer opinion on warranty-defect lines">
            Authorisation is by the configured supplier-return authoriser — never the person who registers it.
          </InlineAlert>
        </>
      )}
      <FormErrors error={m.error} />
    </Drawer>
  );
}
