import { redirect } from 'next/navigation';

export default async function FridayFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ week?: string }> }) {
  const { id } = await params;
  const { week } = await searchParams;
  redirect(`/admin/properties/${id}?tab=friday${week ? `&week=${encodeURIComponent(week)}` : ''}`);
}
