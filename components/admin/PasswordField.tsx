'use client';

import { useId, useState, type InputHTMLAttributes } from 'react';
import styles from './LoginForm.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'> & { label: string };

/** Password input with an eye button that shows or hides what was typed. */
export default function PasswordField({ label, ...input }: Props) {
  const id = useId();
  const [visible, setVisible] = useState(false);

  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.password}>
        <input {...input} id={id} type={visible ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
        <button
          type="button"
          className={styles.reveal}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-controls={id}
          onClick={() => setVisible(!visible)}
        >
          <svg
            width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          >
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
    </div>
  );
}
