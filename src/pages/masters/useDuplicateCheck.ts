// Debounced duplicate lookup shared by the master-data forms (see DuplicateReview.tsx for what the matches mean).
import { useEffect, useState } from 'react';
import type { DuplicateMatch } from './api';

/** Debounced duplicate lookup: `key` changes trigger it; `run` returns the matches. Empty key = no lookup. */
export function useDuplicateCheck(key: string, run: () => Promise<{ matches: DuplicateMatch[] }>) {
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!key) { setMatches([]); return; }
    let live = true;
    const t = setTimeout(() => {
      setChecking(true);
      run().then((r) => { if (live) setMatches(r.matches); }).catch(() => { if (live) setMatches([]); }).finally(() => { if (live) setChecking(false); });
    }, 400);
    return () => { live = false; clearTimeout(t); };
    // `run` closes over the same values that make up `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { matches, checking, blocking: matches.some((m) => m.blocking), sameName: matches.some((m) => m.reasons.includes('SAME_NAME')) };
}
