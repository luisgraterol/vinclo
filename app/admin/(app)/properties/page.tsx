import PropertiesView from '@/components/admin/PropertiesView';
import { listOnboardings, listOwners, listProperties, todayET } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export default async function PropertiesPage() {
  const [properties, owners, onboardings] = await Promise.all([listProperties(), listOwners(), listOnboardings()]);
  return <PropertiesView properties={properties} owners={owners} onboardings={onboardings} today={todayET()} />;
}
