import { notFound } from 'next/navigation';
import PropertyView from '@/components/admin/PropertyView';
import { todayIn, type Owner, type Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import { demoData } from '@/lib/admin/demo';
import type { Entry } from '@/lib/admin/entries';
import { getOnboarding, getOwner, getProperty, listEntries, todayET } from '@/lib/admin/ops';
import { isDemo } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let today = todayET();
  const demo = await isDemo();
  let property: Property | null | undefined;
  let onboarding: Onboarding | null | undefined;
  let owner: Owner | null | undefined;
  let entries: Entry[] = [];
  if (demo) {
    const d = demoData(today);
    property = d.properties.find((p) => p.id === id);
    onboarding = d.onboardings.find((o) => o.propertyId === id);
    owner = d.owners.find((o) => o.id === property?.ownerId);
    entries = d.entries.filter((e) => e.propertyId === id);
  } else {
    [property, onboarding] = await Promise.all([getProperty(id), getOnboarding(id)]);
    owner = property ? await getOwner(property.ownerId) : null;
    entries = property ? await listEntries(id) : [];
  }
  if (!property || !onboarding || !owner) notFound();
  if (!demo) today = todayIn(property.market); // demo dates are built from todayET
  return <PropertyView initial={onboarding} property={property} owner={owner} today={today} demo={demo} entries={entries} />;
}
