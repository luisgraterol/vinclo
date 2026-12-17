import { redirect } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import { getSession, getTheme } from '@/lib/admin/session';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // The proxy already blocks unauthenticated requests; this keeps pages safe on their own too.
  const session = await getSession();
  if (!session) redirect('/admin/login');
  const theme = await getTheme();
  return (
    <AdminShell email={session.email} theme={theme}>
      {children}
    </AdminShell>
  );
}
