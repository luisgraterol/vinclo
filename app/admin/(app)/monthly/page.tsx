import MonthlyView from '@/components/admin/MonthlyView';
import { demoData, demoMonthlies } from '@/lib/admin/demo';
import { isMonth, reportMonth } from '@/lib/admin/monthly';
import { listMonthlies, listOnboardings, listOwners, listProperties, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function MonthlyPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const today = todayET();
  const q = (await searchParams).month;
  const month = q && isMonth(q) ? q : reportMonth(today);
  const demo = await isDemo();
  const d = demo
    ? { ...demoData(today), files: demoMonthlies(month) }
    : { properties: await listProperties(), owners: await listOwners(), onboardings: await listOnboardings(), files: await listMonthlies(month) };
  return <MonthlyView properties={d.properties} owners={d.owners} onboardings={d.onboardings} files={d.files} month={month} thisMonth={reportMonth(today)} demo={demo} />;
}
