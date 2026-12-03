// Brings the disposable stack up before the flows (unless FLOW_STACK=external: you started it with `node e2e/flows/stack.mjs up`).
// @ts-expect-error -- plain ESM helper shared with the CLI (no types)
import { assertDisposable, up } from './stack.mjs';

export default async function globalSetup() {
  assertDisposable();
  if (process.env.FLOW_STACK !== 'external') await up();
}
