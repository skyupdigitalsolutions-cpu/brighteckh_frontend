// Drawer layout regression: the drawers whose field rows only appear after picking an order / PO / GRN (the crawler opens
// them but stops at the first step). Each one is driven to its line inputs and checked with the crawler's layout check
// (e2e/layout-check.ts: no horizontal overflow, no overlapping text) at a laptop width and at a narrow 480px window, where
// the drawer shrinks to the viewport and the Qty / Reason / Serial rows must wrap.
// Read-only: rows are only clicked to reveal the inputs; nothing is submitted, and every API write is aborted anyway.
import { expect, test, type Page } from '@playwright/test';
import { openAs } from './role-smoke';
import { layoutIssues } from './layout-check';

const DIALOG = '[role="dialog"]';

type Case = { role: 'SALES' | 'PURCHASE'; path: string; button: string; ready: RegExp; back: string; next?: RegExp };
const CASES: Case[] = [
  // Try orders until one has delivered quantity (otherwise the drawer says "Nothing delivered on this order").
  { role: 'SALES', path: '/s/returns', button: 'Register return', ready: /Lines to return/, back: 'Change order' },
  // PO row, then its original GRN (a chip), then the GRN lines with their Qty / Narrative fields.
  { role: 'PURCHASE', path: '/p/returns/supplier', button: 'Register supplier return', ready: /Narrative/, back: 'Change PO', next: /^GRN-/ },
];

/** Pick rows (and the follow-up chip) until the drawer shows its line inputs; up to 12 candidates. */
async function drill(page: Page, c: Case): Promise<boolean> {
  const d = page.locator(DIALOG).first();
  const ready = () => d.getByText(c.ready).first().isVisible().catch(() => false);
  for (let i = 0; i < 12; i++) {
    const rows = d.locator('button[role="row"]');
    if (!(await rows.first().waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false))) return false;
    if (i >= (await rows.count())) return false;
    await rows.nth(i).click();
    await page.waitForTimeout(1_000);
    if (c.next) {
      const chip = d.getByRole('radio', { name: c.next }).first();
      if (await chip.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true).catch(() => false)) await chip.click();
      await page.waitForTimeout(1_500);
    }
    if (await d.getByText(c.ready).first().waitFor({ state: 'visible', timeout: 4_000 }).then(() => true).catch(() => false)) return true;
    if (await ready()) return true;
    await d.getByRole('button', { name: c.back }).click(); // back to the list, try the next one
  }
  return false;
}

for (const c of CASES) {
  for (const width of [1280, 480]) {
    test(`${c.button} drawer fits at ${width}px (${c.role})`, async ({ page }) => {
      await page.route('**/api/**', (route) => (route.request().method() === 'GET' ? route.continue() : route.abort('blockedbyclient')));
      await page.setViewportSize({ width, height: 900 });
      await openAs(page, c.role, c.path);
      await page.getByRole('button', { name: c.button }).first().click();
      await expect(page.locator(DIALOG).first()).toBeVisible();
      const reached = await drill(page, c);
      if (!reached) {
        await page.screenshot({ path: `test-results-drawer/${c.role}-${width}.png` });
        console.log(`[drawer] ${c.button} @${width}: ${(await page.locator(DIALOG).first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600)}`);
      }
      test.skip(!reached, `no eligible order / PO on this database to reach the ${c.button} lines`);
      const issues = await layoutIssues(page, DIALOG);
      expect(issues, issues.map((i) => `${i.kind}: ${i.detail}`).join('\n')).toEqual([]);
      // the drawer itself stays inside the window
      const box = await page.locator(DIALOG).first().boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= width + 1).toBe(true);
    });
  }
}
