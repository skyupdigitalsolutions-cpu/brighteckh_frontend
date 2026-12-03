// Runs `npx playwright test -c playwright.flows.config.ts <args>` under a machine-wide lock so concurrent runs (several
// terminals / agents iterating on different flows) never start parallel browsers against the same stack.
//   node e2e/flows/locked.mjs 03-customer-return --reporter=line
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LOCK = join(tmpdir(), 'brightech-e2e-flows.lock');
const STALE_MS = 30 * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (;;) {
  try { mkdirSync(LOCK); break; } catch {
    try { if (Date.now() - statSync(LOCK).mtimeMs > STALE_MS) { rmSync(LOCK, { recursive: true, force: true }); continue; } } catch { /* gone */ }
    await sleep(3000);
  }
}
try {
  const r = spawnSync('npx', ['playwright', 'test', '-c', 'playwright.flows.config.ts', ...process.argv.slice(2)], {
    stdio: 'inherit', shell: process.platform === 'win32',
    env: { FLOW_STACK: 'external', FLOW_REUSE_UI: '1', ...process.env },
  });
  process.exitCode = r.status ?? 1;
} finally {
  rmSync(LOCK, { recursive: true, force: true });
}
