// Glitch crawler: for every role, start at its nav pills and follow every in-app link (list rows, tabs, detail links) up to
// a budget, clicking every tab button on the way. On EVERY page it records the glitches a client would notice:
//   - uncaught page errors, console errors, the error-boundary card, a blank #root, a redirect to /login;
//   - an API call that failed (>= 400) — the screen asked for something the server refused or could not serve;
//   - garbage in the visible text: "undefined", "NaN", "[object Object]", "Invalid Date", "null".
// Read-only: it only navigates and clicks role="tab" buttons (never forms, drawers' submit or action buttons).
// One test per role; the issue list is attached as JSON (crawl-<role>.json) and the test fails if it is not empty.
import { expect, test, type Page } from '@playwright/test';
import type { Role } from '../src/api/types';
import { apiLogin, DEMO_LOGINS, pillsFor, seedSession } from './support';

type Issue = { page: string; kind: string; detail: string };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const GARBAGE = /\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|(?:^|[\s:(])null(?:$|[\s)])/m;
const PAGE_BUDGET = Number(process.env.CRAWL_BUDGET ?? 70);
const PER_PATTERN = 2; // detail pages of the same shape (/p/jobs/:id) visited at most this often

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
    test.setTimeout(20 * 60_000);
    const mobile = role === 'ENGINEER';
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    const pills = pillsFor(role as Role).map((p) => p.to);
    const prefixes = [...new Set(pills.map((p) => '/' + p.split('/')[1]))];
    const issues: Issue[] = [];
    let current = '';
    page.on('pageerror', (e) => issues.push({ page: current, kind: 'pageerror', detail: e.message }));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/Failed to load resource/.test(t)) return; // the response listener reports (or allow-lists) it with its URL // reported with its URL by the response listener
      issues.push({ page: current, kind: 'console.error', detail: t.slice(0, 300) });
    });
    page.on('response', (r) => {
      const u = r.url();
      if (!u.includes('/api/') || r.status() < 400) return;
      const detail = `${r.request().method()} ${u.replace(/^https?:\/\/[^/]+/, '')}`;
      if (r.status() === 404 && EXPECTED_404.test(detail)) return;
      if (r.status() === 400 && EXPECTED_400.test(detail)) return;
      issues.push({ page: current, kind: `api ${r.status()}`, detail });
    });

    await seedSession(page, await apiLogin(page.request, role));
    const queue = [...pills];
    const seen = new Set<string>();
    const perPattern = new Map<string, number>();
    let visited = 0;
    const pages: string[] = [];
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
      if (process.env.CRAWL_DEBUG) console.log(`[crawl] ${role} visit ${path}`);
      current = path;
      await page.goto(path, { waitUntil: 'domcontentloaded' });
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

    }

    const report = { role, visited, pages, issues };
    await info.attach(`crawl-${role}.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    console.log(`[crawl] ${role}: ${visited} pages, ${issues.length} issues`);
    for (const i of issues) console.log(`[crawl] ${role} | ${i.kind} | ${i.page} | ${i.detail}`);
    expect(issues, `${issues.length} glitches on ${role}'s screens (see crawl-${role}.json)`).toEqual([]);
  });
}

async function inspect(page: Page, path: string, issues: Issue[], mobile: boolean) {
  if (/\/login(\?|$)/.test(new URL(page.url()).pathname)) { issues.push({ page: path, kind: 'redirect', detail: 'sent to /login' }); return; }
  const root = (await page.locator('#root').innerText().catch(() => '')).trim();
  if (root.length < 20) issues.push({ page: path, kind: 'blank', detail: 'blank #root' });
  if (await page.getByTestId('error-boundary').count()) {
    issues.push({ page: path, kind: 'error-boundary', detail: (await page.getByTestId('error-boundary').innerText()).slice(0, 300) });
  }
  const main = mobile ? root : (await page.locator('body').innerText().catch(() => ''));
  for (const line of main.split('\n')) {
    if (GARBAGE.test(line)) { issues.push({ page: path, kind: 'garbage text', detail: line.trim().slice(0, 200) }); }
  }
}
