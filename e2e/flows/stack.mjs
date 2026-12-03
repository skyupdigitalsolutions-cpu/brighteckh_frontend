// Disposable stack for the cross-role flow suite (e2e/flows). NEVER the shared Neon dataset:
//   1. Postgres 15 in a throwaway Docker container (tmpfs data dir — nothing survives `down`), host port FLOW_DB_PORT.
//   2. brightech-jms migrations 001..N applied to it (db/migrate.ts).
//   3. The built API (brightech-jms dist/src/main.js) on FLOW_API_PORT, pointed at that DB, CORS = the preview origin.
//   4. Base data: POST /api/dashboard/seed (company BLR, ledger locations, calendar, entity profile) + the client config seed.
// Usage:  node e2e/flows/stack.mjs up | down | status
// Env:    BRIGHTECH_JMS_DIR (default ../brightech-jms), FLOW_DB_PORT 5434, FLOW_API_PORT 3100, FLOW_UI_PORT 4174.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pg from 'pg';

export const FLOW = {
  dbPort: Number(process.env.FLOW_DB_PORT ?? 5434),
  apiPort: Number(process.env.FLOW_API_PORT ?? 3100),
  uiPort: Number(process.env.FLOW_UI_PORT ?? 4174),
  container: 'brightech-e2e-flows-pg',
  jms: resolve(process.env.BRIGHTECH_JMS_DIR ?? join(process.cwd(), '..', 'brightech-jms')),
};
export const FLOW_DB_URL = `postgresql://bt:bt@localhost:${FLOW.dbPort}/bt_e2e`;
export const FLOW_API = `http://localhost:${FLOW.apiPort}`;
export const FLOW_UI = `http://localhost:${FLOW.uiPort}`;
const STATE = join(tmpdir(), 'brightech-e2e-flows.json');

/** Hard guard: the flow suite only ever talks to a database on this machine. */
export function assertDisposable(url = FLOW_DB_URL) {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1'].includes(host)) throw new Error(`flow suite refuses a non-local database host: ${host}`);
}

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stdout}\n${r.stderr}`);
  return r;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, tries = 90, gap = 1000) {
  for (let i = 0; i < tries; i++) { try { if (await fn()) return; } catch { /* retry */ } await sleep(gap); }
  throw new Error(`timed out waiting for ${what}`);
}

export async function up() {
  assertDisposable();
  if (!existsSync(join(FLOW.jms, 'dist', 'src', 'main.js'))) throw new Error(`build the API first: (cd ${FLOW.jms} && npm run build)`);
  // 1. fresh DB (remove any leftover container from an aborted run)
  sh('docker', ['rm', '-f', FLOW.container], { allowFail: true });
  sh('docker', ['run', '-d', '--name', FLOW.container, '-p', `${FLOW.dbPort}:5432`, '--tmpfs', '/var/lib/postgresql/data',
    '-e', 'POSTGRES_USER=bt', '-e', 'POSTGRES_PASSWORD=bt', '-e', 'POSTGRES_DB=bt_e2e', 'postgres:15-alpine']);
  await waitFor(() => sh('docker', ['exec', FLOW.container, 'pg_isready', '-U', 'bt', '-d', 'bt_e2e'], { allowFail: true }).status === 0, 'postgres');
  await sleep(1500); // the image restarts once after initdb
  await waitFor(() => sh('docker', ['exec', FLOW.container, 'pg_isready', '-U', 'bt', '-d', 'bt_e2e'], { allowFail: true }).status === 0, 'postgres (2)');
  // 2. schema
  const env = { ...process.env, DATABASE_URL: FLOW_DB_URL };
  const mig = sh('npx', ['ts-node', 'db/migrate.ts'], { cwd: FLOW.jms, env });
  if (!/migrations done/.test(mig.stdout)) throw new Error(`migrations did not finish:\n${mig.stdout}\n${mig.stderr}`);
  // 3. API
  const uploads = join(tmpdir(), 'brightech-e2e-flows-uploads');
  rmSync(uploads, { recursive: true, force: true }); mkdirSync(uploads, { recursive: true });
  const log = openSync(join(tmpdir(), 'brightech-e2e-flows-api.log'), 'w');
  const api = spawn(process.execPath, ['dist/src/main.js'], {
    cwd: FLOW.jms, detached: true, stdio: ['ignore', log, log],
    env: { ...env, PORT: String(FLOW.apiPort), CORS_ORIGIN: FLOW_UI, NODE_ENV: 'development', UPLOAD_DIR: uploads, DEMO_LOGIN_PASSWORD: '' },
  });
  api.unref();
  writeFileSync(STATE, JSON.stringify({ apiPid: api.pid }));
  await waitFor(async () => (await fetch(`${FLOW_API}/api/health`)).ok, 'API health');
  // 4. base data
  const seed = await fetch(`${FLOW_API}/api/dashboard/seed`, { method: 'POST' });
  if (!seed.ok) throw new Error(`dashboard seed failed: ${seed.status} ${await seed.text()}`);
  // The client-config seed attributes config rows to the company's SYSTEM_ADMIN and SKIPS the BR-11 policy (invoice trigger
  // DISPATCH etc.) when there is none — a fresh DB has none, so add one (no login) and name it for the seed.
  const pgc = new pg.Client({ connectionString: FLOW_DB_URL });
  await pgc.connect();
  try {
    await pgc.query(`INSERT INTO employees(company_id,employee_code,full_name,role_code)
      SELECT id,'FL-STACK-ADM','Flow stack admin','SYSTEM_ADMIN' FROM legal_entities WHERE entity_code='BLR' ON CONFLICT DO NOTHING`);
  } finally { await pgc.end(); }
  const cfg = sh(process.execPath, ['scripts/seed-client-config.js'], { cwd: FLOW.jms, env: { ...env, SEED_ADMIN_CODE: 'FL-STACK-ADM' } });
  if (!/BR11|br11/i.test(cfg.stdout)) console.warn(`client-config seed output had no BR-11 line:\n${cfg.stdout}`);
  console.log(`flow stack up: db ${FLOW_DB_URL.replace(/:bt@/, ':***@')} · api ${FLOW_API} (pid ${api.pid})`);
}

export async function down() {
  if (existsSync(STATE)) {
    const { apiPid } = JSON.parse(readFileSync(STATE, 'utf8'));
    try { process.kill(apiPid); } catch { /* already gone */ }
    if (process.platform === 'win32') sh('taskkill', ['/PID', String(apiPid), '/T', '/F'], { allowFail: true });
    rmSync(STATE, { force: true });
  }
  sh('docker', ['rm', '-f', FLOW.container], { allowFail: true });
  console.log('flow stack down');
}

const cmd = process.argv[2];
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || import.meta.url.endsWith(process.argv[1]?.split(/[\\/]/).pop() ?? '#')) {
  if (cmd === 'up') await up();
  else if (cmd === 'down') await down();
  else if (cmd === 'status') console.log(existsSync(STATE) ? readFileSync(STATE, 'utf8') : 'down');
}
