'use client';

import { useState } from 'react';
import { ENTRY_TYPES, claimHoursLeft, claimLimit, money, overLimit, type Entry } from '@/lib/admin/entries';
import { changeEntry } from '@/lib/admin/entryClient';
import type { Property } from '@/lib/admin/model';
import QuickLog from './QuickLog';
import styles from './Ops.module.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const label = (t: Entry['type']) => ENTRY_TYPES.find((x) => x.key === t)!.label;

/** The property's day-to-day log with a quick-add form. */
export default function ActivityPanel({ property, initial, today, demo }: { property: Property; initial: Entry[]; today: string; demo: boolean }) {
  const [entries, setEntries] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const now = new Date();

  async function act(e: Entry, op: 'resolve' | 'reopen' | 'claim') {
    setError('');
    try {
      const next = await changeEntry(demo, e, op);
      setEntries((list) => list.map((x) => (x.id === e.id ? next : x)));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); }
  }

  return (
    <div className={styles.panel}>
      <header>Activity <button type="button" className={styles.btn} onClick={() => setAdding((v) => !v)}>{adding ? 'Close' : 'Log something'}</button></header>
      {adding ? <QuickLog options={[]} propertyId={property.id} today={today} demo={demo} onAdded={(e) => setEntries((l) => [e, ...l])} /> : null}
      {error ? <div className={`${styles.pad} ${styles.err}`} role="alert">{error}</div> : null}
      {entries.length === 0 ? <div className={styles.pad}><span className={styles.sub}>Nothing logged yet. Turnovers, repairs, owner requests, expenses and incidents go here.</span></div> : (
        <ul className={styles.list}>
          {entries.map((e) => {
            const left = claimHoursLeft(e, now);
            return (
              <li key={e.id} className={styles.entry}>
                <span className={styles.grow}>
                  <span className={styles.entryHead}><i className={`${styles.chip} ${e.status === 'open' ? styles.chipOpen : ''}`}>{label(e.type)}</i>
                    {e.amount !== undefined ? <b className={styles.name}>{money(e.amount)}</b> : null}
                    {overLimit(e, property) ? <i className={`${styles.pill} ${styles.warn}`}>Needs owner approval</i> : null}
                    {e.type === 'expense' && e.ownerApproved ? <i className={styles.chip}>Owner approved</i> : null}</span>
                  <span className={styles.entryText}>{e.text}</span>
                  {e.type === 'incident' && e.status === 'open' ? <span className={styles.sub}>{e.claimOpened ? `Claim open. Window closes ${short(claimLimit(e))}.` : left !== undefined && left < 0 ? `Claim not opened, ${-left} h late` : `Open the claim within ${left} h`}</span> : null}
                </span>
                <span className={styles.entryAside}>
                  <span className={styles.when}>{short(e.date)}</span>
                  {e.type === 'incident' && e.status === 'open' && !e.claimOpened ? <button type="button" className={styles.btn} onClick={() => act(e, 'claim')}>Claim opened</button> : null}
                  {ENTRY_TYPES.find((t) => t.key === e.type)!.open ? <button type="button" className={styles.btn} onClick={() => act(e, e.status === 'open' ? 'resolve' : 'reopen')}>{e.status === 'open' ? 'Mark done' : 'Reopen'}</button> : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
