// Flow x role matrix. Each flow is one test; its top-level steps are titled `[ROLE] ...` (fx.step / fx.apiStep).
// A role cell is PASS when every step of that role passed, FAIL when one failed, and "not reached" when the flow stopped
// before the role's first step. `(api)` steps count separately so UI coverage is never overstated.
// Output: printed at the end of the run + test-results/flows/matrix.json and matrix.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

const ROLES = ['PURCHASE', 'ENGINEER', 'SALES', 'STORES_QUALITY', 'FINANCE', 'MANAGEMENT', 'SYSTEM_ADMIN'] as const;
type Cell = { ui: number; api: number; failed: string | null };

export default class MatrixReporter implements Reporter {
  private rows = new Map<string, { status: string; cells: Map<string, Cell>; planned: Set<string> }>();

  onTestBegin(test: TestCase) {
    const planned = new Set<string>(test.annotations.filter((a) => a.type === 'roles').flatMap((a) => (a.description ?? '').split(',')));
    this.rows.set(test.title, { status: 'running', cells: new Map(), planned });
  }

  onStepEnd(test: TestCase, _result: TestResult, step: TestStep) {
    const m = /^\[([A-Z_]+)\]\s*(\(api\))?\s*(.*)$/.exec(step.title);
    if (!m || step.category !== 'test.step') return;
    const row = this.rows.get(test.title)!;
    const cell = row.cells.get(m[1]) ?? { ui: 0, api: 0, failed: null };
    if (m[2]) cell.api++; else cell.ui++;
    if (step.error && !cell.failed) cell.failed = `${m[3]}: ${(step.error.message ?? '').split('\n')[0].slice(0, 160)}`;
    row.cells.set(m[1], cell);
  }

  onTestEnd(test: TestCase, result: TestResult) {
    this.rows.get(test.title)!.status = result.status;
  }

  onEnd() {
    const roles = ROLES.filter((r) => [...this.rows.values()].some((x) => x.cells.has(r) || x.planned.has(r)));
    const label = (r: string) => (r === 'STORES_QUALITY' ? 'STORES' : r === 'SYSTEM_ADMIN' ? 'ADMIN' : r);
    const cellText = (row: { cells: Map<string, Cell>; planned: Set<string> }, role: string) => {
      const c = row.cells.get(role);
      if (!c) return row.planned.has(role) ? 'not reached' : '—';
      const n = `${c.ui} ui${c.api ? ` + ${c.api} api` : ''}`;
      return c.failed ? `FAIL (${n})` : `PASS (${n})`;
    };
    const lines = [
      `| Flow | Result | ${roles.map(label).join(' | ')} |`,
      `|---|---|${roles.map(() => '---').join('|')}|`,
      ...[...this.rows.entries()].map(([title, row]) => `| ${title} | ${row.status.toUpperCase()} | ${roles.map((r) => cellText(row, r)).join(' | ')} |`),
    ];
    const failures = [...this.rows.entries()].flatMap(([title, row]) =>
      [...row.cells.entries()].filter(([, c]) => c.failed).map(([r, c]) => `- ${title} · ${label(r)}: ${c.failed}`));
    const md = `# Flow x role matrix\n\n${lines.join('\n')}\n${failures.length ? `\n## Failures\n${failures.join('\n')}\n` : ''}`;
    const dir = join(process.cwd(), 'test-results', 'flows');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'matrix.md'), md);
    writeFileSync(join(dir, 'matrix.json'), JSON.stringify(Object.fromEntries([...this.rows.entries()].map(([t, r]) => [t, {
      status: r.status, roles: Object.fromEntries(roles.map((x) => [x, cellText(r, x)])),
    }])), null, 2));
    console.log(`\n${md}`);
  }
}
