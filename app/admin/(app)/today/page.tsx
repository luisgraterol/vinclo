import TodayView from '@/components/admin/TodayView';
import { demoData } from '@/lib/admin/demo';
import { listEntries, listOnboardings, listOwners, listProperties, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const today = todayET();
  const demo = await isDemo();
  const d = demo ? demoData(today) : { properties: await listProperties(), owners: await listOwners(), onboardings: await listOnboardings(), entries: await listEntries() };
  return <TodayView properties={d.properties} owners={d.owners} onboardings={d.onboardings} initial={d.entries} today={today} demo={demo} />;
}
