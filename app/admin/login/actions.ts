'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, cookieOptions, verifySession } from '@/lib/admin/auth';
import {
  FAILURE_MESSAGES,
  confirmReset,
  requestReset,
  setNewPassword,
  signIn,
  type SignInResult,
} from '@/lib/admin/cognito';

export type LoginState =
  | { step: 'signin'; error?: string; info?: string; email?: string }
  | { step: 'new_password'; email: string; session: string; error?: string }
  | { step: 'forgot'; error?: string; email?: string }
  | { step: 'reset'; email: string; error?: string };

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const secret = (data: FormData, key: string) => String(data.get(key) ?? '');

async function startSession(result: SignInResult & { ok: true }): Promise<never> {
  const session = await verifySession(result.idToken);
  if (!session) throw new Error('invalid token');
  const maxAge = Math.max(60, session.expiresAt - Math.floor(Date.now() / 1000));
  (await cookies()).set(SESSION_COOKIE, result.idToken, cookieOptions(maxAge));
  redirect('/admin');
}

async function signInAction(_: LoginState, data: FormData): Promise<LoginState> {
  const email = text(data, 'email').toLowerCase();
  const result = await signIn(email, secret(data, 'password'));
  if (result.ok) return startSession(result);
  if ('challenge' in result) return { step: 'new_password', email, session: result.session };
  return { step: 'signin', email, error: FAILURE_MESSAGES[result.reason] };
}

async function newPasswordAction(_: LoginState, data: FormData): Promise<LoginState> {
  const email = text(data, 'email');
  const session = text(data, 'session');
  const password = secret(data, 'password');
  if (password !== secret(data, 'confirm')) {
    return { step: 'new_password', email, session, error: 'The passwords do not match.' };
  }
  const result = await setNewPassword(email, password, session);
  if (result.ok) return startSession(result);
  if ('challenge' in result) return { step: 'signin', email, error: 'Sign in again to continue.' };
  // A rejected password keeps the session usable; any other failure means starting over.
  if (result.reason === 'weak_password') {
    return { step: 'new_password', email, session, error: FAILURE_MESSAGES.weak_password };
  }
  return { step: 'signin', email, error: FAILURE_MESSAGES[result.reason] };
}

async function forgotAction(_: LoginState, data: FormData): Promise<LoginState> {
  const email = text(data, 'email').toLowerCase();
  const result = await requestReset(email);
  if (!result.ok) return { step: 'forgot', email, error: FAILURE_MESSAGES[result.reason] };
  return { step: 'reset', email };
}

async function resetAction(_: LoginState, data: FormData): Promise<LoginState> {
  const email = text(data, 'email');
  const result = await confirmReset(email, text(data, 'code'), secret(data, 'password'));
  if (!result.ok) return { step: 'reset', email, error: FAILURE_MESSAGES[result.reason] };
  return { step: 'signin', email, info: 'Password updated. Sign in with the new one.' };
}

/** One entry point for every step of the login screen; the `intent` of the pressed button picks the step. */
export async function loginAction(prev: LoginState, data: FormData): Promise<LoginState> {
  switch (text(data, 'intent')) {
    case 'new_password':
      return newPasswordAction(prev, data);
    case 'forgot':
      return forgotAction(prev, data);
    case 'reset':
      return resetAction(prev, data);
    case 'to_forgot':
      return { step: 'forgot', email: text(data, 'email') };
    case 'to_signin':
      return { step: 'signin', email: text(data, 'email') };
    default:
      return signInAction(prev, data);
  }
}
