import type { DueReport } from '@/lib/admin/timeline';
import styles from './Ops.module.css';

export type PropertyTab = 'overview' | 'friday' | 'monthly';

/** The property's sections: its operations, and one tab for each recurring report. A dot means that report is waiting. */
export default function PropertyTabs({ id, tab, due, from }: { id: string; tab: PropertyTab; due: DueReport[]; from?: boolean }) {
  const waiting = (t: PropertyTab) => due.some((d) => d.tab === t);
  const items: { key: PropertyTab; label: string }[] = [
    { key: 'overview', label: 'Operations' },
    { key: 'friday', label: 'Friday File' },
    { key: 'monthly', label: 'Monthly report' },
  ];
  return (
    <nav className={styles.tabs} aria-label="Property sections">
      {items.map((i) => (
        <a key={i.key} href={`/admin/properties/${id}${i.key === 'overview' ? '' : `?tab=${i.key}`}${from ? `${i.key === 'overview' ? '?' : '&'}from=1` : ''}`} aria-current={tab === i.key ? 'page' : undefined} className={tab === i.key ? styles.tabOn : ''}>
          {i.label}{waiting(i.key) ? <i className={styles.tabDot} aria-label="Waiting" /> : null}
        </a>
      ))}
    </nav>
  );
}
