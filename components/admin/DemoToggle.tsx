'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DEMO_COOKIE } from '@/lib/admin/demo';
import styles from './Ops.module.css';

export default function DemoToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const router = useRouter();

  function toggle() {
    const next = !on;
    setOn(next);
    document.cookie = `${DEMO_COOKIE}=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }

  return (
    <div className={`${styles.pad} ${styles.setting}`}>
      <div className={styles.settingRow}>
        <b id="demo-label">Show sample data</b>
        <button type="button" role="switch" aria-checked={on} aria-labelledby="demo-label" className={`${styles.switch} ${on ? styles.switchOn : ''}`} onClick={toggle}><i /></button>
      </div>
      <p className={styles.settingText}>Fills the admin with example owners and properties in every state of the 14-day clock, so you can try each screen.</p>
      <p className={styles.settingText}>You can mark steps, pause the clock and undo, but nothing is saved: a reload resets it. Only this browser is affected, and real data is never touched.</p>
    </div>
  );
}
