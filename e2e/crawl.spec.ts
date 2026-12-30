// Glitch crawler: for every role, start at its nav pills and follow every in-app link (list rows, tabs, detail links) up to
// a budget, clicking every tab button on the way. On EVERY page it records the glitches a client would notice:
//   - uncaught page errors, console errors, the error-boundary card, a blank #root, a redirect to /login;
//   - an API call that failed (>= 400) — the screen asked for something the server refused or could not serve;
//   - garbage in the visible text: "undefined", "NaN", "[object Object]", "Invalid Date", "null";
//   - raw server / technical text a client must never read (RAW_ERROR): framework routing errors ("Cannot GET /api/…"),
//     API paths and localhost URLs, validation text naming a request property ("… should not exist"), stack frames,
//     database errors, "Internal server error", axios's "Request failed with status code …";
//   - a browser-native <select> (its option list is drawn by the OS and ignores the dark theme: use the kit's Select);
//   - layout (e2e/layout-check.ts): the page scrolling sideways, any element whose content overflows its box (outside a
//     contained scroll region), and text drawn over other text.
// Drawers: on each page it clicks the page's buttons (not the top nav, tabs, pagination or sign-out); every drawer that opens
// gets the same layout + garbage checks, once with its first picker / select filled in (rows that only appear after a pick,
// e.g. the return lines), then it is closed with Escape.
// Read-only: every API write is ABORTED in the browser (page.route) except token refresh and invoice previews, so a button
// that would save something does nothing server-side. Forms are never submitted.
// One test per role; the issue list is attached as JSON (crawl-<role>.json) and the test fails if it is not empty.
import { expect, test, type Page } from '@playwright/test';
import type { Role } from '../src/api/types';
import { apiLogin, DEMO_LOGINS, pillsFor, seedSession } from './support';
import { layoutIssues } from './layout-check';
import { RAW_ERROR } from './raw-text';

type Issue = { page: string; kind: string; detail: string };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const GARBAGE = /\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|(?:^|[\s:(])null(?:$|[\s)])/m;
const PAGE_BUDGET = Number(process.env.CRAWL_BUDGET ?? 70);
const PER_PATTERN = 2; // detail pages of the same shape (/p/jobs/:id) visited at most this often
const BUTTONS_PER_PAGE = Number(process.env.CRAWL_BUTTONS ?? 12); // buttons probed for drawers on each page
// Buttons never clicked: they leave the app, print / download, or only re-run a fetch.
const SKIP_BUTTON = /sign out|log out|print|download|export|refresh|retry|reload|copy/i;
// API calls let through while probing (reads, token refresh, invoice previews); every other write is aborted.
const ALLOW_WRITE = /\/api\/(auth\/refresh|sales-invoices\/preview|invoices\/preview)$/;

// 404s the app asks for on purpose and renders as "not created yet" (getOrNull / orNull in the page data hooks).
const EXPECTED_404 = /^GET \/api\/jobs\/[0-9a-f-]{36}\/(inspection-report|repair-report)$/;
// 400s that ARE the screen: an invoice preview the server refuses renders the designed "won't build this invoice" card
// with the server's reason (InvoicePreviewPage `Blocked`), e.g. an item with no HSN code.
const EXPECTED_400 = /^POST \/api\/(sales-invoices|invoices)\/preview$/;

const ROLES = Object.keys(DEMO_LOGINS) as (keyof typeof DEMO_LOGINS)[];

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  // wait until the app stops fetching (polling screens never go idle, so cap it)
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => undefined);
  await page.waitForTimeout(300);
}

for (const role of ROLES) {
  test(`crawl ${role} (${DEMO_LOGINS[role]})`, async ({ page }, info) => {
    test.setTimeout(60 * 60_000);
    // Every locator read / action gives up after 5 s (the default is no limit: a dialog with no <h2> hung the run).
    page.setDefaultTimeout(5_000);
    // Page loads (dev server compiling on demand + a remote staging DB) get longer than other actions.
    page.setDefaultNavigationTimeout(30_000);
    const mobile = role === 'ENGINEER';
    // A laptop-width window by default (the suite's 1440 hides overflow a 1280-1366 screen shows); CRAWL_WIDTH to change it.
    await page.setViewportSize(mobile ? { width: Number(process.env.CRAWL_MOBILE_WIDTH ?? 375), height: 812 } : { width: Number(process.env.CRAWL_WIDTH ?? 1280), height: 800 });
    const pills = pillsFor(role as Role).map((p) => p.to);
    const prefixes = [...new Set(pills.map((p) => '/' + p.split('/')[1]))];
    const issues: Issue[] = [];
    // print each issue as it is found, so a long or interrupted crawl still reports what it saw
    const rawPush = issues.push.bind(issues);
    issues.push = (...xs: Issue[]) => { for (const i of xs) console.log(`[crawl] ${role} | ${i.kind} | ${i.page} | ${i.detail}`); return rawPush(...xs); };
    let current = '';
    page.on('pageerror', (e) => issues.push({ page: current, kind: 'pageerror', detail: e.message }));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/Failed to load resource/.test(t)) return; // the response listener reports (or allow-lists) it with its URL
      issues.push({ page: current, kind: 'console.error', detail: t.slice(0, 300) });
    });
    // A POST /auth/refresh rotates the refresh token. Navigating while it is in flight drops the new token, and the next page
    // replays the old one, which revokes the login (by design). So every navigation first waits for a pending refresh.
    let refreshPending = 0;
    page.on('request', (q) => { if (q.url().endsWith('/api/auth/refresh')) refreshPending++; });
    const doneRefresh = (q: { url(): string }) => { if (q.url().endsWith('/api/auth/refresh')) refreshPending = Math.max(0, refreshPending - 1); };
    page.on('requestfinished', doneRefresh);
    page.on('requestfailed', doneRefresh);
    const goto = async (to: string) => {
      await expect.poll(() => refreshPending, { timeout: 15_000 }).toBe(0).catch(() => undefined);
      await page.waitForTimeout(refreshPending ? 0 : 50); // let the app store the rotated token
      await page.goto(to, { waitUntil: 'domcontentloaded' });
    };
    page.on('response', (r) => {
      const u = r.url();
      if (!u.includes('/api/') || r.status() < 400) return;
      const detail = `${r.request().method()} ${u.replace(/^https?:\/\/[^/]+/, '')}`;
      if (r.status() === 404 && EXPECTED_404.test(detail)) return;
      if (r.status() === 400 && EXPECTED_400.test(detail)) return;
      // The access token lasts 15 min and a crawl runs longer: the first GET after expiry is a 401, the app refreshes and retries
      // (single-flight POST /auth/refresh). Not a glitch; a session that can't be refreshed shows as the /login redirect check.
      if (r.status() === 401 && r.request().method() === 'GET') return;
      issues.push({ page: current, kind: `api ${r.status()}`, detail });
    });

    // Read-only crawl: abort every API write (a probed button that saves would otherwise change Neon staging data).
    await page.route('**/api/**', (route) => {
      const req = route.request();
      if (req.method() === 'GET' || req.method() === 'OPTIONS' || ALLOW_WRITE.test(new URL(req.url()).pathname)) return route.continue();
      return route.abort('blockedbyclient');
    });
    await page.addInitScript(() => { window.print = () => undefined; window.open = () => null; });
    await seedSession(page, await apiLogin(page.request, role));
    // CRAWL_EXTRA = comma-separated paths queued after the pills (detail screens a slow list may not show in time).
    const queue = [...pills, ...(process.env.CRAWL_EXTRA ?? '').split(',').map((x) => x.trim()).filter(Boolean)];
    const seen = new Set<string>();
    const perPattern = new Map<string, number>();
    let visited = 0;
    const pages: string[] = [];
    const probed = new Set<string>();
    const drawersChecked = new Set<string>();
    /** Queue this role's in-app links visible right now (called on load and after every tab click: a filter tab can hide rows). */
    const collect = async () => {
      const hrefs = await page.$$eval('a[href^="/"]', (as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href')!));
      for (const h of hrefs) {
        const clean = h.split('#')[0];
        if (!clean || seen.has(clean) || /\/login|\/api\//.test(clean)) continue;
        if (!prefixes.some((p) => clean === p || clean.startsWith(p + '/') || clean.startsWith(p + '?'))) continue;
        queue.push(clean);
      }
    };
    while (queue.length && visited < PAGE_BUDGET) {
      const path = queue.shift()!;
      if (seen.has(path)) continue;
      seen.add(path);
      const pattern = path.replace(UUID, ':id');
      const n = perPattern.get(pattern) ?? 0;
      if (n >= PER_PATTERN) continue;
      perPattern.set(pattern, n + 1);
      visited++;
      pages.push(path);
      console.log(`[crawl] ${role} visit ${visited} ${path}`);
      current = path;
      await goto(path);
      await settle(page);
      await inspect(page, path, issues, mobile);
      await collect();

      // tab buttons (role=tab without href): click each, re-inspect
      const tabs = page.locator('[role="tab"]:not([href])');
      const tabCount = Math.min(await tabs.count(), 12);
      for (let i = 0; i < tabCount; i++) {
        const tab = tabs.nth(i);
        if (!(await tab.isVisible().catch(() => false)) || (await tab.isDisabled().catch(() => true))) continue;
        const label = ((await tab.innerText().catch(() => '')) || `tab ${i}`).trim().split('\n')[0];
        current = `${path} [tab ${label}]`;
        await tab.click({ timeout: 5_000 }).catch(() => undefined);
        await settle(page);
        await inspect(page, current, issues, mobile);
        await collect();
      }

      // buttons that open drawers: open each once (per page shape), check it, close it
      await probeDrawers(page, path, issues, probed, drawersChecked, goto);
    }

    const report = { role, visited, pages, drawers: [...drawersChecked], issues };
    await info.attach(`crawl-${role}.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    console.log(`[crawl] ${role}: ${visited} pages, ${drawersChecked.size} drawers, ${issues.length} issues`);
    expect([...issues], `${issues.length} glitches on ${role}'s screens (see crawl-${role}.json)`).toEqual([]);
  });
}

async function inspect(page: Page, path: string, issues: Issue[], mobile: boolean) {
  if (/\/login(\?|$)/.test(new URL(page.url()).pathname)) { issues.push({ page: path, kind: 'redirect', detail: 'sent to /login' }); return; }
  // give a slow first paint (e.g. a token refresh in flight) a few seconds before calling the page blank
  await expect.poll(async () => (await page.locator('#root').innerText().catch(() => '')).trim().length, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(20).catch(() => {});
  const root = (await page.locator('#root').innerText().catch(() => '')).trim();
  if (root.length < 20) issues.push({ page: path, kind: 'blank', detail: 'blank #root' });
  if (await page.getByTestId('error-boundary').count()) {
    issues.push({ page: path, kind: 'error-boundary', detail: (await page.getByTestId('error-boundary').innerText()).slice(0, 300) });
  }
  const main = mobile ? root : (await page.locator('body').innerText().catch(() => ''));
  for (const line of main.split('\n')) {
    if (GARBAGE.test(line)) { issues.push({ page: path, kind: 'garbage text', detail: line.trim().slice(0, 200) }); }
    if (RAW_ERROR.test(line)) { issues.push({ page: path, kind: 'raw error text', detail: line.trim().slice(0, 200) }); }
  }
  for (const d of await nativeSelects(page, 'body')) issues.push({ page: path, kind: 'native select', detail: d });
  for (const l of await layoutIssues(page, null).catch(() => [])) issues.push({ page: path, kind: l.kind, detail: l.detail });
}

const DIALOG = '[role="dialog"]';

/** Click the page's candidate buttons; check every drawer that opens (as is, then with its first picker filled), close it. */
async function probeDrawers(page: Page, path: string, issues: Issue[], probed: Set<string>, checked: Set<string>, goto: (to: string) => Promise<void>) {
  const labels: string[] = await page.$$eval('button', (bs, skip) => {
    const re = new RegExp(skip, 'i');
    const out: string[] = [];
    bs.forEach((b, i) => {
      const el = b as HTMLButtonElement;
      const r = el.getBoundingClientRect();
      if (el.disabled || r.width === 0 || r.height === 0) return;
      if (el.closest('[data-shell-nav], [role="dialog"], nav[aria-label="Pagination"], [role="tablist"], [role="menu"], [role="listbox"]')) return;
      if (el.getAttribute('role') === 'tab' || el.getAttribute('aria-label') === 'Close' || el.getAttribute('aria-label') === 'Clear') return;
      const label = (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim();
      if (!label || re.test(label)) return;
      el.setAttribute('data-crawl-btn', String(i));
      out.push(`${i}\u0000${label}`);
    });
    return out;
  }, SKIP_BUTTON.source).catch(() => []);
  let clicked = 0;
  for (const entry of labels) {
    if (clicked >= BUTTONS_PER_PAGE) break;
    const [idx, label] = entry.split('\u0000');
    const key = label; // a button label is probed once per role: the same action on another page opens the same drawer
    if (probed.has(key)) continue;
    probed.add(key);
    const btn = page.locator(`[data-crawl-btn="${idx}"]`);
    if (!(await btn.count()) || !(await btn.isVisible().catch(() => false))) continue;
    clicked++;
    if (process.env.CRAWL_DEBUG) console.log(`[crawl]   click "${label}"`);
    await btn.click({ timeout: 3_000 }).catch(() => undefined);
    const opened = await page.locator(DIALOG).first().waitFor({ state: 'visible', timeout: 900 }).then(() => true).catch(() => false);
    if (opened) {
      await page.waitForTimeout(500);
      const dlg = page.locator(DIALOG).first();
      const heading = (await dlg.locator('h2').count()) ? await dlg.locator('h2').first().innerText().catch(() => '') : '';
      const title = (heading || (await dlg.getAttribute('aria-label').catch(() => null)) || label).trim();
      const where = `${path} [drawer ${title}]`;
      if (!checked.has(title)) {
        checked.add(title);
        await inspectDrawer(page, where, issues);
        if (await fillFirstPick(page)) await inspectDrawer(page, `${where} (picked)`, issues);
      }
      await closeDrawer(page);
    }
    // a button that navigated or left a menu open: get back to a clean copy of the page
    if (new URL(page.url()).pathname + new URL(page.url()).search !== path || (await page.locator('[role="menu"], [role="listbox"]').count())) {
      await page.keyboard.press('Escape').catch(() => undefined);
      await goto(path);
      await settle(page);
      await page.$$eval('button', (bs) => bs.forEach((b, i) => b.setAttribute('data-crawl-btn', String(i)))).catch(() => undefined);
    }
  }
}

async function inspectDrawer(page: Page, where: string, issues: Issue[]) {
  const text = await page.locator(DIALOG).first().innerText().catch(() => '');
  for (const line of text.split('\n')) {
    if (GARBAGE.test(line)) issues.push({ page: where, kind: 'garbage text', detail: line.trim().slice(0, 200) });
    if (RAW_ERROR.test(line)) issues.push({ page: where, kind: 'raw error text', detail: line.trim().slice(0, 200) });
  }
  for (const d of await nativeSelects(page, DIALOG)) issues.push({ page: where, kind: 'native select', detail: d });
  for (const l of await layoutIssues(page, DIALOG).catch(() => [])) issues.push({ page: where, kind: l.kind, detail: l.detail });
}

/** Every native <select> inside the scope, described by its accessible name (none should exist: the kit's Select is themed). */
async function nativeSelects(page: Page, scope: string): Promise<string[]> {
  return page.locator(`${scope} select`).evaluateAll((els) => els.map((el) => {
    const s = el as HTMLSelectElement;
    const name = s.getAttribute('aria-label') || (s.id && document.querySelector(`label[for="${s.id}"]`)?.textContent) || s.name || '(unnamed)';
    return `<select> "${name.trim()}"`;
  })).catch(() => []);
}

/** Pick the first option of the drawer's first picker / select (both are role=combobox) — local state only, nothing is saved. */
async function fillFirstPick(page: Page): Promise<boolean> {
  const d = page.locator(DIALOG).first();
  const combo = d.locator('[role="combobox"]').first();
  if (await combo.count()) {
    await combo.click({ timeout: 2_000 }).catch(() => undefined);
    const opt = page.locator('[role="option"]').first();
    if (await opt.waitFor({ state: 'visible', timeout: 4_000 }).then(() => true).catch(() => false)) {
      await opt.click({ timeout: 2_000 }).catch(() => undefined);
      await settle(page);
      return true;
    }
    await page.keyboard.press('Escape').catch(() => undefined); // closes the list; the drawer stays (the picker eats it)
  }
  // a pick list drawn as rows (Register return: choose the order; Register supplier return: the PO, then the GRN)
  let picked = false;
  for (let i = 0; i < 2; i++) {
    const row = d.locator('button[role="row"]').first();
    if (!(await row.count()) || !(await row.isVisible().catch(() => false))) break;
    await row.click({ timeout: 2_000 }).catch(() => undefined);
    await settle(page);
    picked = true;
  }
  return picked;
}

async function closeDrawer(page: Page) {
  for (let i = 0; i < 3 && (await page.locator(DIALOG).count()); i++) {
    if (i === 0) await page.keyboard.press('Escape').catch(() => undefined);
    else await page.locator(`${DIALOG} [aria-label="Close"]`).first().click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(300);
  }
}
