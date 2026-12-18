import { notFound } from 'next/navigation';
import NewPropertyForm from '@/components/admin/NewPropertyForm';
import { getOwner, getProperty } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export default async function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const property = await getProperty(id);
  const owner = property ? await getOwner(property.ownerId) : null;
  if (!property || !owner) notFound();
  return <NewPropertyForm owners={[]} edit={{ property, owner }} />;
}
