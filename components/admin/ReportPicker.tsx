import type { ReportStatus } from '@/lib/admin/timeline';
import styles from './Ops.module.css';

export interface PickerItem { period: string; title: string; sub: string; status: ReportStatus }
const WORD: Record<ReportStatus, string> = { none: 'Not started', draft: 'Draft', ready: 'Ready to send', sent: 'Sent' };

/** The periods of one recurring report, newest first: pick one to open it. */
export default function ReportPicker({ items, current, hrefFor }: { items: PickerItem[]; current: string; hrefFor: (period: string) => string }) {
  if (items.length === 0) return <div className={styles.empty}>Nothing to send yet. The first report is due once this property is live.</div>;
  return (
    <div className={styles.picker} role="list">
      {items.map((i) => (
        <a key={i.period} role="listitem" href={hrefFor(i.period)} aria-current={i.period === current ? 'true' : undefined} className={`${styles.pick} ${i.period === current ? styles.pickOn : ''}`}>
          <b>{i.title}</b>
          <span className={styles.sub}>{i.sub}</span>
          <span className={i.status === 'sent' ? `${styles.chip} ${styles.ok}` : i.status === 'none' ? `${styles.chip} ${styles.chipWarn}` : styles.chip}>{WORD[i.status]}</span>
        </a>
      ))}
    </div>
  );
}
