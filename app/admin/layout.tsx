import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { redirect } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import { getSession, getTheme } from '@/lib/admin/session';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = {
  title: 'Vinclo Ops',
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // The proxy already blocks unauthenticated requests; this keeps pages safe on their own too.
  const session = await getSession();
  if (!session) redirect('/admin/login');
  const theme = await getTheme();
  return (
    <div className={`${geist.variable} ${geistMono.variable}`}>
      <AdminShell email={session.email} theme={theme}>
        {children}
      </AdminShell>
    </div>
  );
}
