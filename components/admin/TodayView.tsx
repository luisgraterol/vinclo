'use client';

import { useMemo, useState } from 'react';
import { todayItems, type Entry, type TodayItem } from '@/lib/admin/entries';
import { changeEntry } from '@/lib/admin/entryClient';
import { hasFilter, propertyMatches, type TodayFilter } from '@/lib/admin/filter';
import { markRoutine } from '@/lib/admin/routineClient';
import { routinesFor, type RoutineItem } from '@/lib/admin/routines';
import type { Owner, Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import QuickLog from './QuickLog';
import RoutinesPanel from './RoutinesPanel';
import styles from './Ops.module.css';

const SEV = { crit: { cls: 'crit', label: 'Urgent' }, warn: { cls: 'warn', label: 'Soon' }, info: { cls: 'run', label: 'On track' } } as const;
const ACTION = { claim: ['claim', 'Claim opened'], resolve: ['resolve', 'Mark done'] } as const;

export default function TodayView({ properties, owners, onboardings, initial, today, demo, routineDone, initialFilter }: { properties: Property[]; owners: Owner[]; onboardings: Onboarding[]; initial: Entry[]; today: string; demo: boolean; routineDone: string[]; initialFilter: TodayFilter }) {
  const [entries, setEntries] = useState(initial);
  const [error, setError] = useState('');
  const [logging, setLogging] = useState(false);
  const [filter, setFilter] = useState(initialFilter);
  const [done, setDone] = useState(() => new Set(routineDone));
  const now = useMemo(() => new Date(), []);

  // Everything below works on the properties that match the filter.
  const visible = useMemo(() => properties.filter((p) => propertyMatches(p, filter)), [properties, filter]);
  const ids = useMemo(() => new Set(visible.map((p) => p.id)), [visible]);
  const vEntries = useMemo(() => entries.filter((e) => ids.has(e.propertyId)), [entries, ids]);
  const vOnboardings = useMemo(() => onboardings.filter((o) => ids.has(o.propertyId)), [onboardings, ids]);
  const items = useMemo(() => todayItems({ entries: vEntries, properties: visible, onboardings: vOnboardings, today, now }), [vEntries, visible, vOnboardings, today, now]);
  const routines = useMemo(() => {
    const live = Object.fromEntries(vOnboardings.filter((o) => o.milestones.live).map((o) => [o.propertyId, o.milestones.live as string]));
    // Routines that cover the whole portfolio do not belong to any one property, owner or market.
    return routinesFor({ today, live, done }).filter((i) => !hasFilter(filter) || i.propertyId);
  }, [vOnboardings, today, done, filter]);

  function change(next: TodayFilter) {
    const clean: TodayFilter = { ...next };
    // Keep the three filters coherent: a choice that no longer fits the others is dropped.
    const p = properties.find((x) => x.id === clean.property);
    if (p && ((clean.market && p.market !== clean.market) || (clean.owner && p.ownerId !== clean.owner))) delete clean.property;
    setFilter(clean);
    const q = new URLSearchParams(Object.entries(clean).filter(([, v]) => v) as [string, string][]).toString();
    window.history.replaceState(null, '', q ? `?${q}` : window.location.pathname);
  }
  const ownerOptions = useMemo(() => owners.filter((o) => properties.some((p) => p.ownerId === o.id && (!filter.market || p.market === filter.market))), [owners, properties, filter.market]);
  const propertyOptions = useMemo(() => properties.filter((p) => propertyMatches(p, { market: filter.market, owner: filter.owner })), [properties, filter.market, filter.owner]);

  async function toggleRoutine(i: RoutineItem, value: boolean) {
    setError('');
    const flip = (v: boolean) => setDone((d) => { const n = new Set(d); if (v) n.add(i.id); else n.delete(i.id); return n; });
    flip(value);
    try { await markRoutine(demo, i, value); } catch (err) { flip(!value); setError(err instanceof Error ? err.message : 'Could not save.'); }
  }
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

        <div className={styles.filters} role="group" aria-label="Filter Today">
          <div className={styles.field}><label htmlFor="f-market">Market</label>
            <div className={styles.select}><select id="f-market" className={styles.input} value={filter.market ?? ''} onChange={(e) => change({ ...filter, market: (e.target.value || undefined) as TodayFilter['market'] })}>
              <option value="">All markets</option><option value="miami">Miami</option><option value="nashville">Nashville</option></select></div></div>
          <div className={styles.field}><label htmlFor="f-owner">Owner</label>
            <div className={styles.select}><select id="f-owner" className={styles.input} value={filter.owner ?? ''} onChange={(e) => change({ ...filter, owner: e.target.value || undefined })}>
              <option value="">All owners</option>{ownerOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div></div>
          <div className={styles.field}><label htmlFor="f-property">Property</label>
            <div className={styles.select}><select id="f-property" className={styles.input} value={filter.property ?? ''} onChange={(e) => change({ ...filter, property: e.target.value || undefined })}>
              <option value="">All properties</option>{propertyOptions.map((p) => <option key={p.id} value={p.id}>{p.address}{p.unit ? `, ${p.unit}` : ''}</option>)}</select></div></div>
          {hasFilter(filter) ? <button type="button" className={styles.btn} onClick={() => change({})}>Clear filters</button> : null}
        </div>

        <div className={styles.tiles}>
          <div className={styles.tile}><span>Urgent</span><b className={count('crit') ? styles.crit : undefined}>{count('crit')}</b><small>need action now</small></div>
          <div className={styles.tile}><span>Soon</span><b className={count('warn') ? styles.warn : undefined}>{count('warn')}</b><small>this week</small></div>
          <div className={styles.tile}><span>On track</span><b>{count('info')}</b><small>nothing to do yet</small></div>
          <div className={styles.tile}><span>Properties</span><b>{visible.length}</b><small>{hasFilter(filter) ? 'match the filter' : 'in the portfolio'}</small></div>
        </div>

        {error ? <div className={styles.err} role="alert">{error}</div> : null}

        <div className={styles.panel}>
          <header>What needs you</header>
          {items.length === 0 ? <div className={styles.empty}><span>{hasFilter(filter) ? 'Nothing needs attention for this filter.' : 'Nothing needs attention. Log what happens and it shows up here.'}</span></div> : (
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

        <RoutinesPanel items={routines} properties={properties} filtered={hasFilter(filter)} onToggle={toggleRoutine} />
      </div>
    </>
  );
}
