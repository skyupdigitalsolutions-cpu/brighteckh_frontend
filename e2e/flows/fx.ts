// Shared machinery for the cross-role flow suite. See e2e/flows/README.md.
//
// - Isolated data: every flow seeds its OWN employees / customer / supplier / items, all suffixed with a per-run RUN id, on
//   the disposable DB (stack.mjs). assertDisposable() refuses any non-local database.
// - One authenticated browser context per role: tokens from POST /api/auth/login, seeded into sessionStorage/localStorage
//   before the app boots (same as e2e/support.ts — no password is ever typed into the UI).
// - Every step: `[ROLE] what`, a screenshot into the test's output folder, and a loud failure if the role's page saw ANY
//   API error response (the source of every error toast / FormErrors) or an uncaught page error, unless the step declares
//   the error it expects (negative checks such as the refund cap).
// - Steps done through the API (not the UI) are marked `[ROLE] (api) ...` so the report never passes them off as UI.
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';
// @ts-expect-error -- plain ESM helper shared with the CLI (no types)
import { FLOW_API, FLOW_DB_URL, assertDisposable } from './stack.mjs';

export const API: string = FLOW_API;
export const RUN = `${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1e3)}`;
const PASSWORD = `flow-${RUN}-${randomBytes(9).toString('base64url')}`;

export type Role = 'PURCHASE' | 'ENGINEER' | 'SALES' | 'STORES_QUALITY' | 'FINANCE' | 'MANAGEMENT' | 'SYSTEM_ADMIN';
export type User = { id: string; loginId: string; role: Role; name: string };

// ------------------------------------------------------------------ DB (disposable only)
let pool: pg.Pool | null = null;
export function db(): pg.Pool {
  assertDisposable(FLOW_DB_URL);
  pool ??= new pg.Pool({ connectionString: FLOW_DB_URL, max: 3 });
  return pool;
}
export async function sql<T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await db().query<T>(text, params)).rows;
}
export async function closeDb() { await pool?.end(); pool = null; }

export async function companyId(): Promise<string> {
  return (await sql<{ id: string }>(`SELECT id FROM legal_entities WHERE entity_code='BLR'`))[0].id;
}

/** A login for this run: employee + credential (bcrypt, same as the backend's own fixtures). */
let employeeSeq = 0;
/**
 * An employee code unique per CALL (employees_company_id_employee_code_key). `FL-<label>-<RUN>` alone repeats when a
 * flow's team and an extra user share a label (flow 12: createTeam('MD') makes MD-SAL, then createUser('SALES', 'MD-SAL')).
 * varchar(40): the label is trimmed so RUN + sequence always fit.
 */
export function uniqueEmployeeCode(label: string): string {
  return `FL-${label.slice(0, 14)}-${RUN}-${++employeeSeq}`.slice(0, 40);
}

export async function createUser(role: Role, label: string): Promise<User> {
  const co = await companyId();
  const code = uniqueEmployeeCode(label);
  const name = `Flow ${label} ${RUN}`;
  const id = (await sql<{ id: string }>(
    `INSERT INTO employees(company_id,employee_code,full_name,role_code) VALUES ($1,$2,$3,$4) RETURNING id`, [co, code, name, role]))[0].id;
  await sql(`INSERT INTO employee_credentials(employee_id,login_id,password_hash) VALUES ($1,$2,$3)`, [id, code, await bcrypt.hash(PASSWORD, 8)]);
  return { id, loginId: code, role, name };
}

/** The roles every flow uses, one employee each (+ extras created by the spec, e.g. a second Purchase for maker-checker). */
export async function createTeam(flow: string) {
  const t = {
    purchase: await createUser('PURCHASE', `${flow}-PUR`),
    engineer: await createUser('ENGINEER', `${flow}-ENG`),
    sales: await createUser('SALES', `${flow}-SAL`),
    stores: await createUser('STORES_QUALITY', `${flow}-STO`),
    finance: await createUser('FINANCE', `${flow}-FIN`),
    admin: await createUser('SYSTEM_ADMIN', `${flow}-ADM`),
    mgmt: await createUser('MANAGEMENT', `${flow}-MGT`),
  };
  await ensureLocations();
  return t;
}
export type Team = Awaited<ReturnType<typeof createTeam>>;

/** Ledger locations the seed does not create (BR-13 supplier returns, BR-12 returned goods). Idempotent. */
export async function ensureLocations() {
  const co = await companyId();
  for (const [code, role] of [['SRET', 'SUPPLIER_RETURN'], ['RETD', 'RETURNED'], ['TRAN', 'IN_TRANSIT']]) {
    await sql(`INSERT INTO fdn_inventory_locations(company_id,code,role) VALUES ($1,$2,$3) ON CONFLICT (company_id,code) DO NOTHING`, [co, code, role]);
  }
}

let uniqueSeq = 0;
/** A tag unique per CALL (not just per run): RUN is shared by every flow in a worker, so a fixed label repeats. */
export function uniqueTag(label: string): string {
  return `${label} ${RUN}-${++uniqueSeq}${randomBytes(2).toString('hex').toUpperCase()}`;
}

/** A GSTIN unique to this run + label (040 refuses a second customer with the same GSTIN in a company). */
export function uniqueGstin(label: string, state = '29'): string {
  const h = createHmac('sha256', 'flow-gstin').update(`${RUN}|${label}`).digest();
  const L = (i: number) => String.fromCharCode(65 + (h[i] % 26));
  return `${state}${L(0)}${L(1)}${L(2)}${L(3)}${L(4)}${String(h.readUInt32BE(8) % 10000).padStart(4, '0')}${L(5)}1Z5`;
}

/** An APPROVED customer of this run (Karnataka GSTIN → intra-state CGST + SGST). */
export async function createCustomer(label: string) {
  const co = await companyId();
  return (await sql<{ id: string; customer_code: string; customer_name: string }>(
    `INSERT INTO customers(company_id,customer_code,customer_name,status,gstin,state_code,billing_address,credit_days)
     VALUES ($1,$2,$3,'APPROVED',$4,'29','Flow test address, Bengaluru',30) RETURNING id, customer_code, customer_name`,
    [co, `FL-CUST-${label}-${RUN}`, `Flow Customer ${label} ${RUN}`, uniqueGstin(label)]))[0];
}

/** An ACTIVE supplier of this run (supplier_code is varchar(20): FS + first 4 chars of the label + RUN). */
export async function createSupplier(label: string) {
  return (await sql<{ id: string; supplier_code: string; legal_name: string }>(
    `INSERT INTO fdn_suppliers(supplier_code,legal_name,display_name,status,gstin) VALUES ($1,$2,$2,'ACTIVE','29AAACS1234A1Z5')
     RETURNING id, supplier_code, legal_name`, [`FS${label.slice(0, 4)}${RUN}`.slice(0, 20), `Flow Supplier ${label} ${RUN}`]))[0];
}

// ------------------------------------------------------------------ API (fast-forward / reads)
type Tokens = { access_token: string; refresh_token: string };
export async function login(u: User): Promise<Tokens> {
  const r = await fetch(`${API}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login_id: u.loginId, password: PASSWORD }),
  });
  if (!r.ok) throw new Error(`login ${u.loginId} failed: ${r.status} ${await r.text()}`);
  return r.json() as Promise<Tokens>;
}

const apiTokens = new Map<string, string>();
/** Calls the API as a user (its own login chain, separate from the browser's). Throws with the server message on >= 400. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- API JSON is untyped here; specs narrow it
export async function apiAs<T = any>(u: User, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown,
  opts: { idem?: boolean | string; expectStatus?: number } = {}): Promise<T> {
  let tok = apiTokens.get(u.id);
  if (!tok) { tok = (await login(u)).access_token; apiTokens.set(u.id, tok); }
  const headers: Record<string, string> = { authorization: `Bearer ${tok}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (opts.idem) headers['idempotency-key'] = typeof opts.idem === 'string' ? opts.idem : `flow-${RUN}-${randomUUID()}`;
  const r = await fetch(`${API}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  const json = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (opts.expectStatus !== undefined) {
    if (r.status !== opts.expectStatus) throw new Error(`${method} ${path} as ${u.role}: expected ${opts.expectStatus}, got ${r.status} ${text}`);
    return json as T;
  }
  if (r.status >= 400) throw new Error(`${method} ${path} as ${u.role} -> ${r.status}: ${text}`);
  return json as T;
}

// ------------------------------------------------------------------ role panels
export type Panel = {
  user: User; role: Role; ctx: BrowserContext; page: Page;
  /** API error responses / page errors seen since the last step boundary. */
  errors: string[];
};

/** A fresh browser context logged in as `user` (video: video-<role>/ in the test's output folder; trace: the runner's trace.zip). */
export async function openPanel(browser: Browser, info: TestInfo, user: User): Promise<Panel> {
  const tokens = await login(user);
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: info.outputPath(`video-${user.role.toLowerCase()}`), size: { width: 1440, height: 900 } },
  });
  await ctx.addInitScript(([access, refresh]) => {
    try {
      if (!window.sessionStorage.getItem('bt.access')) {
        window.sessionStorage.setItem('bt.access', access);
        window.localStorage.setItem('bt.refresh', refresh);
      }
    } catch { /* storage blocked */ }
  }, [tokens.access_token, tokens.refresh_token]);
  const page = await ctx.newPage();
  const panel: Panel = { user, role: user.role, ctx, page, errors: [] };
  page.on('response', (r) => {
    if (r.url().startsWith(`${API}/api/`) && r.status() >= 400) {
      panel.errors.push(`${r.request().method()} ${r.url().slice(API.length)} -> ${r.status()}`);
    }
  });
  page.on('pageerror', (e) => panel.errors.push(`page error: ${e.message}`));
  return panel;
}

/** Closes the role contexts (flushes their videos). The runner's trace (config `trace: 'on'`) already records every
 *  context made from the `browser` fixture: one trace.zip per flow holds all role panels. */
export async function closePanels(...panels: Panel[]) {
  for (const p of panels) await p.ctx.close();
}

// ------------------------------------------------------------------ steps
let stepNo = 0;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * One handoff step, titled `[ROLE] title` (the matrix reporter keys on the role tag). After `fn`: a full-page screenshot of
 * the panel into the test output folder, then a hard failure if the panel saw an API error / page error, unless it matches
 * `expectError` (and then it MUST have happened).
 */
export async function step(panel: Panel, title: string, fn: () => Promise<void>, opts: { expectError?: RegExp } = {}) {
  await test.step(`[${panel.role}] ${title}`, async () => {
    panel.errors.length = 0;
    try {
      await fn();
    } finally {
      const n = String(++stepNo).padStart(2, '0');
      const path = test.info().outputPath(`step-${n}-${panel.role.toLowerCase()}-${slug(title)}.png`);
      await panel.page.screenshot({ path, fullPage: true }).catch(() => { /* page closed */ });
      await test.info().attach(`step ${n} · [${panel.role}] ${title}`, { path, contentType: 'image/png' }).catch(() => { /* no file */ });
    }
    const seen = [...panel.errors];
    if (opts.expectError) {
      expect(seen.some((e) => opts.expectError!.test(e)), `[${panel.role}] ${title}: expected an API error matching ${opts.expectError}, saw: ${seen.join(' | ') || 'none'}`).toBe(true);
      const other = seen.filter((e) => !opts.expectError!.test(e));
      expect(other, `[${panel.role}] ${title}: unexpected API / page errors`).toEqual([]);
    } else {
      expect(seen, `[${panel.role}] ${title}: API error / page error (error toast) on this step`).toEqual([]);
    }
  });
}

/** An API-only step (setup the UI does not need to prove, or no UI exists): titled `[ROLE] (api) ...`. */
export async function apiStep<T>(user: User, title: string, fn: () => Promise<T>): Promise<T> {
  return test.step(`[${user.role}] (api) ${title}`, fn);
}

/** Go to a route in a panel and wait until the app shell has rendered (not the login page). */
export async function go(panel: Panel, path: string) {
  await panel.page.goto(path);
  await expect(panel.page, `${panel.role}: session rejected (redirected to /login)`).not.toHaveURL(/\/login(\?|$)/);
  await expect(panel.page.locator('h1').first()).toBeVisible();
}

/** A dialog/drawer by its title. */
export const drawer = (page: Page, title: string | RegExp) => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: title }) });

/** ₹ text as the UI formats it (formatPaise / formatINR): Indian grouping, 2 decimals. */
export function rupees(paise: number | bigint): string {
  const p = BigInt(paise);
  const a = p < 0n ? -p : p;
  const r = (a / 100n).toString();
  const g = r.length <= 3 ? r : `${r.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${r.slice(-3)}`;
  return `${p < 0n ? '-' : ''}₹${g}.${(a % 100n).toString().padStart(2, '0')}`;
}

export const idemKey = () => `flow-${RUN}-${randomUUID()}`;
export const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
