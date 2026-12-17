// The engineer's open inspection / repair sessions (GET /engineer/active-sessions, ENGINEER only) for the running timer bar.
// Active / paused seconds are computed by the database at read time, so the bar is right after a reload or on another
// screen; between reads it adds the local seconds elapsed since the response arrived (dataUpdatedAt).
import { useQuery } from '@tanstack/react-query';
import { http } from '../../../api/http';
import type { S } from '../../../api/types';

export type ActiveSession = S<'EngineerActiveSession'>;
export type ActiveSessions = S<'EngineerActiveSessions'>;

/** Invalidated after every successful mutation (App.tsx MutationCache), so start / pause / stop show at once. */
export const ACTIVE_SESSIONS_KEY = ['engineer', 'active-sessions'] as const;

export const useActiveSessions = (enabled = true) =>
  useQuery({
    queryKey: ACTIVE_SESSIONS_KEY,
    queryFn: () => http.get<ActiveSessions>('/engineer/active-sessions').then((r) => r.data),
    enabled,
    refetchInterval: 60_000,
    staleTime: 10_000,
  });

/** Screen that owns the session's timer controls. */
export const sessionHref = (s: Pick<ActiveSession, 'kind' | 'job_id'>) =>
  s.kind === 'INSPECTION' ? `/jobs/${s.job_id}/inspect` : `/jobs/${s.job_id}/repair/timer`;
