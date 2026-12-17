import styles from './AdminShell.module.css';
import ThemeToggle from './ThemeToggle';

export default function AdminShell({
  email,
  theme,
  children,
}: {
  email: string;
  theme: 'light' | 'dark';
  children: React.ReactNode;
}) {
  const initials = (email.split('@')[0] || '?').slice(0, 2).toUpperCase();
  return (
    <div className={styles.shell} data-admin data-theme={theme}>
      <aside className={styles.side}>
        <div className={styles.brand}>
          <span className={styles.logo}>V</span>Vinclo <small>Ops</small>
        </div>
        <nav aria-label="Admin" className={styles.nav}>
          <div className={styles.label}>Operations</div>
          <a href="/admin" aria-current="page" className={styles.active}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1.5 8h3l2-5 3 10 2-5h3" />
            </svg>
            Monitor
          </a>
        </nav>
        <div className={styles.foot}>
          <div className={styles.user}>
            <span className={styles.avatar}>{initials}</span>
            <span title={email}>{email}</span>
          </div>
          <ThemeToggle initial={theme} />
          <a href="/admin/logout">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 2.5H3.5v11H6M10 5l3 3-3 3M13 8H6" />
            </svg>
            Sign out
          </a>
        </div>
      </aside>
      <div className={styles.main}>{children}</div>
    </div>
  );
}
