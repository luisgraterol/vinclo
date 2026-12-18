'use client';

import { shortDate } from '@/lib/admin/format';
import type { Property } from '@/lib/admin/model';
import type { RoutineItem } from '@/lib/admin/routines';
import styles from './Ops.module.css';

const dueLabel = (i: RoutineItem) => (i.state === 'overdue' ? `Overdue since ${shortDate(i.due)}` : i.state === 'today' ? 'Due today' : `Due ${shortDate(i.due)}`);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Which period a row covers: "Week of Dec 7" for weekly routines, the month name for monthly and quarterly ones. */
export const periodLabel = (period: string) => (period.length === 10 ? `Week of ${shortDate(period)}` : `${MONTHS[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`);
const TONE = { overdue: 'crit', today: 'warn', soon: 'mute' } as const;

/** The playbook's weekly, monthly and quarterly routines, grouped by routine. */
export default function RoutinesPanel({ items, properties, filtered, onToggle }: { items: RoutineItem[]; properties: Property[]; filtered: boolean; onToggle: (i: RoutineItem, done: boolean) => void }) {
  const address = new Map(properties.map((p) => [p.id, `${p.address}${p.unit ? `, ${p.unit}` : ''}`]));
  const groups: { key: string; rows: RoutineItem[] }[] = [];
  for (const i of items) (groups.find((g) => g.key === i.key) ?? groups[groups.push({ key: i.key, rows: [] }) - 1]).rows.push(i);
  const open = items.filter((i) => !i.done);
  const overdue = open.filter((i) => i.state === 'overdue').length;
  const today = open.filter((i) => i.state === 'today').length;

  return (
    <div className={styles.panel}>
      <header>Routines <span className={styles.muted} style={{ fontWeight: 400 }}>{open.length === 0 ? 'All done' : [overdue ? `${overdue} overdue` : '', today ? `${today} due today` : '', `${open.length} open`].filter(Boolean).join(' · ')}</span></header>
      {groups.length === 0 ? <div className={styles.empty}><span>No routines right now.</span></div> : groups.map((g) => (
        <div key={g.key} className={styles.rgroup}>
          <div className={styles.rhead}><b>{g.rows[0].title}</b><span className={styles.sub}>{g.rows[0].when}</span></div>
          <p className={styles.rhint}>{g.rows[0].hint}</p>
          <ul className={styles.list}>
            {g.rows.map((i) => (
              <li key={i.id} className={i.done ? styles.rdone : undefined}>
                <span className={styles.grow}>{i.propertyId ? address.get(i.propertyId) : 'All properties'}<span className={styles.sub}>{periodLabel(i.period)}</span></span>
                {i.done ? <span className={styles.when}>Done</span> : <span className={`${styles.pill} ${styles[TONE[i.state]]}`}>{dueLabel(i)}</span>}
                <button type="button" className={styles.btn} onClick={() => onToggle(i, !i.done)}>{i.done ? 'Undo' : 'Done'}</button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {filtered ? <div className={styles.pad}><span className={styles.sub}>Routines that cover every property are hidden while a filter is on.</span></div> : null}
    </div>
  );
}
