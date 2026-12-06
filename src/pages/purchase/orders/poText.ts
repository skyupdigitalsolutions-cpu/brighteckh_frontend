// PO register text helpers shared by the Purchase (O0) and Management (MP0) registers.
import type { PoListRow } from './api';
import { fmtIso } from '../../../lib/format';

const dm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
const dayMonthTs = (iso: string | null | undefined) => fmtIso(dm, iso);
const dayMonthDate = (d: string | null | undefined) => {
  const m = d ? /^(\d{4})-(\d{2})-(\d{2})/.exec(d) : null;
  return m ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short' }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))) : '—';
};

/** Expected column: what the PO is waiting for, or when it arrived (also the Management register). */
export function expectedText(r: Pick<PoListRow, 'po_status' | 'last_received_at' | 'expected_date'>): string {
  switch (r.po_status) {
    case 'DRAFT': case 'CANCELLED': case 'CLOSED': return '—';
    case 'RECEIVED': return r.last_received_at ? `Received ${dayMonthTs(r.last_received_at)}` : '—';
    default: return dayMonthDate(r.expected_date);
  }
}
