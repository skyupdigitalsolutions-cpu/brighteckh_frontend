// One layout for every printable document (challans, invoices, quotes, PO, GRN, credit note, receipt).
// Structure, top to bottom: letterhead (logo, issuer name, address, GSTIN) + document title / number / copy label ->
// From / To party blocks -> meta row (doc no., date, carrier …) -> line-item table -> totals -> notes (terms, bank, remarks)
// -> signature line. Colours are FIXED (not theme tokens): a document prints black on white in both app themes.
// Sizing: an A4 sheet on screen (210 mm, 12 mm padding); in print the @page margin (src/index.css) replaces the padding.
import type { ReactNode } from 'react';
import logoMark from '../assets/brand/logo-mark.svg';

export type Issuer = { name: string; address?: string | null; gstin?: string | null; state?: string | null };
export type DocParty = { label: string; name: ReactNode; lines?: ReactNode[] };
export type DocMeta = { label: string; value: ReactNode; mono?: boolean };
export type DocColumn<T> = {
  key: string; label: string; align?: 'left' | 'right'; mono?: boolean; width?: string; render: (row: T, index: number) => ReactNode;
};
export type DocTotal = { label: string; value: ReactNode; strong?: boolean };
export type DocNote = { label: string; body: ReactNode };

const ink = 'text-[#1a1a1a]';
const muted = 'text-[#5c5c66]';
const label = `text-[10px] font-semibold uppercase leading-[14px] tracking-[0.6px] ${muted}`;

export function PrintableDocument<T>({
  issuer, title, number, copy, subtitle, parties, meta, columns, rows, rowKey, emptyText = 'No lines.', totals, amountInWords,
  notes, signatures,
}: {
  issuer: Issuer;
  /** Upper-case document title, e.g. "TAX INVOICE". */
  title: string;
  number?: ReactNode;
  /** Copy / status label shown top-right under the number ("Original for recipient", "Draft"). */
  copy?: string;
  subtitle?: string;
  parties: DocParty[];
  meta: DocMeta[];
  columns: DocColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  emptyText?: string;
  totals?: DocTotal[];
  amountInWords?: string | null;
  notes?: DocNote[];
  /** [left, right] signature captions. */
  signatures?: [string, string];
}) {
  const shownMeta = meta.filter((m) => m.value != null && m.value !== '' && m.value !== false);
  const shownNotes = (notes ?? []).filter((n) => n.body != null && n.body !== '' && n.body !== false);
  return (
    <article
      data-theme-island="light"
      data-print-sheet
      className={`print-sheet mx-auto flex min-h-[297mm] w-[210mm] max-w-full flex-col gap-[14px] bg-white p-[12mm] font-sans text-[12px] leading-[17px] ${ink} shadow-[0_1px_4px_rgba(0,0,0,0.18)] print:min-h-0 print:w-auto print:max-w-none print:p-0 print:shadow-none`}
    >
      {/* Letterhead + title */}
      <header className="flex items-start gap-[12px] border-b-[1.5px] border-[#1a1a1a] pb-[10px]">
        <img src={logoMark} alt="" className="h-[40px] w-[41px] shrink-0" />
        <div className="flex min-w-px flex-1 flex-col gap-[1px]">
          <p className="text-[15px] font-semibold leading-[20px]">{issuer.name}</p>
          {issuer.address && <p className={`whitespace-pre-line text-[11px] leading-[15px] ${muted}`}>{issuer.address}</p>}
          {(issuer.gstin || issuer.state) && (
            <p className={`text-[11px] leading-[15px] ${muted}`}>
              {[issuer.gstin ? `GSTIN ${issuer.gstin}` : null, issuer.state].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-[2px] text-right">
          <h1 className="text-[15px] font-bold uppercase leading-[20px] tracking-[0.8px]">{title}</h1>
          {number != null && <p className="font-mono text-[12px] font-semibold leading-[16px]">{number}</p>}
          {copy && <p className={`text-[10px] font-semibold uppercase leading-[14px] tracking-[0.6px] ${muted}`}>{copy}</p>}
        </div>
      </header>
      {subtitle && <p className={`-mt-[6px] text-[11px] leading-[15px] ${muted}`}>{subtitle}</p>}

      {/* From / To */}
      {parties.length > 0 && (
        <section className="grid gap-[20px]" style={{ gridTemplateColumns: `repeat(${parties.length}, minmax(0, 1fr))` }}>
          {parties.map((p) => (
            <div key={p.label} className="flex flex-col gap-[1px]">
              <p className={label}>{p.label}</p>
              <p className="font-semibold">{p.name}</p>
              {(p.lines ?? []).filter((l) => l != null && l !== '' && l !== false).map((l, i) => (
                <p key={i} className="whitespace-pre-line">{l}</p>
              ))}
            </div>
          ))}
        </section>
      )}

      {/* Meta row */}
      {shownMeta.length > 0 && (
        <section className="grid grid-cols-4 gap-x-[16px] gap-y-[8px] border-y border-[#d4d4d8] py-[8px]">
          {shownMeta.map((m) => (
            <div key={m.label} className="flex min-w-px flex-col gap-[1px]">
              <p className={label}>{m.label}</p>
              <p className={`break-words font-medium ${m.mono ? 'font-mono' : ''}`}>{m.value}</p>
            </div>
          ))}
        </section>
      )}

      {/* Lines */}
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-[1.5px] border-[#1a1a1a]">
            {columns.map((c) => (
              <th key={c.key} scope="col" style={c.width ? { width: c.width } : undefined}
                className={`${label} px-[4px] py-[5px] first:pl-0 last:pr-0 ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr className="border-b border-[#d4d4d8]"><td colSpan={columns.length} className={`py-[8px] ${muted}`}>{emptyText}</td></tr>
          )}
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)} className="break-inside-avoid border-b border-[#d4d4d8] align-top">
              {columns.map((c) => (
                <td key={c.key}
                  className={`px-[4px] py-[6px] first:pl-0 last:pr-0 ${c.align === 'right' ? 'text-right' : ''} ${c.mono ? 'font-mono' : ''}`}>
                  {c.render(r, i)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      {totals && totals.length > 0 && (
        <section className="ml-auto flex w-[280px] break-inside-avoid flex-col gap-[3px]">
          {totals.map((t) => (
            <div key={t.label}
              className={`flex justify-between gap-[16px] ${t.strong ? 'mt-[2px] border-t-[1.5px] border-[#1a1a1a] pt-[4px] text-[13px] font-semibold' : ''}`}>
              <span className={t.strong ? '' : muted}>{t.label}</span>
              <span className="font-mono">{t.value}</span>
            </div>
          ))}
        </section>
      )}
      {amountInWords && <p className="break-inside-avoid text-[11px] leading-[15px]"><span className={muted}>Amount in words: </span>{amountInWords}</p>}

      {/* Notes: terms, bank details, remarks */}
      {shownNotes.length > 0 && (
        <section className="grid break-inside-avoid grid-cols-2 gap-x-[20px] gap-y-[10px]">
          {shownNotes.map((n) => (
            <div key={n.label} className="flex flex-col gap-[1px] text-[11px] leading-[15px]">
              <p className={label}>{n.label}</p>
              <div className="whitespace-pre-line">{n.body}</div>
            </div>
          ))}
        </section>
      )}

      {/* Screen only: pushes the footer to the bottom of the A4 preview. In print the footer follows the content. */}
      <div className="min-h-[24px] flex-1 print:hidden" />
      {signatures && (
        <footer className={`grid break-inside-avoid grid-cols-2 gap-[24px] pt-[36px] text-[11px] leading-[15px] ${muted}`}>
          <p className="border-t border-[#a1a1aa] pt-[4px]">{signatures[0]}</p>
          <p className="border-t border-[#a1a1aa] pt-[4px] text-right">{signatures[1]}</p>
        </footer>
      )}
    </article>
  );
}
