import FridayView from '@/components/admin/FridayView';
import { demoData, demoFridays } from '@/lib/admin/demo';
import { isWeekEnd, weekEndOf } from '@/lib/admin/friday';
import { listFridays, listOnboardings, listOwners, listProperties, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function FridayPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const today = todayET();
  const q = (await searchParams).week;
  const weekEnd = q && isWeekEnd(q) ? q : weekEndOf(today);
  const demo = await isDemo();
  const d = demo
    ? { ...demoData(today), fridays: demoFridays(weekEnd) }
    : { properties: await listProperties(), owners: await listOwners(), onboardings: await listOnboardings(), fridays: await listFridays(weekEnd) };
  return <FridayView properties={d.properties} owners={d.owners} onboardings={d.onboardings} fridays={d.fridays} weekEnd={weekEnd} thisWeek={weekEndOf(today)} demo={demo} />;
}
