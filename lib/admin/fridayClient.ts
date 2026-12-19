import { applyFridayStatus, newFriday, type FridayData, type FridayFile, type FridayStatus } from './friday';

const MESSAGES: Record<string, string> = {
  already_sent: 'This file was already sent, so it can no longer change.', not_ready: 'Mark the file ready before marking it sent.',
  conflict: 'Someone else just changed this. Reload and try again.', demo_mode: 'Saving is off in demo mode.',
  decisions: 'Write what needs the owner\'s decision, or tick "Nothing needs you this week".', not_found: 'That property was not found.',
};
const fail = (code?: string): never => {
  if (code?.startsWith('rows:')) throw new Error('A table has more rows than fit on the page.');
  throw new Error((code && MESSAGES[code]) || 'Could not save. Try again.');
};
const errorOf = async (res: Response | null) => (res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined);

/** Saves the draft. In demo mode the file is built in the browser and never sent. */
export async function saveDraft(demo: boolean, propertyId: string, weekEnd: string, data: FridayData, current: FridayFile | null): Promise<FridayFile> {
  if (demo) return current ? { ...current, data, version: current.version + 1 } : newFriday(propertyId, weekEnd, data, 'demo');
  const res = await fetch(`/api/admin/properties/${propertyId}/friday`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weekEnd, data }) }).catch(() => null);
  if (res?.ok) return (await res.json()).file;
  return fail(await errorOf(res));
}

export async function setStatus(demo: boolean, file: FridayFile, status: FridayStatus): Promise<FridayFile> {
  if (demo) return { ...applyFridayStatus(file, status), version: file.version + 1 };
  const res = await fetch(`/api/admin/properties/${file.propertyId}/friday`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weekEnd: file.weekEnd, status }) }).catch(() => null);
  if (res?.ok) return (await res.json()).file;
  return fail(await errorOf(res));
}

/** The PDF of what is on screen, saved or not. */
export async function previewPdf(propertyId: string, weekEnd: string, data: FridayData): Promise<Blob> {
  const res = await fetch(`/api/admin/properties/${propertyId}/friday/pdf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weekEnd, data }) }).catch(() => null);
  if (res?.ok) return res.blob();
  return fail(await errorOf(res));
}
