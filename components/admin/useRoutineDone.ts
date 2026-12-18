import { useState } from 'react';
import { markRoutine } from '@/lib/admin/routineClient';
import type { RoutineItem } from '@/lib/admin/routines';

/** Finished routine ids with optimistic updates; marks one row or many at once and rolls back what failed. */
export function useRoutineDone(initial: string[], demo: boolean) {
  const [done, setDone] = useState(() => new Set(initial));
  const [error, setError] = useState('');

  async function toggle(items: RoutineItem[], value: boolean) {
    setError('');
    const targets = items.filter((i) => done.has(i.id) !== value);
    const flip = (list: RoutineItem[], v: boolean) =>
      setDone((d) => { const n = new Set(d); for (const i of list) { if (v) n.add(i.id); else n.delete(i.id); } return n; });
    flip(targets, value);
    const results = await Promise.allSettled(targets.map((i) => markRoutine(demo, i, value)));
    const failed = targets.filter((_, k) => results[k].status === 'rejected');
    if (failed.length) {
      flip(failed, !value);
      const r = results.find((x) => x.status === 'rejected') as PromiseRejectedResult;
      setError(r.reason instanceof Error ? r.reason.message : 'Could not save.');
    }
  }
  return { done, error, toggle };
}
