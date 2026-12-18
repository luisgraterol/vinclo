import TodayView from '@/components/admin/TodayView';
import { demoData } from '@/lib/admin/demo';
import { parseFilter } from '@/lib/admin/filter';
import { listEntries, listOnboardings, listOwners, listProperties, listRoutineDone, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ market?: string; owner?: string; property?: string }> }) {
  const today = todayET();
  const demo = await isDemo();
  const d = demo
    ? demoData(today)
    : { properties: await listProperties(), owners: await listOwners(), onboardings: await listOnboardings(), entries: await listEntries(), routineDone: await listRoutineDone() };
  return (
    <TodayView properties={d.properties} owners={d.owners} onboardings={d.onboardings} initial={d.entries} today={today} demo={demo}
      routineDone={d.routineDone} initialFilter={parseFilter(await searchParams, d.owners, d.properties)} />
  );
}
