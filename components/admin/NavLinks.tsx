'use client';

import { usePathname } from 'next/navigation';
import styles from './AdminShell.module.css';

const ICON = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

const LINKS = [
  { href: '/admin/today', label: 'Today', exact: false, icon: <path d="M3 3.5h10v9H3zM3 6.5h10M6 2v3M10 2v3" /> },
  { href: '/admin', label: 'Monitor', exact: true, icon: <path d="M1.5 8h3l2-5 3 10 2-5h3" /> },
  { href: '/admin/friday', label: 'Friday File', exact: false, icon: <path d="M4 1.5h6l2.5 2.5v10.5h-8.5zM6 7h4.5M6 9.5h4.5M6 12h3" /> },
  { href: '/admin/monthly', label: 'Monthly report', exact: false, icon: <path d="M2.5 13.5h11M4 13.5V8M8 13.5V3.5M12 13.5V6" /> },
  { href: '/admin/properties', label: 'Properties', exact: false, icon: <path d="M2 7.5 8 2.5l6 5M3.5 6.5v7h9v-7M6.5 13.5v-4h3v4" /> },
];

export default function NavLinks() {
  const path = usePathname();
  return (
    <>
      {LINKS.map((l) => {
        const active = l.exact ? path === l.href : path.startsWith(l.href);
        return (
          <a key={l.href} href={l.href} aria-current={active ? 'page' : undefined} className={active ? styles.active : undefined}>
            <svg {...ICON}>{l.icon}</svg>
            {l.label}
          </a>
        );
      })}
    </>
  );
}

/** Settings sits in the sidebar footer, above the theme toggle. */
export function SettingsLink() {
  const path = usePathname();
  const active = path.startsWith('/admin/settings');
  return (
    <a href="/admin/settings" aria-current={active ? 'page' : undefined} className={active ? styles.active : undefined}>
      <svg {...ICON}><path d="M2.5 4.5h7M12.5 4.5h1M2.5 11.5h1M6.5 11.5h7M10 3v3M5 10v3" /></svg>
      <span data-txt>Settings</span>
    </a>
  );
}
