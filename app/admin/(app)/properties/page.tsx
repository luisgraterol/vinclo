import PropertiesView from '@/components/admin/PropertiesView';
import { demoData } from '@/lib/admin/demo';
import { listOnboardings, listOwners, listProperties, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function PropertiesPage() {
  const today = todayET();
  const demo = await isDemo();
  const { properties, owners, onboardings } = demo
    ? demoData(today)
    : { properties: await listProperties(), owners: await listOwners(), onboardings: await listOnboardings() };
  return <PropertiesView properties={properties} owners={owners} onboardings={onboardings} today={today} demo={demo} />;
}
