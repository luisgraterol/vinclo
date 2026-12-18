import RoutinesView from '@/components/admin/RoutinesView';
import { demoData } from '@/lib/admin/demo';
import { parseFilter } from '@/lib/admin/filter';
import { listOnboardings, listOwners, listProperties, listRoutineDone, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function RoutinesPage({ searchParams }: { searchParams: Promise<{ market?: string; owner?: string; property?: string }> }) {
  const today = todayET();
  const demo = await isDemo();
  const d = demo
    ? demoData(today)
    : { properties: await listProperties(), owners: await listOwners(), onboardings: await listOnboardings(), routineDone: await listRoutineDone() };
  return <RoutinesView properties={d.properties} onboardings={d.onboardings} today={today} demo={demo} routineDone={d.routineDone} filter={parseFilter(await searchParams, d.owners, d.properties)} />;
}
