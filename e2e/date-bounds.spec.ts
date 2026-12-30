// Date bounds (30 Dec 2026): a plan date picker can't go before today, a record date picker can't go after today
// (kit DateField `bound`, src/ui/dateBounds.ts; the API refuses the same with a plain sentence). Nothing is saved here.
import { expect, test, type Page } from '@playwright/test';
import { apiLogin, seedSession } from './support';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const shift = (days: number) => {
  const d = new Date(`${today()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

async function openDrawer(page: Page, role: 'SYSTEM_ADMIN' | 'FINANCE', path: string, button: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedSession(page, await apiLogin(page.request, role));
  await page.goto(path);
  await page.getByRole('button', { name: button }).first().click();
  return page.getByRole('dialog');
}

test('plan: the holiday date picker starts at today and a typed past date says so', async ({ page }) => {
  const dialog = await openDrawer(page, 'SYSTEM_ADMIN', '/a/settings/calendar', 'Add holiday');
  const date = dialog.getByLabel('Date', { exact: false }).first();
  await expect(date).toHaveAttribute('min', today());
  await date.fill(shift(-1));
  await expect(dialog.getByText("Can't be in the past.")).toBeVisible();
  await date.fill(shift(1));
  await expect(dialog.getByText("Can't be in the past.")).toHaveCount(0);
});

test('record: the payment received date picker stops at today and a typed future date says so', async ({ page }) => {
  const dialog = await openDrawer(page, 'FINANCE', '/f/receipts', 'Record receipt');
  const date = dialog.getByLabel('Received on', { exact: false });
  await expect(date).toHaveAttribute('max', today());
  await date.fill(shift(1));
  await expect(dialog.getByText("Can't be in the future.")).toBeVisible();
  await date.fill(shift(-3));
  await expect(dialog.getByText("Can't be in the future.")).toHaveCount(0);
});
