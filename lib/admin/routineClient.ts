import type { RoutineItem } from './routines';

/** Marks a routine done or not done. In demo mode nothing is sent. */
export async function markRoutine(demo: boolean, item: RoutineItem, done: boolean): Promise<void> {
  if (demo) return;
  const res = await fetch('/api/admin/routines', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: item.key, period: item.period, propertyId: item.propertyId, done }),
  }).catch(() => null);
  if (!res?.ok) throw new Error('Could not save. Try again.');
}
