import NewPropertyForm from '@/components/admin/NewPropertyForm';
import DemoNotice from '@/components/admin/DemoNotice';
import { listOwners } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function NewPropertyPage() {
  if (await isDemo()) return <DemoNotice back="/admin/properties" />;
  return <NewPropertyForm owners={await listOwners()} />;
}
