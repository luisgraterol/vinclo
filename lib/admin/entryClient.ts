import { applyEntryOp, newEntry, type Entry, type EntryOp, type NewEntry } from './entries';

const MESSAGES: Record<string, string> = {
  text: 'Describe what happened.', amount: 'Add the amount in dollars.', date: 'The date cannot be in the future.',
  conflict: 'Someone else just changed this. Reload and try again.', demo_mode: 'Saving is off in demo mode.', receipt: 'The receipt photo is not valid. Try again.',
  no_receipt: 'Only expenses and repairs take a receipt.', too_large: 'The photo is too large.', bad_image: 'Use a photo (JPEG, PNG or HEIC).',
};
const fail = (code?: string): never => { throw new Error((code && MESSAGES[code]) || 'Could not save. Try again.'); };

/** Creates an entry. In demo mode it is built in the browser and never sent. */
export async function addEntry(demo: boolean, propertyId: string, input: NewEntry): Promise<Entry> {
  if (demo) return newEntry(input, propertyId, `demo-${Math.random().toString(36).slice(2, 8)}`, 'demo');
  const res = await fetch(`/api/admin/properties/${propertyId}/entries`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) }).catch(() => null);
  if (res?.ok) return (await res.json()).entry;
  return fail(res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined);
}

export async function changeEntry(demo: boolean, e: Entry, op: EntryOp, receipt?: string): Promise<Entry> {
  if (demo) return applyEntryOp(e, op, receipt);
  const res = await fetch(`/api/admin/properties/${e.propertyId}/entries/${e.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, receipt }) }).catch(() => null);
  if (res?.ok) return (await res.json()).entry;
  return fail(res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined);
}
