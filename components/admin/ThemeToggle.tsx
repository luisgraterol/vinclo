'use client';

import { useState } from 'react';

export default function ThemeToggle({ initial }: { initial: 'light' | 'dark' }) {
  const [theme, setTheme] = useState(initial);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.querySelector('[data-admin]')?.setAttribute('data-theme', next);
    document.cookie = `vinclo_admin_theme=${next}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <button type="button" onClick={toggle} aria-pressed={theme === 'dark'}>
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7z" />
      </svg>
      <span data-txt>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
    </button>
  );
}
