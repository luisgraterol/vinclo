'use client';

import { useActionState } from 'react';
import { loginAction, type LoginState } from '@/app/admin/login/actions';
import styles from './LoginForm.module.css';

const HINT = 'At least 12 characters, with upper and lower case letters and a number.';

export default function LoginForm({ theme }: { theme: 'light' | 'dark' }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, { step: 'signin' });
  const email = 'email' in state ? (state.email ?? '') : '';

  return (
    <main className={styles.page} data-theme={theme}>
      <form action={action} className={styles.card} key={state.step}>
        <div className={styles.brand}>
          <span className={styles.logo}>V</span>
          Vinclo <small>Ops</small>
        </div>

        {state.step === 'signin' && (
          <>
            <h1>Sign in</h1>
            <p className={styles.lede}>Internal tools for the Vinclo team.</p>
            {state.info && <p className={styles.info} role="status">{state.info}</p>}
            {state.error && <p className={styles.error} role="alert">{state.error}</p>}
            <input type="hidden" name="intent" value="signin" />
            <label>
              Email
              <input name="email" type="email" autoComplete="username" defaultValue={email} required autoFocus={!email} />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required autoFocus={!!email} />
            </label>
            <button type="submit" className={styles.primary} disabled={pending}>
              {pending ? 'Signing in…' : 'Sign in'}
            </button>
            <button type="submit" name="intent" value="to_forgot" formNoValidate className={styles.link}>
              Forgot your password?
            </button>
          </>
        )}

        {state.step === 'new_password' && (
          <>
            <h1>Choose a new password</h1>
            <p className={styles.lede}>Your temporary password worked. Set your own to continue.</p>
            {state.error && <p className={styles.error} role="alert">{state.error}</p>}
            <input type="hidden" name="intent" value="new_password" />
            <input type="hidden" name="email" value={state.email} />
            <input type="hidden" name="session" value={state.session} />
            <label>
              New password
              <input name="password" type="password" autoComplete="new-password" required minLength={12} autoFocus />
            </label>
            <label>
              Repeat the password
              <input name="confirm" type="password" autoComplete="new-password" required minLength={12} />
            </label>
            <p className={styles.hint}>{HINT}</p>
            <button type="submit" className={styles.primary} disabled={pending}>
              {pending ? 'Saving…' : 'Save and sign in'}
            </button>
          </>
        )}

        {state.step === 'forgot' && (
          <>
            <h1>Reset your password</h1>
            <p className={styles.lede}>We will email you a code.</p>
            {state.error && <p className={styles.error} role="alert">{state.error}</p>}
            <input type="hidden" name="intent" value="forgot" />
            <label>
              Email
              <input name="email" type="email" autoComplete="username" defaultValue={email} required autoFocus />
            </label>
            <button type="submit" className={styles.primary} disabled={pending}>
              {pending ? 'Sending…' : 'Send code'}
            </button>
            <button type="submit" name="intent" value="to_signin" formNoValidate className={styles.link}>
              Back to sign in
            </button>
          </>
        )}

        {state.step === 'reset' && (
          <>
            <h1>Check your email</h1>
            <p className={styles.lede}>
              If <b>{state.email}</b> has an account, a code is on its way. Enter it with a new password.
            </p>
            {state.error && <p className={styles.error} role="alert">{state.error}</p>}
            <input type="hidden" name="intent" value="reset" />
            <input type="hidden" name="email" value={state.email} />
            <label>
              Code
              <input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
            </label>
            <label>
              New password
              <input name="password" type="password" autoComplete="new-password" required minLength={12} />
            </label>
            <p className={styles.hint}>{HINT}</p>
            <button type="submit" className={styles.primary} disabled={pending}>
              {pending ? 'Saving…' : 'Set password'}
            </button>
            <button type="submit" name="intent" value="to_signin" formNoValidate className={styles.link}>
              Back to sign in
            </button>
          </>
        )}
      </form>
    </main>
  );
}
