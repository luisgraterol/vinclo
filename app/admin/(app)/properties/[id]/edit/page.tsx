import { notFound } from 'next/navigation';
import NewPropertyForm from '@/components/admin/NewPropertyForm';
import DemoNotice from '@/components/admin/DemoNotice';
import { getOwner, getProperty } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (await isDemo()) return <DemoNotice back={`/admin/properties/${id}`} />;
  const property = await getProperty(id);
  const owner = property ? await getOwner(property.ownerId) : null;
  if (!property || !owner) notFound();
  return <NewPropertyForm owners={[]} edit={{ property, owner }} />;
}
