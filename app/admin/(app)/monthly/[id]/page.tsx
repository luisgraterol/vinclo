import { notFound } from 'next/navigation';
import MonthlyEditor from '@/components/admin/MonthlyEditor';
import { demoData, demoMonthlies } from '@/lib/admin/demo';
import type { Entry } from '@/lib/admin/entries';
import type { Owner, Property } from '@/lib/admin/model';
import { isMonth, reportMonth, type MonthlyFile } from '@/lib/admin/monthly';
import { getMonthly, getOwner, getProperty, listEntries, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function MonthlyEditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  const today = todayET();
  const q = (await searchParams).month;
  const month = q && isMonth(q) ? q : reportMonth(today);
  const demo = await isDemo();
  let property: Property | null | undefined;
  let owner: Owner | null | undefined;
  let entries: Entry[] = [];
  let file: MonthlyFile | null = null;
  if (demo) {
    const d = demoData(today);
    property = d.properties.find((p) => p.id === id);
    owner = d.owners.find((o) => o.id === property?.ownerId);
    entries = d.entries.filter((e) => e.propertyId === id);
    file = demoMonthlies(month).find((f) => f.propertyId === id) ?? null;
  } else {
    property = await getProperty(id);
    if (property) [owner, entries, file] = await Promise.all([getOwner(property.ownerId), listEntries(id), getMonthly(id, month)]);
  }
  if (!property || !owner) notFound();
  return <MonthlyEditor property={property} owner={owner} entries={entries} file={file} month={month} demo={demo} />;
}
