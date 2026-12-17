import { redirect } from 'next/navigation';
import LoginForm from '@/components/admin/LoginForm';
import { getSession, getTheme } from '@/lib/admin/session';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await getSession()) redirect('/admin');
  return <LoginForm theme={await getTheme()} />;
}
