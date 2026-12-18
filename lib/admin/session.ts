import { cookies } from 'next/headers';
import { DEMO_COOKIE } from './demo';
import { SESSION_COOKIE, THEME_COOKIE, verifySession, type Session } from './auth';

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
}

/** Demo mode is a per-browser switch on the Settings page. */
export async function isDemo(): Promise<boolean> {
  const jar = await cookies();
  return jar.get(DEMO_COOKIE)?.value === '1';
}

export type Theme = 'light' | 'dark';

export async function getTheme(): Promise<Theme> {
  const jar = await cookies();
  return jar.get(THEME_COOKIE)?.value === 'dark' ? 'dark' : 'light';
}
