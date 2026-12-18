import { redirect } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import { getSession, getTheme, isDemo } from '@/lib/admin/session';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // The proxy already blocks unauthenticated requests; this keeps pages safe on their own too.
  const session = await getSession();
  if (!session) redirect('/admin/login');
  const theme = await getTheme();
  const demo = await isDemo();
  return (
    <AdminShell email={session.email} theme={theme} demo={demo}>
      {children}
    </AdminShell>
  );
}
