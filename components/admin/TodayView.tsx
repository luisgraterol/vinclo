'use client';

import { useMemo, useState } from 'react';
import { todayItems, type Entry, type TodayItem } from '@/lib/admin/entries';
import { changeEntry } from '@/lib/admin/entryClient';
import type { Owner, Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import QuickLog from './QuickLog';
import styles from './Ops.module.css';

const SEV = { crit: { cls: 'crit', label: 'Urgent' }, warn: { cls: 'warn', label: 'Soon' }, info: { cls: 'run', label: 'On track' } } as const;
const ACTION = { claim: ['claim', 'Claim opened'], resolve: ['resolve', 'Mark done'] } as const;

export default function TodayView({ properties, owners, onboardings, initial, today, demo }: { properties: Property[]; owners: Owner[]; onboardings: Onboarding[]; initial: Entry[]; today: string; demo: boolean }) {
  const [entries, setEntries] = useState(initial);
  const [error, setError] = useState('');
  const [logging, setLogging] = useState(false);
  const now = useMemo(() => new Date(), []);
  const items = useMemo(() => todayItems({ entries, properties, onboardings, today, now }), [entries, properties, onboardings, today, now]);
  const options = useMemo(() => {
    const own = new Map(owners.map((o) => [o.id, o.name]));
    return properties.map((p) => ({ id: p.id, label: `${p.address}${p.unit ? `, ${p.unit}` : ''} · ${own.get(p.ownerId) ?? ''}` }));
  }, [properties, owners]);
  const count = (sev: TodayItem['sev']) => items.filter((i) => i.sev === sev).length;

  async function act(item: TodayItem) {
    const e = entries.find((x) => x.id === item.entryId);
    if (!e || !item.action) return;
    setError('');
    try {
      const next = await changeEntry(demo, e, ACTION[item.action][0]);
      setEntries((l) => l.map((x) => (x.id === e.id ? next : x)));
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); }
  }

  const prettyToday = new Date(`${today}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return (
    <>
      <div className={styles.top}>
        <h1>Today <span className={styles.muted} style={{ fontWeight: 400 }}>{prettyToday}</span></h1>
        <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => setLogging((v) => !v)}>{logging ? 'Close' : 'Log something'}</button>
      </div>
      <div className={styles.body}>
        {logging ? (
          <div className={styles.panel}><header>Log something</header>
            <QuickLog options={options} today={today} demo={demo} onAdded={(e) => { setEntries((l) => [e, ...l]); setLogging(false); }} /></div>
        ) : null}

        <div className={styles.tiles}>
          <div className={styles.tile}><span>Urgent</span><b className={count('crit') ? styles.crit : undefined}>{count('crit')}</b><small>need action now</small></div>
          <div className={styles.tile}><span>Soon</span><b className={count('warn') ? styles.warn : undefined}>{count('warn')}</b><small>this week</small></div>
          <div className={styles.tile}><span>On track</span><b>{count('info')}</b><small>nothing to do yet</small></div>
          <div className={styles.tile}><span>Properties</span><b>{properties.length}</b><small>in the portfolio</small></div>
        </div>

        {error ? <div className={styles.err} role="alert">{error}</div> : null}

        <div className={styles.panel}>
          <header>What needs you</header>
          {items.length === 0 ? <div className={styles.empty}><span>Nothing needs attention. Log what happens and it shows up here.</span></div> : (
            <ul className={styles.list}>
              {items.map((i) => (
                <li key={i.id} className={`${styles.item} ${styles[`sev_${i.sev}`]}`}>
                  <span className={styles.grow}>
                    <span className={styles.entryHead}><i className={`${styles.pill} ${styles[SEV[i.sev].cls]}`}><i />{SEV[i.sev].label}</i>
                      <a className={styles.rowlink} href={`/admin/properties/${i.propertyId}`}>{i.address}</a></span>
                    <span className={styles.entryText}>{i.title}</span>
                    <span className={styles.sub}>{i.sub}</span>
                  </span>
                  {i.action ? <button type="button" className={styles.btn} onClick={() => act(i)}>{ACTION[i.action][1]}</button> : <a className={styles.btn} href={`/admin/properties/${i.propertyId}`}>Open</a>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}
