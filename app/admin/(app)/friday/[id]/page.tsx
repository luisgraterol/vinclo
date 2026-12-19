import { notFound } from 'next/navigation';
import FridayEditor from '@/components/admin/FridayEditor';
import { demoData, demoFridays } from '@/lib/admin/demo';
import { isWeekEnd, weekEndOf, type FridayFile } from '@/lib/admin/friday';
import { getFriday, getOnboarding, getOwner, getProperty, listEntries, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';
import type { Entry } from '@/lib/admin/entries';
import type { Owner, Property } from '@/lib/admin/model';

export const dynamic = 'force-dynamic';

export default async function FridayEditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ week?: string }> }) {
  const { id } = await params;
  const today = todayET();
  const q = (await searchParams).week;
  const weekEnd = q && isWeekEnd(q) ? q : weekEndOf(today);
  const demo = await isDemo();
  let property: Property | null | undefined;
  let owner: Owner | null | undefined;
  let entries: Entry[] = [];
  let file: FridayFile | null = null;
  let live: string | undefined;
  if (demo) {
    const d = demoData(today);
    property = d.properties.find((p) => p.id === id);
    owner = d.owners.find((o) => o.id === property?.ownerId);
    entries = d.entries.filter((e) => e.propertyId === id);
    live = d.onboardings.find((o) => o.propertyId === id)?.milestones.live;
    file = demoFridays(weekEnd).find((f) => f.propertyId === id) ?? null;
  } else {
    property = await getProperty(id);
    if (property) {
      [owner, entries, file, live] = await Promise.all([getOwner(property.ownerId), listEntries(id), getFriday(id, weekEnd), getOnboarding(id).then((o) => o?.milestones.live)]);
    }
  }
  if (!property || !owner) notFound();
  return <FridayEditor property={property} owner={owner} entries={entries} file={file} weekEnd={weekEnd} live={live} demo={demo} />;
}
