// Header / nav check (header pass, 29 Dec 2026), every desktop role panel, laptop sizes AND a phone:
// - the top nav is ONE row (bar 72 tall, every pill on the same line, fully inside the bar: never wrapped, never clipped);
// - every section is reachable: the pills on the row + the ones in "More" = the role's whole nav, no duplicates;
// - logo only (no "Brightech Group" wordmark / "JMS" text), the user is a 2-letter initials avatar (no full name / role in the bar);
//   the full name + role are in the account menu;
// - no button on the role's main list pages is cut off (label wider than the button, or clipped by a parent).
import { expect, test, type Page } from '@playwright/test';
import { API, DEMO_LOGINS, apiLogin, seedSession } from './support';
import { navFor } from '../src/auth/access';
import type { Role } from '../src/api/types';

const SIZES = [
  { width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 390, height: 844 },
];
const SHOTS = process.env.NAVFIT_SHOTS ?? 'test-results/navfit';
/** List pages with toolbar / header actions to check for clipped buttons (plus the role's home). */
const PAGES: Partial<Record<Role, string[]>> = {
  PURCHASE: ['/p/supply/quotes', '/p/inward', '/p/stock/items'],
  SALES: ['/s/enquiries', '/s/customers'],
  FINANCE: ['/f/repair-invoices', '/f/receipts'],
  STORES_QUALITY: ['/st/grns'],
  MANAGEMENT: ['/mg/jobs'],
  SYSTEM_ADMIN: ['/a/users'],
};

/** Buttons whose label is wider than the button, or that a clipping ancestor cuts off (outside the nav). */
async function clippedButtons(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const els = Array.from(document.querySelectorAll<HTMLElement>('button, a[role="button"], a.inline-flex'));
    for (const el of els) {
      if (el.closest('[data-shell-nav]') || el.closest('[aria-hidden="true"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      const name = (el.textContent ?? '').trim().replace(/\s+/g, ' ') || el.getAttribute('aria-label') || '?';
      if (el.scrollWidth > el.clientWidth + 1) { out.push(`${name}: label wider than the button`); continue; }
      // nearest ancestor that clips horizontally (a scroll region shows the button on scroll, so it doesn't count)
      const ancestors: HTMLElement[] = [];
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) ancestors.push(p);
      const clipper = ancestors.find((p) => /(hidden|clip|auto|scroll)/.test(getComputedStyle(p).overflowX));
      if (clipper && !/(auto|scroll)/.test(getComputedStyle(clipper).overflowX)) {
        const pr = clipper.getBoundingClientRect();
        if (r.left < pr.left - 1 || r.right > pr.right + 1) out.push(`${name}: cut off by its container`);
      }
    }
    return out;
  });
}

for (const role of Object.keys(DEMO_LOGINS) as (keyof typeof DEMO_LOGINS)[]) {
  if (role === 'ENGINEER') continue; // mobile shell, no desktop top nav
  test(`header: ${role} — one-row nav, logo only, initials avatar, nothing clipped`, async ({ page, request }) => {
    test.setTimeout(600_000);
    const session = await apiLogin(request, role);
    await seedSession(page, session);
    const me = await (await request.get(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${session.access_token}` } })).json() as { full_name: string };
    await page.goto('/');
    const bar = page.locator('[data-shell-nav]');
    const row = page.getByTestId('nav-row');
    await expect(row).toBeVisible();
    // the Approvals pill is gated (BR-10 authoriser): allowed either way
    const all = navFor(role as Role).map((i) => i.label);
    const required = navFor(role as Role).filter((i) => i.gate !== 'br10Authoriser').map((i) => i.label);

    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForLoadState('networkidle').catch(() => undefined); // badge counts can move a pill into "More"
      await page.waitForTimeout(300);
      // one snapshot of the bar + every pill (pills can re-flow while counts load, so never hold a handle across awaits)
      const snap = await page.evaluate(() => {
        const r = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
        const bar = document.querySelector('[data-shell-nav]')!;
        const pills = Array.from(document.querySelectorAll('[data-testid="nav-row"] > a, [data-testid="nav-row"] > button'));
        return { bar: r(bar), pills: pills.map((p) => ({ ...r(p), text: (p.textContent ?? '').trim(), sw: p.scrollWidth, cw: p.clientWidth })) };
      });
      expect(snap.bar.h, `${role} ${size.width}: the bar is one row (72 tall)`).toBeLessThanOrEqual(73);
      for (const p of snap.pills) {
        expect(p.x, `${role} ${size.width}: "${p.text}" inside the bar (left)`).toBeGreaterThanOrEqual(snap.bar.x - 1);
        expect(p.x + p.w, `${role} ${size.width}: "${p.text}" inside the bar (right)`).toBeLessThanOrEqual(snap.bar.x + snap.bar.w + 1);
        expect(p.sw, `${role} ${size.width}: "${p.text}" label not cut`).toBeLessThanOrEqual(p.cw + 1);
      }
      expect(new Set(snap.pills.map((p) => Math.round(p.y))).size, `${role} ${size.width}: every pill on ONE line`).toBeLessThanOrEqual(1);
      const rightEdge = await page.getByTestId('user-avatar').boundingBox();
      expect(rightEdge!.x + rightEdge!.width, `${role} ${size.width}: the avatar is on screen`).toBeLessThanOrEqual(size.width);
      // every section reachable: row labels + "More" menu labels
      const clean = (t: string) => t.replace(/\s*\d+\+?$/, '').trim();
      const onRow = (await row.locator(':scope > a').allInnerTexts()).map(clean);
      let inMore: string[] = [];
      const more = page.getByTestId('nav-more');
      if (await more.count()) {
        await more.click();
        const menu = page.getByTestId('nav-more-menu');
        await expect(menu).toBeVisible();
        inMore = (await menu.getByRole('link').allInnerTexts()).map(clean);
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
      const reachable = [...onRow, ...inMore];
      expect(new Set(reachable).size, `${role} ${size.width}: no section listed twice`).toBe(reachable.length);
      for (const l of required) expect(reachable, `${role} ${size.width}: "${l}" reachable`).toContain(l);
      for (const l of reachable) expect(all, `${role} ${size.width}: "${l}" is a nav section`).toContain(l);
      console.log(`${role} ${size.width}: ${onRow.length} on the row, ${inMore.length} in More`);
      await page.screenshot({ path: `${SHOTS}/${role}-${size.width}.png`, clip: { x: 0, y: 0, width: size.width, height: 120 } });
    }

    // logo only + initials only
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(bar.getByAltText('Brightech Group')).toHaveCount(0);
    await expect(bar.getByText('JMS', { exact: true })).toHaveCount(0);
    const avatar = page.getByTestId('user-avatar');
    await expect(avatar).toHaveText(/^[A-Z]{2}$/);
    await expect(bar.getByText(me.full_name, { exact: true })).toHaveCount(0);
    await avatar.click();
    await expect(page.getByText(me.full_name, { exact: true }).first()).toBeVisible();
    await page.keyboard.press('Escape');

    // no cut-off buttons on the role's main pages
    for (const width of [1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ['/', ...(PAGES[role as Role] ?? [])]) {
        await page.goto(path);
        await expect(row).toBeVisible();
        await page.waitForTimeout(1000);
        expect(await clippedButtons(page), `${role} ${width} ${path}: buttons shown in full`).toEqual([]);
      }
    }
  });
}
