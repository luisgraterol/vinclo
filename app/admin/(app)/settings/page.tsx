import DemoToggle from '@/components/admin/DemoToggle';
import { isDemo } from '@/lib/admin/session';
import styles from '@/components/admin/Ops.module.css';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  return (
    <>
      <div className={styles.top}><h1>Settings</h1></div>
      <div className={styles.body}>
        <div className={styles.panel}>
          <header>Demo mode</header>
          <DemoToggle initial={await isDemo()} />
        </div>
      </div>
    </>
  );
}
