import { notFound } from 'next/navigation';
import PropertyView from '@/components/admin/PropertyView';
import { getProperty, todayET } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const property = await getProperty(id);
  if (!property) notFound();
  return <PropertyView initial={property} today={todayET()} />;
}
