import styles from './Ops.module.css';

export default function DemoNotice({ back }: { back: string }) {
  return (
    <>
      <div className={styles.top}><h1>Demo mode</h1></div>
      <div className={styles.body}>
        <div className={styles.panel}>
          <div className={styles.empty}>
            <span>Saving is off in demo mode, so this form is hidden. Turn demo mode off in Settings to add or edit real properties.</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <a className={styles.btn} href={back}>Go back</a>
              <a className={`${styles.btn} ${styles.primary}`} href="/admin/settings">Open Settings</a>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
