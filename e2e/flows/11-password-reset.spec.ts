// 11 · Password reset (admin-driven; brightech-jms migration 035). Email delivery is not configured, so:
//   - Login "Forgot password?" shows "Contact your System Admin…" and the answer is the same for a known and an unknown
//     login (no account enumeration);
//   - SYSTEM_ADMIN › Users › Reset password shows a temporary password ONCE; the user's open session ends at once;
//   - signing in with the temporary password lands on the forced "Set a new password" screen, every other route sends the
//     user back there, a weak password is refused, a strong one lets them in; the used temporary password is dead;
//   - the admin list shows who reset whom, the audit row names the admin and never the password; a non-admin is refused.
// Isolated data: this run's own users (fx.createUser); nothing shared with other flows.
import { expect, test, type Page } from '@playwright/test';
import { API, apiAs, apiStep, closeDb, closePanels, createUser, go, openPanel, RUN, sql, step, type Panel } from './fx';

test.afterAll(closeDb);

async function signIn(page: Page, loginId: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Login ID').fill(loginId);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('11 · Password reset: forgot link, admin reset, session ended, forced change',
  { annotation: { type: 'roles', description: 'SYSTEM_ADMIN,PURCHASE' } },
  async ({ browser }, info) => {
    const admin = await createUser('SYSTEM_ADMIN', 'PW-ADM');
    const target = await createUser('PURCHASE', 'PW-PUR');
    const other = await createUser('PURCHASE', 'PW-PUR2');
    const NEW_PASSWORD = `Pw-${RUN}-ok7!`;

    const adm = await openPanel(browser, info, admin);
    const old = await openPanel(browser, info, target); // an open session of the user who forgets their password
    // A signed-out browser (the login page) for the same person.
    const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const anon: Panel = { user: target, role: target.role, ctx: anonCtx, page: await anonCtx.newPage(), errors: [] };
    anon.page.on('response', (r) => { if (r.url().startsWith(`${API}/api/`) && r.status() >= 400) anon.errors.push(`${r.request().method()} ${r.url().slice(API.length)} -> ${r.status()}`); });
    anon.page.on('pageerror', (e) => anon.errors.push(`page error: ${e.message}`));

    try {
      await step(old, 'is signed in and working', async () => { await go(old, '/p'); });

      await step(anon, 'Forgot password? (known and unknown login get the same answer)', async () => {
        const p = anon.page;
        await p.goto('/login');
        const msgs: string[] = [];
        for (const id of [target.loginId, `NOPE-${RUN}`]) {
          await p.getByLabel('Login ID').fill(id);
          const res = p.waitForResponse((r) => r.url().endsWith('/api/auth/forgot-password'));
          await p.getByRole('button', { name: 'Forgot password?' }).click();
          const body = await (await res).json();
          msgs.push(JSON.stringify(body));
          await expect(p.getByText('Contact your System Admin to reset your password.')).toBeVisible();
        }
        expect(msgs[0]).toBe(msgs[1]);
        expect(anon.page.url()).toMatch(/\/login$/);
      });

      let temporary = '';
      await step(adm, 'Users › Reset password shows a one-time temporary password', async () => {
        const p = adm.page;
        await go(adm, '/a/users');
        await p.getByRole('searchbox').fill(target.loginId);
        const row = p.getByTestId('user-row').filter({ hasText: target.loginId }).first();
        await expect(row.getByText('Set by user')).toBeVisible();
        await row.getByRole('button', { name: 'Reset password' }).click();
        await row.getByRole('button', { name: 'Reset password' }).last().click(); // the confirm strip
        const dlg = p.getByRole('dialog');
        await expect(dlg.getByText('Shown only once')).toBeVisible();
        temporary = (await dlg.getByTestId('temporary-password').innerText()).trim();
        expect(temporary).toMatch(/^\S{14}$/);
        await expect(dlg.getByText(/1 open session was signed out/)).toBeVisible();
        await dlg.getByRole('button', { name: 'Done' }).click();
        await expect(row.getByText('Must change at sign-in')).toBeVisible();
        await expect(row.getByText(new RegExp(`by ${admin.name}`))).toBeVisible();
      });

      await step(old, "the user's existing session has ended", async () => {
        await old.page.goto('/p');
        await expect(old.page).toHaveURL(/\/login/);
        await expect(old.page.getByText('Your session ended')).toBeVisible();
      }, { expectError: /-> 401/ });

      await step(anon, 'signs in with the temporary password: forced to set a new one', async () => {
        const p = anon.page;
        await signIn(p, target.loginId, temporary);
        await expect(p).toHaveURL(/\/change-password$/);
        await expect(p.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
        await expect(p.getByText('Your password was reset')).toBeVisible();
        await p.goto('/p'); // any other screen sends the user back
        await expect(p).toHaveURL(/\/change-password$/);
      });

      await step(anon, 'a weak password is refused; a strong one is accepted', async () => {
        const p = anon.page;
        await p.getByLabel('Temporary password').fill(temporary);
        await p.getByLabel('New password', { exact: true }).fill('weakpass');
        await p.getByLabel('Confirm new password').fill('weakpass');
        await p.getByRole('button', { name: 'Change password' }).click();
        await expect(p.getByText('The new password does not meet the rules below.')).toBeVisible();
        await expect(p).toHaveURL(/\/change-password$/);
        await p.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
        await p.getByLabel('Confirm new password').fill(NEW_PASSWORD);
        await p.getByRole('button', { name: 'Change password' }).click();
        await expect(p).toHaveURL(/\/p(\/|$)/);
        await expect(p.locator('h1').first()).toBeVisible();
      });

      await apiStep(target, 'the used temporary password no longer signs in; the new one does', async () => {
        const tryLogin = (password: string) => fetch(`${API}/api/auth/login`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login_id: target.loginId, password }),
        });
        expect((await tryLogin(temporary)).status).toBe(401);
        const ok = await tryLogin(NEW_PASSWORD);
        expect(ok.status).toBe(200);
        expect((await ok.json()).user.must_change_password).toBe(false);
      });

      await step(adm, 'the list shows the user set their own password', async () => {
        await adm.page.reload();
        await adm.page.getByRole('searchbox').fill(target.loginId);
        const row = adm.page.getByTestId('user-row').filter({ hasText: target.loginId }).first();
        await expect(row.getByText('Set by user')).toBeVisible();
      });

      await apiStep(admin, 'audit: who reset whom, never the password; a non-admin is refused', async () => {
        const rows = await sql<{ actor_id: string; action: string; s: string }>(
          `SELECT actor_id, action, before_state::text || after_state::text AS s FROM activity_audit_log
            WHERE entity_table='employee_credentials' AND entity_id=$1`, [target.id]);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ actor_id: admin.id, action: 'AUTH_PASSWORD_RESET_BY_ADMIN' });
        expect(rows[0].s).not.toContain(temporary);
        const ev = await sql<{ event_type: string }>(`SELECT event_type FROM auth_events WHERE employee_id=$1`, [target.id]);
        expect(ev.map((e) => e.event_type)).toEqual(expect.arrayContaining(['PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_BY_ADMIN', 'PASSWORD_CHANGED']));
        await apiAs(other, 'GET', '/admin/users', undefined, { expectStatus: 403 });
        await apiAs(other, 'POST', `/admin/users/${target.id}/reset-password`, undefined, { expectStatus: 403 });
      });
    } finally {
      await closePanels(adm, old);
      await anonCtx.close();
    }
  });
