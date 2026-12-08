// Duplicate review (BR-01B IM-030 / AM-024, BR-01C "reuse the party instead of creating a duplicate"), shared by every
// master create / edit form. While the user types, the form asks the API for possible matches (debounced) and lists them:
//   SAME_GSTIN  -> blocking: the server refuses the save (use the existing record)
//   SAME_NAME   -> the user must tick "This is a different …" (sent as confirm_not_duplicate) before saving
//   SIMILAR_NAME / SAME_MOBILE / SAME_EMAIL / SAME_ALIAS -> shown for review only
// The note itself ("Duplicate review note") is a mandatory field of each form.
import { Badge, InlineAlert } from '../../ui/desktop';
import { statusLabel, statusTone, type DuplicateMatch } from './api';

const REASON: Record<string, string> = {
  SAME_GSTIN: 'Same GSTIN', SAME_NAME: 'Same name', SAME_NAME_RETIRED: 'Same name (retired)', SIMILAR_NAME: 'Similar name',
  SAME_MOBILE: 'Same phone', SAME_EMAIL: 'Same email', SAME_ALIAS: 'Same alias',
};

export function DuplicateReview({ noun, matches, checking, confirmed, onConfirm }: {
  noun: string; matches: DuplicateMatch[]; checking: boolean; confirmed: boolean; onConfirm: (v: boolean) => void;
}) {
  if (!matches.length) {
    return <p data-testid="duplicate-status" className="text-[12px] leading-[16px] text-fg-2">{checking ? 'Checking for duplicates…' : `No existing ${noun} matches so far.`}</p>;
  }
  const blocking = matches.find((m) => m.blocking);
  const sameName = matches.some((m) => m.reasons.includes('SAME_NAME'));
  return (
    <div data-testid="duplicate-review" className="flex w-full flex-col gap-[10px]">
      <InlineAlert
        tone={blocking ? 'blocked' : sameName ? 'progress' : 'neutral'}
        title={blocking ? `This GSTIN already belongs to ${blocking.code}` : sameName ? `A ${noun} with the same name exists` : `Possible matches — check before saving`}
      >
        {blocking ? `Use ${blocking.code} (${blocking.name}) instead of creating a duplicate.`
          : sameName ? `If it is the same ${noun}, use the existing record. If it is really a different one, tick the box below and say why in the duplicate review note.`
            : `These look similar. Make sure you are not creating a second record for the same ${noun}.`}
      </InlineAlert>
      <ul className="flex w-full flex-col divide-y divide-line rounded-t-md border border-line">
        {matches.map((m) => (
          <li key={m.id} className="flex w-full items-center gap-[10px] px-[12px] py-[8px]">
            <span className="w-[140px] shrink-0 font-mono text-[12px] leading-[16px] text-fg-2">{m.code}</span>
            <span className="min-w-0 flex-1 truncate text-[14px] leading-[20px] text-fg">{m.name}</span>
            <span className="shrink-0 text-[12px] leading-[16px] text-fg-2">{m.reasons.map((r) => REASON[r] ?? r).join(' · ')}</span>
            <Badge tone={statusTone(m.status)} label={statusLabel(m.status)} />
          </li>
        ))}
      </ul>
      {sameName && !blocking && (
        <label className="flex items-start gap-[8px] text-[14px] leading-[20px] text-fg">
          <input type="checkbox" className="mt-[3px] h-[16px] w-[16px]" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} />
          <span>This is a different {noun} (I checked the records above)</span>
        </label>
      )}
    </div>
  );
}
