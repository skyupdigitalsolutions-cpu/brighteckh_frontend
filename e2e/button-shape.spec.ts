// Live bug 2 Jan 2027: every kit Button rendered as a tab (rounded top, square bottom). The radius token `t-full` produced the class
// rounded-t-full, which Tailwind ALSO reads as "top corners full"; the top-only rule won. Tokens were renamed (t-button / t-badge /
// t-alert / t-dropzone). This guards the shape: all four corners equal (Figma Button 4:392 = full pill, radius 999), the whole pill
// visible under the sticky nav, on desktop and phone widths.
import { expect, test, type Locator } from '@playwright/test';
import { openAs } from './role-smoke';
import { expectHealthy } from './support';

async function corners(l: Locator) {
  return l.evaluate((el) => {
    const s = getComputedStyle(el);
    return [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
  });
}
async function expectEvenCorners(l: Locator) {
  const c = await corners(l);
  expect(new Set(c).size, `corners ${c.join(' / ')}`).toBe(1);
  expect(parseFloat(c[0])).toBeGreaterThan(0);
}

for (const [w, h] of [[1440, 900], [1280, 720], [390, 844]] as const) {
  test(`Purchase dashboard at ${w}px: "New JIN" is a full pill, fully visible below the nav`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const errors = await openAs(page, 'PURCHASE', '/p');
    await expectHealthy(page, errors);
    const btn = page.getByRole('button', { name: 'New JIN' });
    await expect(btn).toBeVisible();
    await expectEvenCorners(btn);
    const box = (await btn.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(36);
    expect(parseFloat((await corners(btn))[0])).toBeGreaterThanOrEqual(box.height / 2);
    // nothing (sticky nav included) covers the top or bottom edge of the pill
    const hit = await btn.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.top + 2, r.bottom - 2].map((y) => { const t = document.elementFromPoint(r.left + r.width / 2, y); return !!t && (t === el || el.contains(t)); });
    });
    expect(hit).toEqual([true, true]);
  });
}

test('secondary + ghost buttons and status badges keep even corners too', async ({ page }) => {
  const errors = await openAs(page, 'PURCHASE', '/p/jobs');
  await expectHealthy(page, errors);
  const secondary = page.locator('button.border-line-strong').first();
  if (await secondary.count()) await expectEvenCorners(secondary);
  const badge = page.locator('.rounded-t-badge').first();
  if (await badge.count()) await expectEvenCorners(badge);
  const anyButton = page.locator('.rounded-t-button').first();
  await expect(anyButton).toBeAttached();
  await expectEvenCorners(anyButton);
});
