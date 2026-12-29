// Remembered list sort (per user + list, localStorage) and the one-line control. See SortMenu.tsx for the rules.
import { useCallback, useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { SortMenu, type ListSort } from './SortMenu';

const sortOptions = (priority: boolean): ListSort[] =>
  priority ? ['updated_desc', 'updated_asc', 'priority_desc', 'priority_asc'] : ['updated_desc', 'updated_asc'];

export const DEFAULT_SORT: ListSort = 'updated_desc';

const storageKey = (userId: string, listKey: string) => `bt.sort.${userId}.${listKey}`;
function readSort(key: string | null, priority: boolean): ListSort {
  if (!key) return DEFAULT_SORT;
  try {
    const v = localStorage.getItem(key) as ListSort | null;
    return v && sortOptions(priority).includes(v) ? v : DEFAULT_SORT;
  } catch {
    return DEFAULT_SORT;
  }
}

/**
 * The remembered sort of one list for the signed-in user. `listKey` = a stable name of the list (e.g. 'purchase.jobs'); use the
 * same key on every screen that shows the same list for the same purpose. `priority` = the rows have a priority (shows the
 * priority options; a stored priority choice on a list without priority falls back to newest first).
 */
export function useListSort(listKey: string, opts: { priority?: boolean } = {}) {
  const { me } = useAuth();
  const priority = !!opts.priority;
  const key = me ? storageKey(me.id, listKey) : null;
  const [state, setState] = useState<{ key: string | null; sort: ListSort }>(() => ({ key, sort: readSort(key, priority) }));
  const sort = state.key === key ? state.sort : readSort(key, priority);
  const setSort = useCallback((s: ListSort) => {
    setState({ key, sort: s });
    if (key) try { localStorage.setItem(key, s); } catch { /* storage unavailable: the choice lasts this visit */ }
  }, [key]);
  return { sort, setSort, priority };
}

/** useListSort + SortMenu in one: `const s = useSortControl('purchase.jobs', { priority: true })`, then `sort: s.sort` in the
 *  query params and `{s.control}` in the toolbar. `onChange` runs after a change (e.g. back to page 1). */
export function useSortControl(listKey: string, opts: { priority?: boolean; onChange?: () => void } = {}) {
  const { sort, setSort, priority } = useListSort(listKey, opts);
  const control = (
    <SortMenu value={sort} priority={priority} onChange={(s) => { setSort(s); opts.onChange?.(); }} />
  );
  return { sort, setSort, control };
}
