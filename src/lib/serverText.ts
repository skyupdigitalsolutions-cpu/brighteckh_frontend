// Server text -> client-facing text. DISPLAY ONLY: the API keeps its exact wording (tests and logs match on it).
// DB guards phrase their refusals for developers: "BR08: invoice blocked -- item on line 1 has no valid HSN code in the
// Item Master (hsn_tax); product HSN is per item", "BR11: CLIENT-UNCONFIRMED -- ... (11C-07)". Users should read
// "Invoice blocked: item on line 1 has no valid HSN code in the Item Master; product HSN is per item".
// Rules (in order):
//   1. drop the module prefix ("BR08:", "BR12:", "CAL:", "append_only:");
//   2. "CLIENT-UNCONFIRMED" -> "Not set up yet";
//   3. " -- " -> ": " (the first) / "; " (later ones);
//   4. drop parentheses that hold only reference codes or internal names: (11C-07), (P-12), (T08), (D6), (10A-05, T14),
//      (hsn_tax), (supplier_writeoff_authority_role) — never parentheses with words or values;
//   5. other snake_case words read as words ("role_code" -> "role code"); UPPER_CASE enum values are left alone;
//   6. tidy spaces before punctuation, capitalise the first letter.

const PREFIX = /^\s*(?:BR\s?-?\d{2}[A-Z]?|BRCM|FDN|CAL|[a-z]+(?:_[a-z]+)+)\s*:\s*/;
const CODE = String.raw`(?:\d{2}[A-C]-\d{2}(?:\/\d{2})*|P-?\d{1,2}|T\d{1,2}|D\d{1,2}|[A-Z]{2,4}-\d{2}|[a-z]+(?:_[a-z0-9]+)+)`;
const CODE_PARENS = new RegExp(String.raw`\s*\(\s*${CODE}(?:\s*[,;/]\s*${CODE})*\s*\)`, 'g');
const SNAKE = /\b([a-z]+(?:_[a-z0-9]+)+)\b/g;

export function humanizeServerText(raw: string | null | undefined): string {
  if (raw == null) return '';
  let s = String(raw).replace(PREFIX, '');
  s = s.replace(/CLIENT-UNCONFIRMED\s*(?:--|:)?\s*/g, 'Not set up yet: ');
  let first = true;
  s = s.replace(/\s+--\s+/g, () => { const r = first ? ': ' : '; '; first = false; return r; });
  s = s.replace(CODE_PARENS, '');
  s = s.replace(SNAKE, (w) => w.replace(/_/g, ' '));
  s = s.replace(/\s+([,;:.)])/g, '$1').replace(/:\s*:/g, ':').replace(/\s{2,}/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
