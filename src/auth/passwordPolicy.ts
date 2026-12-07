// Mirror of the API's password rule (brightech-jms src/modules/auth/password-policy.ts, migration 035). The server
// enforces it; this only drives the live checklist on the change-password screen.
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX_BYTES = 72;

export type PasswordCheck = { key: string; label: string; ok: boolean };

export function passwordChecks(pw: string, loginId?: string | null): PasswordCheck[] {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const bytes = new TextEncoder().encode(pw).length;
  const id = (loginId ?? '').trim().toLowerCase();
  return [
    { key: 'len', label: `At least ${PASSWORD_MIN} characters`, ok: pw.length >= PASSWORD_MIN && bytes <= PASSWORD_MAX_BYTES },
    { key: 'mix', label: '3 of: lower-case, upper-case, number, symbol', ok: classes >= 3 },
    { key: 'id', label: 'Does not contain your login ID', ok: pw.length > 0 && !(id.length >= 3 && pw.toLowerCase().includes(id)) },
  ];
}

export const passwordOk = (pw: string, loginId?: string | null) =>
  passwordChecks(pw, loginId).every((c) => c.ok) && new Set(pw).size > 1;
