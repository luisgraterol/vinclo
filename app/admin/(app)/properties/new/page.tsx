import NewPropertyForm from '@/components/admin/NewPropertyForm';
import { listOwners } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export default async function NewPropertyPage() {
  return <NewPropertyForm owners={await listOwners()} />;
}
