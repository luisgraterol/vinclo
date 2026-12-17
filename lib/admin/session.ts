import { cookies } from 'next/headers';
import { SESSION_COOKIE, THEME_COOKIE, verifySession, type Session } from './auth';

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
}

export type Theme = 'light' | 'dark';

export async function getTheme(): Promise<Theme> {
  const jar = await cookies();
  return jar.get(THEME_COOKIE)?.value === 'dark' ? 'dark' : 'light';
}
