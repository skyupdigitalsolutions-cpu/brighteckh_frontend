// 0 · Infrastructure: every role's panel opens on the disposable stack with its own seeded login, in ONE test.
import { test } from '@playwright/test';
import { closeDb, closePanels, createTeam, go, openPanel, step, type Panel } from './fx';

test.afterAll(closeDb);

test('0 · stack: one panel per role on the disposable stack', async ({ browser }, info) => {
  const t = await createTeam('INF');
  const homes: [keyof typeof t, string][] = [
    ['purchase', '/p'], ['engineer', '/jobs'], ['sales', '/s'], ['stores', '/st'], ['finance', '/f'], ['mgmt', '/mg'], ['admin', '/a'],
  ];
  const panels: Panel[] = [];
  for (const [k, path] of homes) {
    const p = await openPanel(browser, info, t[k]);
    panels.push(p);
    await step(p, `opens ${path}`, () => go(p, path));
  }
  await closePanels(...panels);
});
