// Nav fit check: on common laptop sizes every role's top-nav pill is fully on screen (no hidden sideways scroll).
import { expect, test } from '@playwright/test';
import { DEMO_LOGINS, apiLogin, seedSession } from './support';

const SIZES = [
  { width: 1024, height: 768 }, { width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1600, height: 900 },
];
const SHOTS = process.env.NAVFIT_SHOTS ?? 'test-results/navfit';

for (const role of Object.keys(DEMO_LOGINS) as (keyof typeof DEMO_LOGINS)[]) {
  if (role === 'ENGINEER') continue; // mobile shell, no desktop top nav
  test(`nav fits: ${role}`, async ({ page, request }) => {
    await seedSession(page, await apiLogin(request, role));
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav).toBeVisible();
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(150);
      const links = nav.getByRole('link');
      const n = await links.count();
      expect(n).toBeGreaterThan(0);
      const scroll = await nav.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
      expect(scroll.sw, `${role} ${size.width}: nav must not overflow sideways`).toBeLessThanOrEqual(scroll.cw + 1);
      const rows = new Set<number>();
      for (let i = 0; i < n; i++) {
        const b = await links.nth(i).boundingBox();
        expect(b, `${role} ${size.width}: pill ${i} rendered`).not.toBeNull();
        expect(b!.x, `${role} ${size.width}: pill ${i} left edge on screen`).toBeGreaterThanOrEqual(0);
        expect(b!.x + b!.width, `${role} ${size.width}: pill ${i} right edge on screen`).toBeLessThanOrEqual(size.width);
        expect(b!.y + b!.height, `${role} ${size.width}: pill ${i} above the fold`).toBeLessThanOrEqual(size.height);
        rows.add(Math.round(b!.y));
      }
      console.log(`${role} ${size.width}x${size.height}: ${n} pills, ${rows.size} row(s)`);
      await page.screenshot({ path: `${SHOTS}/${role}-${size.width}.png`, clip: { x: 0, y: 0, width: size.width, height: 220 } });
    }
  });
}
