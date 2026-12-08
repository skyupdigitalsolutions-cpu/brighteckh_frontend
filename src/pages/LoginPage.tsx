// No login frame exists in Figma — built from 00 · Foundations tokens + 01 · Components (Button, Text field,
// Inline alert). POST /api/auth/login { login_id, password } → TokenPairResponse.
// Mandatory fields: both are marked required, but "Sign in" is NEVER disabled here. A browser's saved-password autofill can
// keep the filled value away from the page (no input event) until the user interacts, so a disabled button would look broken
// on the first screen everyone sees. Instead, submit reads the inputs' REAL values (autofill included), syncs them into state,
// and only then shows the inline "Enter your …" errors + "Still needed" if a field is genuinely empty. The two inputs are
// UNCONTROLLED (no value prop): React never writes their values, so a re-render can't wipe an autofilled value it hasn't seen;
// the loginId / password state only mirrors them for the required-field messages.
import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { IconEye, IconEyeOff, IconLogin2 } from '@tabler/icons-react';
import { apiErrorMessages, apiStatus } from '../api/http';
import { api } from '../api/endpoints';
import { useAuth } from '../auth/AuthProvider';
import { homeFor } from '../auth/access';
import { Button, InlineAlert } from '../ui/primitives';
import { MissingFields, RequiredLabel, useRequired } from '../ui/forms/required';
import { LogoMark } from '../ui/LogoMark';

type LocState = { from?: string; expired?: boolean } | null;

export function LoginPage() {
  const { me, loading, login } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const state = loc.state as LocState;
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const [forgot, setForgot] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const loginRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // Both are mandatory here and in the API (LoginDto: "Login ID is required." / "Password is required.").
  const req = useRequired({
    loginId: { label: 'Login ID', value: loginId, message: 'Enter your login ID' },
    password: { label: 'Password', value: password, message: 'Enter your password' },
  });

  if (!loading && me) return <Navigate to={state?.from ?? homeFor(me.role)} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    // The DOM value wins: autofill may have filled an input without React seeing an input event.
    const id = loginRef.current?.value ?? loginId;
    const pw = passwordRef.current?.value ?? password;
    if (id !== loginId) setLoginId(id);
    if (pw !== password) setPassword(pw);
    if (!id.trim() || !pw) {
      setTried(true);
      req.showAll();
      (!id.trim() ? loginRef : passwordRef).current?.focus();
      return;
    }
    setTried(false);
    setBusy(true);
    setError(null);
    try {
      const signedIn = await login(id.trim(), pw);
      if (signedIn.must_change_password) navigate('/change-password', { replace: true });
      else navigate(state?.from ?? homeFor(signedIn.role), { replace: true });
    } catch (err) {
      // 401 = wrong ID/password or disabled login; the server doesn't say which, and neither do we.
      setError(apiStatus(err) === 401 ? ['Login ID or password is incorrect.'] : apiErrorMessages(err));
    } finally {
      setBusy(false);
    }
  }

  const FORGOT = 'Contact your System Admin to reset your password.';
  async function forgotPassword() {
    setError(null);
    setForgot(FORGOT);
    const id = (loginRef.current?.value ?? loginId).trim();
    if (!id) return;
    // Recorded for the admin's audit trail; the answer is the same for every login (and on a rate-limit refusal).
    try { setForgot((await api.forgotPassword({ login_id: id })).message); } catch { /* same message */ }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-6 flex items-center gap-3">
          <LogoMark className="h-10 w-10 shrink-0" />
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-[0.04em] text-brand-logo">BRIGHTECH GROUP</p>
            <p className="text-sm text-fg-2">Job Management System</p>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-[10px] border border-line bg-surface p-5">
          <h1 className="text-xl font-semibold leading-[26px]">Sign in</h1>

          {state?.expired && !error && (
            <InlineAlert tone="neutral" title="Your session ended">Sign in again to continue.</InlineAlert>
          )}
          {error && (
            <InlineAlert tone="blocked" title="Couldn't sign you in">
              {error.length === 1 ? error[0] : <ul className="list-disc pl-4">{error.map((m, i) => <li key={i}>{m}</li>)}</ul>}
            </InlineAlert>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-id" className="text-base font-medium leading-6"><RequiredLabel required>Login ID</RequiredLabel></label>
            <input
              id="login-id"
              ref={loginRef}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => setLoginId(e.target.value)}
              onBlur={(e) => { setLoginId(e.target.value); req.touch('loginId'); }}
              maxLength={120}
              aria-required
              aria-invalid={!!req.error('loginId') || undefined}
              aria-describedby={req.error('loginId') ? 'login-id-error' : undefined}
              className="h-[52px] rounded-xl border border-line-strong bg-surface px-3 text-base focus:border-line-focus focus:outline-none"
            />
            {req.error('loginId')
              ? <p id="login-id-error" className="text-sm leading-5 text-st-blocked-fg">{req.error('loginId')}</p>
              : <p className="text-sm leading-5 text-fg-2">Your employee code</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="text-base font-medium leading-6"><RequiredLabel required>Password</RequiredLabel></label>
            <div className="relative">
              <input
                id="password"
                ref={passwordRef}
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
                onBlur={(e) => { setPassword(e.target.value); req.touch('password'); }}
                maxLength={200}
                aria-required
                aria-invalid={!!req.error('password') || undefined}
                aria-describedby={req.error('password') ? 'password-error' : undefined}
                className="h-[52px] w-full rounded-xl border border-line-strong bg-surface pl-3 pr-12 text-base focus:border-line-focus focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-fg-2 hover:bg-subtle"
              >
                {show ? <IconEyeOff size={20} /> : <IconEye size={20} />}
              </button>
            </div>
            {req.error('password') && <p id="password-error" className="text-sm leading-5 text-st-blocked-fg">{req.error('password')}</p>}
          </div>

          {forgot && (
            <InlineAlert tone="neutral" title="Forgot your password?">
              {forgot} They will give you a temporary password, which you change the next time you sign in.
            </InlineAlert>
          )}

          {tried && <MissingFields missing={req.missing} />}
          <Button type="submit" block busy={busy} icon={<IconLogin2 size={20} />}>Sign in</Button>
          <button
            type="button"
            onClick={forgotPassword}
            className="self-center rounded-md px-2 py-1 text-sm font-medium text-accent underline-offset-2 hover:underline"
          >
            Forgot password?
          </button>
        </form>
      </div>
    </div>
  );
}
