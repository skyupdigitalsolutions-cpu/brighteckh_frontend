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
  // Another tab may have rotated the token since this one loaded: use the stored (latest) one, never a stale in-memory copy,
  // or the replay revokes the login in every tab.
  if (!refreshing) refreshToken = read(() => localStorage, REFRESH_KEY) ?? refreshToken;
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

/**
 * Server text that must never reach a client: framework routing errors ("Cannot GET /api/customers?..."), validation
 * errors that name a request property ("roles.property x should not exist"), URLs / API paths, stack frames, raw
 * database errors and generic framework phrases. Anything matching is replaced by a plain sentence (by status).
 */
const TECHNICAL = [
  /\bCannot (?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/i,
  /https?:\/\//i,
  /(?:^|[\s"'(])\/api\//i,
  /\bshould not exist\b/i,
  /^\s*[\w.]+\.property\b/i,
  /\binternal server error\b/i,
  /\bat\s+\S+\s+\(?[^\s)]+:\d+:\d+\)?/,
  /\b[A-Z][A-Za-z]+(?:Exception|Error):/,
  /\bstatusCode\b/,
  /\b(?:relation|column|table|constraint)\s+"[^"]+"/i,
  /\bviolates (?:not-null|check|foreign key|unique) constraint\b/i,
  /\bsyntax error at or near\b/i,
  /\b(?:ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN)\b/,
  /\bunexpected token\b.*\bjson\b/i,
];
export const isTechnicalText = (t: string) => TECHNICAL.some((re) => re.test(t));

/** Plain replacement for a technical / empty error, by HTTP status (and the raw text when it tells us the cause). */
export function plainFailure(status: number | undefined, raw = ''): string {
  if (/\bCannot (?:GET|POST|PUT|PATCH|DELETE)\b/i.test(raw)) {
    return "This part of the app isn't available on the server yet. Please try again later; if it keeps happening, tell your System Admin the server may need updating.";
  }
  if (/should not exist/i.test(raw)) {
    return "The server didn't recognise part of this form, so nothing was saved. Refresh the page and try again; if it keeps happening, tell your System Admin the server may need updating.";
  }
  if (status === 401) return 'Your session has ended. Please sign in again.';
  if (status === 403) return "You don't have permission to do this. Ask your System Admin if you need access.";
  if (status === 404) return "We couldn't find this record. It may have been removed; go back and try again.";
  if (status === 408 || status === 504) return 'The server took too long to answer. Please try again.';
  if (status === 413) return 'That file is too large to upload.';
  if (status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  if (status && status >= 500) return 'Something went wrong on the server. Please try again; if it keeps happening, tell your System Admin.';
  // a refused business step whose server text was technical: say what the database rule means instead of a generic line
  const db = dbRuleText(raw);
  if (db) return db;
  if (status === 409) return 'This was already done, or someone else changed it first. Refresh the page to see the latest state.';
  return 'This step was refused because the record has changed or a required detail is missing. Refresh the page to see the latest state, then try again.';
}

/** Plain meaning of a raw database rule message (the API's DbErrorFilter does the same server-side; this covers older servers). */
function dbRuleText(raw: string): string | null {
  if (/duplicate key value violates unique constraint/i.test(raw)) {
    return 'This already exists: it was done before (for example a PO already raised for this line). Refresh the page and open the existing record instead.';
  }
  if (/violates foreign key constraint/i.test(raw)) {
    return /is still referenced/i.test(raw)
      ? 'This is still used by other records, so it cannot be removed.'
      : 'Something this refers to no longer exists. Pick it again from the list and retry.';
  }
  const nn = /null value in column "([^"]+)"/i.exec(raw);
  if (nn) return `${nn[1].replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())} is required.`;
  if (/violates check constraint/i.test(raw)) return 'A value entered is not allowed for this step. Check the details and try again.';
  if (/value too long for type/i.test(raw)) return 'A value is too long for this field. Shorten it and try again.';
  if (/invalid input syntax for type uuid/i.test(raw)) return 'A record reference is not valid. Pick the record again from the list.';
  return null;
}

/** NestJS error body is { statusCode, message: string | string[], error }; DB trigger text arrives in `message`. */
export function apiErrorMessages(e: unknown): string[] {
  if (axios.isAxiosError(e)) {
    if (!e.response) return ["Can't reach the server. Check your connection, then try again."];
    const status = e.response.status;
    const data = e.response.data as { message?: unknown } | string | undefined;
    const m = typeof data === 'object' && data ? data.message : undefined;
    const raw = (Array.isArray(m) ? m.filter((x): x is string => typeof x === 'string') : typeof m === 'string' && m ? [m] : []);
    // never show framework / stack / URL text; a 5xx's message is never meant for users
    if (!raw.length || status >= 500 || raw.some(isTechnicalText)) return [plainFailure(status, raw.join(' '))];
    // shown to users: the server's developer phrasing ("BR08: ... -- ... (11C-07)") is cleaned for display only
    const out = [...new Set(raw.map(humanizeServerText))];
    return out.some(isTechnicalText) ? [plainFailure(status, raw.join(' '))] : out;
  }
  if (e instanceof Error && e.message && !isTechnicalText(e.message) && !/^Request failed with status code/i.test(e.message)) return [e.message];
  return ['Something went wrong. Please try again.'];
}
export const apiErrorText = (e: unknown) => apiErrorMessages(e).join(' · ');
export const apiStatus = (e: unknown) => (axios.isAxiosError(e) ? e.response?.status : undefined);
