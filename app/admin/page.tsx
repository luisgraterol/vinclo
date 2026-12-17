import styles from './page.module.css';

export default function MonitorPage() {
  return (
    <>
      <div className={styles.top}>
        <h1>Monitor</h1>
      </div>
      <div className={styles.body}>
        <div className={styles.empty}>
          <b>Alerts and pipeline runs are coming next.</b>
          <p>Sign-in works. This page will show AWS alerts, new Earnings Gap leads and the latest pipeline runs.</p>
        </div>
      </div>
    </>
  );
}
