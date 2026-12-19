import type { Lang } from './model';
import { applyMonthlyStatus, newMonthly, type MonthlyData, type MonthlyFile, type MonthlyStatus } from './monthly';

const MESSAGES: Record<string, string> = {
  already_sent: 'This report was already sent, so it can no longer change.', not_ready: 'Mark the report ready before marking it sent.',
  conflict: 'Someone else just changed this. Reload and try again.', demo_mode: 'Saving is off in demo mode.', not_found: 'That property was not found.',
};
const fail = (code?: string): never => {
  if (code?.startsWith('rows:')) throw new Error('There are more rows than fit. Stays go up to 16 and costs up to 10.');
  throw new Error((code && MESSAGES[code]) || 'Could not save. Try again.');
};
const errorOf = async (res: Response | null) => (res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined);
const url = (id: string) => `/api/admin/properties/${id}/monthly`;

/** Saves the draft. In demo mode the report is built in the browser and never sent. */
export async function saveMonthlyDraft(demo: boolean, propertyId: string, month: string, lang: Lang, data: MonthlyData, current: MonthlyFile | null): Promise<MonthlyFile> {
  if (demo) return current ? { ...current, lang, data, version: current.version + 1 } : newMonthly(propertyId, month, lang, data, 'demo');
  const res = await fetch(url(propertyId), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ month, lang, data }) }).catch(() => null);
  if (res?.ok) return (await res.json()).file;
  return fail(await errorOf(res));
}

export async function setMonthlyStatus(demo: boolean, file: MonthlyFile, status: MonthlyStatus): Promise<MonthlyFile> {
  if (demo) return { ...applyMonthlyStatus(file, status), version: file.version + 1 };
  const res = await fetch(url(file.propertyId), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ month: file.month, status }) }).catch(() => null);
  if (res?.ok) return (await res.json()).file;
  return fail(await errorOf(res));
}

/** The PDF of what is on screen, saved or not. */
export async function previewMonthlyPdf(propertyId: string, month: string, lang: Lang, data: MonthlyData): Promise<Blob> {
  const res = await fetch(`${url(propertyId)}/pdf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ month, lang, data }) }).catch(() => null);
  if (res?.ok) return res.blob();
  return fail(await errorOf(res));
}
