// GET /next-step/:kind/:id (backend §4z): what to do next on a record, which role, the button, and (if blocked) the plain
// reason + the fix. One source of truth for every record page's "Next step" card.
import { useEffect, useRef } from 'react';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { http } from './http';
import type { S } from './types';

export type NextStep = S<'NextStepResponse'>;
export type NextStepBlocker = S<'NextStepBlocker'>;
/** + `warning` (backend 29 Dec 2026): the step can be done now, but a later step will be refused because of it. */
export type NextStepTask = S<'NextStepTask'> & { warning?: NextStepBlocker | null };
export type NextStepKind = NextStep['kind'];

export const nextStepKey = (kind: string, id: string) => ['next-step', kind, id] as const;

export const fetchNextStep = (kind: NextStepKind, id: string) =>
  http.get<NextStep>(`/next-step/${kind}/${id}`).then((r) => r.data);

/** The record's next step. Refetches after ANY save finishes anywhere in the app (so the card follows every drawer), and on focus. */
/**
 * Pre-flight for a page's own action button: the blocker the Next step reports for task `key` (primary or also), so the button
 * shows the same reason, disabled, BEFORE the click. Shares the Next step card's query (no extra request). `undefined` while
 * loading, `null` = not blocked (or the step isn't open right now).
 */
export function useStepBlocker(kind: NextStepKind, id: string | null | undefined, key: string | string[]): NextStepBlocker | null | undefined {
  const q = useNextStep(kind, id);
  if (!q.data) return undefined;
  const keys = Array.isArray(key) ? key : [key];
  const t = [q.data.primary, ...q.data.also].find((x) => x && keys.includes(x.key));
  return t?.blocker ?? null;
}

export function useNextStep(kind: NextStepKind, id: string | null | undefined) {
  const q = useQuery({ queryKey: nextStepKey(kind, id ?? ''), queryFn: () => fetchNextStep(kind, id!), enabled: !!id, staleTime: 5_000 });
  const mutating = useIsMutating();
  const was = useRef(mutating);
  const { refetch } = q;
  useEffect(() => {
    if (was.current > 0 && mutating === 0 && id) void refetch();
    was.current = mutating;
  }, [mutating, id, refetch]);
  return q;
}
