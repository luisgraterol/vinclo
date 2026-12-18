'use client';

import { useActionState } from 'react';
import { loginAction, type LoginState } from '@/app/admin/login/actions';
import PasswordField from './PasswordField';
import styles from './LoginForm.module.css';

const HINT = 'At least 12 characters, with upper and lower case letters and a number.';

// Each submit button carries its own `intent`. Do not add a hidden `intent` input: it would come first in the
// form data and override the button that was pressed.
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
            <label>
              Email
              <input name="email" type="email" autoComplete="username" defaultValue={email} required autoFocus={!email} />
            </label>
            <PasswordField label="Password" name="password" autoComplete="current-password" required autoFocus={!!email} />
            <button type="submit" name="intent" value="signin" className={styles.primary} disabled={pending}>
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
            <input type="hidden" name="email" value={state.email} />
            <input type="hidden" name="session" value={state.session} />
            <PasswordField label="New password" name="password" autoComplete="new-password" required minLength={12} autoFocus />
            <PasswordField label="Repeat the password" name="confirm" autoComplete="new-password" required minLength={12} />
            <p className={styles.hint}>{HINT}</p>
            <button type="submit" name="intent" value="new_password" className={styles.primary} disabled={pending}>
              {pending ? 'Saving…' : 'Save and sign in'}
            </button>
          </>
        )}

        {state.step === 'forgot' && (
          <>
            <h1>Reset your password</h1>
            <p className={styles.lede}>We will email you a code.</p>
            {state.error && <p className={styles.error} role="alert">{state.error}</p>}
            <label>
              Email
              <input name="email" type="email" autoComplete="username" defaultValue={email} required autoFocus />
            </label>
            <button type="submit" name="intent" value="forgot" className={styles.primary} disabled={pending}>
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
            <p className={styles.hint}>
              Never signed in before? No code is sent. Use the temporary password from your invitation email, or ask an
              administrator for a new invitation if it is older than 7 days.
            </p>
            {state.error && <p className={styles.error} role="alert">{state.error}</p>}
            <input type="hidden" name="email" value={state.email} />
            <label>
              Code
              <input name="code" inputMode="numeric" autoComplete="one-time-code" required autoFocus />
            </label>
            <PasswordField label="New password" name="password" autoComplete="new-password" required minLength={12} />
            <p className={styles.hint}>{HINT}</p>
            <button type="submit" name="intent" value="reset" className={styles.primary} disabled={pending}>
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
