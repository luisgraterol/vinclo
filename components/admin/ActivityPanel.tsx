'use client';

import { useState } from 'react';
import { ENTRY_TYPES, claimHoursLeft, claimLimit, money, overLimit, takesReceipt, type Entry } from '@/lib/admin/entries';
import { changeEntry } from '@/lib/admin/entryClient';
import type { Property } from '@/lib/admin/model';
import { uploadReceipt } from '@/lib/admin/receiptClient';
import { receiptUrl } from '@/lib/admin/receiptFile';
import { groupTimeline, type TimelineEvent } from '@/lib/admin/timeline';
import QuickLog from './QuickLog';
import styles from './Ops.module.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const label = (t: Entry['type']) => ENTRY_TYPES.find((x) => x.key === t)!.label;

/** The property's day-to-day log with a quick-add form. */
export default function ActivityPanel({ property, initial, events, today, demo }: { property: Property; initial: Entry[]; events: TimelineEvent[]; today: string; demo: boolean }) {
  const [entries, setEntries] = useState(initial);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const now = new Date();
  const groups = groupTimeline(entries, events);

  async function attach(e: Entry, file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      const name = await uploadReceipt(demo, property.id, file);
      const next = await changeEntry(demo, e, 'receipt', name);
      setEntries((list) => list.map((x) => (x.id === e.id ? next : x)));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); }
  }

  async function act(e: Entry, op: 'resolve' | 'reopen' | 'claim') {
    setError('');
    try {
      const next = await changeEntry(demo, e, op);
      setEntries((list) => list.map((x) => (x.id === e.id ? next : x)));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); }
  }

  return (
    <div className={styles.panel}>
      <header>Timeline <button type="button" className={styles.btn} onClick={() => setAdding((v) => !v)}>{adding ? 'Close' : 'Log something'}</button></header>
      {adding ? <QuickLog options={[]} propertyId={property.id} today={today} demo={demo} onAdded={(e) => setEntries((l) => [e, ...l])} /> : null}
      {error ? <div className={`${styles.pad} ${styles.err}`} role="alert">{error}</div> : null}
      {entries.length === 0 && events.length === 0 ? <div className={styles.pad}><span className={styles.sub}>Nothing logged yet. Turnovers, repairs, owner requests, expenses and incidents go here.</span></div> : (
        <ul className={styles.tl}>
          {groups.map((g) => (
            <li key={g.month}>
              <div className={styles.tlMonth}>{g.label}</div>
              <ul className={styles.list}>
                {g.rows.map((row) => {
                  if (row.event) {
                    const ev = row.event;
                    const inner = (<><i className={styles.tlDot} aria-hidden="true" /><span className={styles.grow}><b className={styles.name}>{ev.title}</b>{ev.detail ? <span className={styles.sub}> {ev.detail}</span> : null}</span><span className={styles.when}>{short(ev.date)}</span></>);
                    return ev.tab ? <li key={row.key} className={styles.tlReport}><a className={styles.tlEvent} href={`/admin/properties/${property.id}?tab=${ev.tab}&${ev.tab === 'friday' ? 'week' : 'month'}=${ev.period}`}>{inner}</a></li> : <li key={row.key}><div className={styles.tlEvent}>{inner}</div></li>;
                  }
                  const e = row.entry!;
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
                  <span className={styles.entryActions}>
                  {takesReceipt(e.type) && e.receipt ? (e.receipt === 'demo' ? <i className={styles.chip}>Receipt (sample)</i> : <a className={`${styles.chip} ${styles.chipLink}`} href={receiptUrl(property.id, e.receipt)} target="_blank" rel="noopener noreferrer">Receipt</a>) : null}
                  {e.type === 'expense' && !e.receipt ? <i className={`${styles.chip} ${styles.chipWarn}`}>No receipt</i> : null}
                  {takesReceipt(e.type) && !e.receipt ? <label className={`${styles.btn} ${styles.btnSm}`}>Add receipt<input type="file" accept="image/*" hidden onChange={(ev) => { void attach(e, ev.target.files?.[0]); ev.target.value = ''; }} /></label> : null}
                  {e.type === 'incident' && e.status === 'open' && !e.claimOpened ? <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => act(e, 'claim')}>Claim opened</button> : null}
                  {ENTRY_TYPES.find((t) => t.key === e.type)!.open ? <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => act(e, e.status === 'open' ? 'resolve' : 'reopen')}>{e.status === 'open' ? 'Mark done' : 'Reopen'}</button> : null}
                  </span>
                </span>
              </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
