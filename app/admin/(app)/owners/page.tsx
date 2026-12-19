import OwnersView from '@/components/admin/OwnersView';
import { demoData } from '@/lib/admin/demo';
import { listOnboardings, listOwners, listProperties, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function OwnersPage() {
  const demo = await isDemo();
  const { owners, properties, onboardings } = demo
    ? demoData(todayET())
    : { owners: await listOwners(), properties: await listProperties(), onboardings: await listOnboardings() };
  return <OwnersView owners={owners} properties={properties} onboardings={onboardings} />;
}
