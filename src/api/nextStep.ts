// GET /next-step/:kind/:id (backend §4z): what to do next on a record, which role, the button, and (if blocked) the plain
// reason + the fix. One source of truth for every record page's "Next step" card.
import { useEffect, useRef } from 'react';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { http } from './http';
import type { S } from './types';

export type NextStep = S<'NextStepResponse'>;
export type NextStepTask = S<'NextStepTask'>;
export type NextStepKind = NextStep['kind'];

export const nextStepKey = (kind: string, id: string) => ['next-step', kind, id] as const;

export const fetchNextStep = (kind: NextStepKind, id: string) =>
  http.get<NextStep>(`/next-step/${kind}/${id}`).then((r) => r.data);

/** The record's next step. Refetches after ANY save finishes anywhere in the app (so the card follows every drawer), and on focus. */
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
