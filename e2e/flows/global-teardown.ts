// Tears the disposable stack down after the flows (the DB lives on tmpfs: nothing is kept). FLOW_KEEP=1 or
// FLOW_STACK=external leaves it running.
// @ts-expect-error -- plain ESM helper shared with the CLI (no types)
import { down } from './stack.mjs';

export default async function globalTeardown() {
  if (process.env.FLOW_KEEP === '1' || process.env.FLOW_STACK === 'external') return;
  await down();
}
