import PropertiesView from '@/components/admin/PropertiesView';
import { listProperties, todayET } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export default async function PropertiesPage() {
  return <PropertiesView properties={await listProperties()} today={todayET()} />;
}
