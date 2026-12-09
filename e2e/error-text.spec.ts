// Plain error text + themed dropdowns (8 Dec 2026). A client must never read a URL, a request property name or
// server / stack text, and every dropdown is the kit's themed Select (no browser-native <select>, which can't follow
// the dark theme). The failures are simulated with page.route, in the exact shapes an out-of-date server returned:
//   - GET /api/customers on a server without the route: 404 { message: "Cannot GET /api/customers?page=1&…" };
//   - saving the customer approver on a server whose DTO lacks the field: 400 ["roles.property … should not exist"].
// Read-only: every other non-GET call is aborted. The crawler (crawl.spec.ts) applies the same RAW_ERROR / native-select
// checks to every screen and drawer it reaches.
import { expect, test, type Page } from '@playwright/test';
import { openAs } from './role-smoke';
import { RAW_ERROR } from './raw-text';

async function visibleText(page: Page) {
  return (await page.locator('body').innerText()).split('\n').filter((l) => RAW_ERROR.test(l));
}

test('failed customers load: plain message + Try again, never the URL', async ({ page }) => {
  await page.route('**/api/**', async (r) => {
    const url = new URL(r.request().url());
    if (r.request().method() === 'GET' && url.pathname === '/api/customers') {
      return r.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ message: `Cannot GET /api/customers${url.search}`, error: 'Not Found', statusCode: 404 }),
      });
    }
    return r.request().method() === 'GET' ? r.continue() : r.abort('blockedbyclient');
  });
  await openAs(page, 'SALES', '/s/customers');
  const alert = page.getByRole('alert').filter({ hasText: "Couldn't load customers" });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(alert).toContainText(/try again/i);
  expect(await visibleText(page)).toEqual([]);
});

test('Authorisers: themed role dropdowns (light + dark); a refused save reads as a plain sentence', async ({ page }) => {
  let saved = 0;
  await page.route('**/api/**', async (r) => {
    const req = r.request();
    if (req.method() === 'PUT' && /\/api\/admin\/settings\/companies\/[^/]+\/authorisers$/.test(new URL(req.url()).pathname)) {
      saved++;
      return r.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ message: ['roles.property customer_approval_authority_role should not exist'], error: 'Bad Request', statusCode: 400 }),
      });
    }
    return req.method() === 'GET' ? r.continue() : r.abort('blockedbyclient');
  });
  await openAs(page, 'SYSTEM_ADMIN', '/a/settings/authorisers');
  const box = page.getByRole('combobox', { name: 'New customer approval approver' });
  await expect(box).toBeVisible();
  expect(await page.locator('select').count(), 'no browser-native <select> on the page').toBe(0);

  const colours: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await box.click();
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    // the option list is drawn by the app (themed surface), so its colours follow the theme
    const bg = await list.evaluate((el) => getComputedStyle(el).backgroundColor);
    const fg = await list.getByRole('option').first().evaluate((el) => getComputedStyle(el).color);
    expect(bg, `${theme}: list background`).not.toBe('');
    expect(fg, `${theme}: option text`).not.toBe('');
    colours.push(`${bg} / ${fg}`);
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
  }
  expect(colours[0], 'the open list changes with the theme (a native list would not)').not.toBe(colours[1]);
  // Escape closed only the list, the page is still there; now pick a role with the mouse
  const current = await box.getAttribute('data-value');
  await box.click();
  const target = current === 'MANAGEMENT' ? 'Finance' : 'Management';
  await page.getByRole('option', { name: new RegExp(target, 'i') }).first().click();
  await expect(box).not.toHaveAttribute('data-value', current ?? '');

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => saved).toBe(1);
  await expect(page.getByText(/server didn't recognise part of this form/i)).toBeVisible();
  expect(await visibleText(page)).toEqual([]);
});
