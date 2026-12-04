// Date-time INPUT helpers (presentation lives in ./format.ts).

/**
 * A minute-precision `datetime-local` value ("YYYY-MM-DDTHH:mm", local time) -> the ISO instant to send for an event the
 * server bounds as `dispatch <= at <= now` (BR-11 proof of delivery, BR-12 replacement delivery): the LATEST moment inside
 * the picked minute that is not in the future, i.e. min(minute + 59.999 s, now). Sending the minute's FIRST second made a
 * delivery recorded in the same minute as its dispatch land before the dispatch and get refused (found by e2e/flows 02, 09).
 */
export function minuteInputToIso(local: string): string | undefined {
  if (!local) return undefined;
  const start = new Date(local).getTime();
  if (Number.isNaN(start)) return undefined;
  return new Date(Math.min(start + 59_999, Date.now())).toISOString();
}
