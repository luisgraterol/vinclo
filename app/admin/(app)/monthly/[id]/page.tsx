import { redirect } from 'next/navigation';

export default async function MonthlyReport({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  const { month } = await searchParams;
  redirect(`/admin/properties/${id}?tab=monthly${month ? `&month=${encodeURIComponent(month)}` : ''}`);
}
