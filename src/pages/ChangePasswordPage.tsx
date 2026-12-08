// Change password (migration 035; no Figma frame: built like the login card from 00 · Foundations + 01 · Components).
// Two ways in:
//   - forced: after a System Admin reset the account has must_change_password; RequireAuth sends every route here and
//     the API answers 403 PASSWORD_CHANGE_REQUIRED elsewhere, so the only ways out are changing it or signing out;
//   - voluntary: "Change password" in the user menu.
// POST /auth/change-password { current_password, new_password, confirm_password } -> a fresh token pair; every other
// session of the user ends (the server revokes them). The rule checklist mirrors the server (src/auth/passwordPolicy.ts).
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { IconCheck, IconEye, IconEyeOff, IconKey, IconX } from '@tabler/icons-react';
import { api } from '../api/endpoints';
import { apiErrorMessages } from '../api/http';
import { useAuth, useMe } from '../auth/AuthProvider';
import { homeFor } from '../auth/access';
import { passwordChecks, passwordOk } from '../auth/passwordPolicy';
import { Button, InlineAlert } from '../ui/primitives';
import { MissingFields, RequiredLabel, useRequired } from '../ui/forms/required';
import { LogoMark } from '../ui/LogoMark';

export function ChangePasswordPage() {
  const me = useMe();
  const { logout } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const forced = !!me.must_change_password;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const [touched, setTouched] = useState(false);
  const currentLabel = forced ? 'Temporary password' : 'Current password';
  // All three are mandatory here and in the API (ChangePasswordDto). The rules / match checks stay on submit + inline.
  const req = useRequired({
    current: { label: currentLabel, value: current },
    next: { label: 'New password', value: next },
    confirm: { label: 'Confirm new password', value: confirm },
  });

  const checks = passwordChecks(next, me.login_id);
  const mismatch = confirm.length > 0 && confirm !== next;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!req.ok) { req.showAll(); return; }
    if (!passwordOk(next, me.login_id)) { setError(['The new password does not meet the rules below.']); return; }
    if (next !== confirm) { setError(['The new password and its confirmation do not match.']); return; }
    if (next === current) { setError(['The new password must be different from the current one.']); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await api.changePassword({ current_password: current, new_password: next, confirm_password: confirm });
      await qc.fetchQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 0 }); // the cached me still says must change
      navigate(homeFor(r.user.role), { replace: true, state: { passwordChanged: true } });
    } catch (err) {
      setError(apiErrorMessages(err));
    } finally {
      setBusy(false);
    }
  }

  const input = 'h-[52px] w-full rounded-xl border border-line-strong bg-surface pl-3 pr-12 text-base focus:border-line-focus focus:outline-none';
  return (
    <div className="flex min-h-full items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex items-center gap-3">
          <LogoMark className="h-10 w-10 shrink-0" />
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-[0.04em] text-brand-logo">BRIGHTECH GROUP</p>
            <p className="text-sm text-fg-2">Job Management System</p>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-[10px] border border-line bg-surface p-5">
          <div className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold leading-[26px]">{forced ? 'Set a new password' : 'Change password'}</h1>
            <p className="break-words text-sm leading-5 text-fg-2">
              {me.full_name} · <span className="font-mono text-[13px]">{me.login_id}</span>
            </p>
          </div>

          {forced && (
            <InlineAlert tone="progress" title="Your password was reset">
              Sign-in used a temporary password from your System Admin. Choose your own password to continue.
            </InlineAlert>
          )}
          {error && (
            <InlineAlert tone="blocked" title="Couldn't change your password">
              {error.length === 1 ? error[0] : <ul className="list-disc pl-4">{error.map((m, i) => <li key={i}>{m}</li>)}</ul>}
            </InlineAlert>
          )}

          <PasswordField id="current-password" label={currentLabel} value={current}
            onChange={setCurrent} show={show} onToggle={() => setShow((s) => !s)} autoComplete="current-password" className={input}
            error={req.error('current')} onBlur={() => req.touch('current')} />
          <PasswordField id="new-password" label="New password" value={next} onChange={setNext} show={show}
            onToggle={() => setShow((s) => !s)} autoComplete="new-password" className={input}
            error={req.error('next')} onBlur={() => req.touch('next')} />

          <ul className="flex flex-col gap-1" aria-label="Password rules">
            {checks.map((c) => (
              <li key={c.key} className={`flex items-start gap-2 text-sm leading-5 ${c.ok ? 'text-st-success-fg' : touched || next ? 'text-fg-2' : 'text-fg-muted'}`}>
                {c.ok ? <IconCheck size={16} className="mt-0.5 shrink-0" aria-label="met" /> : <IconX size={16} className="mt-0.5 shrink-0" aria-label="not met" />}
                <span className="min-w-0">{c.label}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-1.5">
            <PasswordField id="confirm-password" label="Confirm new password" value={confirm} onChange={setConfirm} show={show}
              onToggle={() => setShow((s) => !s)} autoComplete="new-password" className={input}
              error={req.error('confirm')} onBlur={() => req.touch('confirm')} />
            {mismatch && <p className="text-sm leading-5 text-st-blocked-fg">Doesn't match the new password.</p>}
          </div>

          <p className="text-sm leading-5 text-fg-2">Changing your password signs you out everywhere else.</p>

          <MissingFields missing={req.missing} />
          <Button type="submit" block busy={busy} disabled={!req.ok} icon={<IconKey size={20} />}>Change password</Button>
          {forced ? (
            <Button type="button" kind="secondary" block disabled={busy} onClick={() => void logout()}>Sign out</Button>
          ) : (
            <Button type="button" kind="secondary" block disabled={busy} onClick={() => navigate(-1)}>Cancel</Button>
          )}
        </form>
      </div>
    </div>
  );
}

function PasswordField({ id, label, value, onChange, show, onToggle, autoComplete, className, error, onBlur }: {
  id: string; label: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void;
  autoComplete: string; className: string; error?: string | null; onBlur?: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium leading-6"><RequiredLabel required>{label}</RequiredLabel></label>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value} maxLength={200}
          onChange={(e) => onChange(e.target.value)} onBlur={onBlur} className={className} aria-required
          aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined} />
        <button type="button" onClick={onToggle} aria-label={show ? 'Hide passwords' : 'Show passwords'}
          className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-fg-2 hover:bg-subtle">
          {show ? <IconEyeOff size={20} /> : <IconEye size={20} />}
        </button>
      </div>
      {error && <p id={`${id}-error`} className="text-sm leading-5 text-st-blocked-fg">{error}</p>}
    </div>
  );
}
