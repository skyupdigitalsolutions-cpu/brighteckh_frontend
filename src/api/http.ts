import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { TokenPair } from './types';
import { humanizeServerText } from '../lib/serverText';

/**
 * Backend origin, ONLY from VITE_API_BASE_URL (build-time; e.g. https://brighteckhbackend-production.up.railway.app, or
 * http://localhost:3000 in .env for local dev). The API lives under /api on it; a value that already ends in /api is
 * accepted too. Missing = a misconfigured build: fail loudly instead of silently calling the wrong host.
 */
function apiOrigin(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
  if (!raw) throw new Error('VITE_API_BASE_URL is not set: the build does not know the API origin (see .env.example / DEPLOY.md).');
  return raw.replace(/\/+$/, '').replace(/\/api$/, '');
}
export const API_ORIGIN = apiOrigin();

// Token store. Access token: memory + sessionStorage (survives reload, not new tabs).
// Refresh token: localStorage. Storage can throw (private mode / blocked data), so it is guarded.
const ACCESS_KEY = 'bt.access';
const REFRESH_KEY = 'bt.refresh';
function read(store: () => Storage, k: string): string | null {
  try { return store().getItem(k); } catch { return null; }
}
function write(store: () => Storage, k: string, v: string | null) {
  try { if (v === null) store().removeItem(k); else store().setItem(k, v); } catch { /* storage unavailable */ }
}
let accessToken: string | null = read(() => sessionStorage, ACCESS_KEY);
let refreshToken: string | null = read(() => localStorage, REFRESH_KEY);

export const tokens = {
  get access() { return accessToken; },
  get refresh() { return refreshToken; },
  set(pair: Pick<TokenPair, 'access_token' | 'refresh_token'>) {
    accessToken = pair.access_token;
    refreshToken = pair.refresh_token;
    write(() => sessionStorage, ACCESS_KEY, accessToken);
    write(() => localStorage, REFRESH_KEY, refreshToken);
  },
  clear() {
    accessToken = null;
    refreshToken = null;
    write(() => sessionStorage, ACCESS_KEY, null);
    write(() => localStorage, REFRESH_KEY, null);
  },
};

/** Fired when the session can't be refreshed any more; AuthProvider listens and routes to /login. */
export const SESSION_EXPIRED = 'bt:session-expired';
/** The API answered 403 PASSWORD_CHANGE_REQUIRED (account reset by an admin): AuthProvider routes to /change-password. */
export const PASSWORD_CHANGE_REQUIRED = 'bt:password-change-required';

export const http = axios.create({ baseURL: `${API_ORIGIN}/api`, timeout: 30_000 });

http.interceptors.request.use((cfg) => {
  if (accessToken) cfg.headers.set('Authorization', `Bearer ${accessToken}`);
  return cfg;
});

// Single-flight refresh. The backend rotates refresh tokens and revokes the whole login chain
// if a rotated token is replayed, so concurrent 401s must share ONE POST /auth/refresh.
let refreshing: Promise<string | null> | null = null;
function refreshAccess(): Promise<string | null> {
  if (!refreshToken) return Promise.resolve(null);
  refreshing ??= axios
    .post<TokenPair>(`${API_ORIGIN}/api/auth/refresh`, { refresh_token: refreshToken })
    .then((r) => { tokens.set(r.data); return r.data.access_token; })
    .catch(() => { tokens.clear(); return null; })
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Several queries 401 at once when a session dies: announce it once per burst, not once per request.
let expiredAnnounced = false;
function sessionExpired() {
  tokens.clear();
  if (expiredAnnounced) return;
  expiredAnnounced = true;
  window.dispatchEvent(new Event(SESSION_EXPIRED));
  setTimeout(() => { expiredAnnounced = false; }, 2_000);
}

type Retriable = InternalAxiosRequestConfig & { _retried?: boolean };
http.interceptors.response.use(undefined, async (err: AxiosError) => {
  const cfg = err.config as Retriable | undefined;
  const url = cfg?.url ?? '';
  // Any 401 (outside login / refresh) means the session is gone unless ONE refresh fixes it: try that once, and if it
  // fails, or the retried request is still 401, end the session -> AuthProvider clears the cache and routes to /login,
  // so no screen keeps rendering half-loaded data.
  if (err.response?.status === 401 && cfg && !/\/auth\/(login|refresh)$/.test(url)) {
    if (!cfg._retried) {
      cfg._retried = true;
      const fresh = await refreshAccess();
      if (fresh) {
        cfg.headers.set('Authorization', `Bearer ${fresh}`);
        return http(cfg);
      }
    }
    sessionExpired();
  }
  if (err.response?.status === 403 && (err.response.data as { error?: string } | undefined)?.error === 'PASSWORD_CHANGE_REQUIRED') {
    window.dispatchEvent(new Event(PASSWORD_CHANGE_REQUIRED));
  }
  throw err;
});

/** NestJS error body is { statusCode, message: string | string[], error }; DB trigger text arrives in `message`. */
export function apiErrorMessages(e: unknown): string[] {
  if (axios.isAxiosError(e)) {
    if (!e.response) return ["Can't reach the server. Check your connection, then try again."];
    const m = (e.response.data as { message?: string | string[] } | undefined)?.message;
    // shown to users: the server's developer phrasing ("BR08: ... -- ... (11C-07)") is cleaned for display only
    if (Array.isArray(m)) return m.map(humanizeServerText);
    if (typeof m === 'string' && m) return [humanizeServerText(m)];
    return [`Request failed (${e.response.status})`];
  }
  return [e instanceof Error ? e.message : 'Something went wrong'];
}
export const apiErrorText = (e: unknown) => apiErrorMessages(e).join(' · ');
export const apiStatus = (e: unknown) => (axios.isAxiosError(e) ? e.response?.status : undefined);
