import { notFound } from 'next/navigation';
import PropertyView from '@/components/admin/PropertyView';
import { getOnboarding, getOwner, getProperty, todayET } from '@/lib/admin/ops';

export const dynamic = 'force-dynamic';

export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [property, onboarding] = await Promise.all([getProperty(id), getOnboarding(id)]);
  const owner = property ? await getOwner(property.ownerId) : null;
  if (!property || !onboarding || !owner) notFound();
  return <PropertyView initial={onboarding} property={property} owner={owner} today={todayET()} />;
}
