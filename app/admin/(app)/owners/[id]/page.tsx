import { notFound } from 'next/navigation';
import OwnerView from '@/components/admin/OwnerView';
import { demoData } from '@/lib/admin/demo';
import { getOwner, listOnboardings, listProperties, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function OwnerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const today = todayET();
  const demo = await isDemo();
  const d = demo ? demoData(today) : null;
  const owner = d ? d.owners.find((o) => o.id === id) : await getOwner(id);
  if (!owner) notFound();
  const [all, onboardings] = d ? [d.properties, d.onboardings] : await Promise.all([listProperties(), listOnboardings()]);
  const properties = all.filter((p) => p.ownerId === owner.id);
  return <OwnerView owner={owner} properties={properties} onboardings={onboardings.filter((o) => properties.some((p) => p.id === o.propertyId))} today={today} demo={demo} />;
}
