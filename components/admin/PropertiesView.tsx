'use client';

import { useMemo, useState } from 'react';
import { MARKETS, bedBathLine, type Market, type Owner, type Property } from '@/lib/admin/model';
import { clock, nextStep, progress, type Onboarding } from '@/lib/admin/onboarding';
import { NO_FILTERS, STAGES, UNIT_TYPES, filterRows, isFiltering, stageOf, unitTypeOf, type Filters, type Row, type Stage } from '@/lib/admin/propertyFilter';
import { clockPill } from './propertyUi';
import styles from './Ops.module.css';

const ORDER: Stage[] = ['onboarding', 'waiting', 'live'];
const GROUP_TITLE: Record<Stage, string> = { onboarding: 'Onboarding', waiting: 'Signed, clock not started', live: 'Live and operating' };

export default function PropertiesView({ properties, owners, onboardings, today, demo }: { properties: Property[]; owners: Owner[]; onboardings: Onboarding[]; today: string; demo?: boolean }) {
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const set = (patch: Partial<Filters>) => setF((cur) => ({ ...cur, ...patch }));
  const ownerById = useMemo(() => new Map(owners.map((o) => [o.id, o])), [owners]);
  const all: Row[] = useMemo(() => {
    const byId = new Map(onboardings.map((o) => [o.propertyId, o]));
    return properties.flatMap((property) => { const onboarding = byId.get(property.id); return onboarding ? [{ property, owner: ownerById.get(property.ownerId), onboarding }] : []; });
  }, [properties, onboardings, ownerById]);
  const shown = useMemo(() => filterRows(all, f), [all, f]);
  const counts = useMemo(() => Object.fromEntries(ORDER.map((st) => [st, all.filter((r) => stageOf(r.onboarding) === st).length])) as Record<Stage, number>, [all]);
  const ownersWithProps = useMemo(() => owners.filter((o) => properties.some((p) => p.ownerId === o.id)).sort((a, b) => a.name.localeCompare(b.name)), [owners, properties]);
  const markets = useMemo(() => [...new Set(properties.map((p) => p.market))] as Market[], [properties]);
  const groups = ORDER.map((st) => {
    const rows = shown.filter((r) => stageOf(r.onboarding) === st);
    // closest to the 14-day deadline first; live ones, newest go-live first
    rows.sort((a, b) => st === 'live' ? (b.onboarding.milestones.live ?? '').localeCompare(a.onboarding.milestones.live ?? '') : (clock(a.onboarding, today).deadline ?? '9').localeCompare(clock(b.onboarding, today).deadline ?? '9'));
    return { st, rows };
  }).filter((g) => g.rows.length);
  const sel = (label: string, value: string, onChange: (v: string) => void, options: { value: string; label: string }[]) => (
    <div className={styles.select}>
      <select className={styles.input} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{label}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
  return (
    <>
      <div className={styles.top}>
        <h1>Properties <span className={styles.muted} style={{ fontWeight: 400 }}>{counts.onboarding + counts.waiting} onboarding · {counts.live} live</span></h1>
        {demo ? null : <a className={`${styles.btn} ${styles.primary}`} href="/admin/properties/new">New property</a>}
      </div>
      <div className={styles.body}>
        {all.length === 0 ? (
          <div className={styles.panel}><div className={styles.empty}>
            <span>No properties yet. Add one when an owner signs, and the 14-day clock starts from there.</span>
            <a className={`${styles.btn} ${styles.primary}`} href="/admin/properties/new">New property</a>
          </div></div>
        ) : (
          <>
            <div className={styles.filters} role="search">
              <input type="search" className={`${styles.input} ${styles.search}`} placeholder="Search address, area, owner" aria-label="Search properties" value={f.q} onChange={(e) => set({ q: e.target.value })} />
              {sel('All stages', f.stage, (v) => set({ stage: v as Stage | '' }), STAGES.map((x) => ({ value: x.key, label: `${x.label} (${counts[x.key]})` })))}
              {sel('All markets', f.market, (v) => set({ market: v as Market | '' }), markets.map((m) => ({ value: m, label: MARKETS[m].city })))}
              {sel('All owners', f.owner, (v) => set({ owner: v }), ownersWithProps.map((o) => ({ value: o.id, label: o.name })))}
              {sel('All unit types', f.unit, (v) => set({ unit: v }), UNIT_TYPES.map((u) => ({ value: u, label: u })))}
              {isFiltering(f) ? <button type="button" className={styles.btn} onClick={() => setF(NO_FILTERS)}>Clear</button> : null}
            </div>
            <div className={styles.muted} aria-live="polite">{isFiltering(f) ? `${shown.length} of ${all.length} properties` : `${all.length} properties`}</div>
            {groups.length === 0 ? <div className={styles.panel}><div className={styles.empty}><span>No property matches these filters.</span><button type="button" className={styles.btn} onClick={() => setF(NO_FILTERS)}>Clear filters</button></div></div> : groups.map(({ st, rows }) => (
              <div key={st} className={styles.panel}>
                <header><span className={styles.stageHead}><span className={`${styles.stageDot} ${styles[`stage_${st}`]}`} aria-hidden="true" />{GROUP_TITLE[st]}</span><span className={styles.muted} style={{ fontWeight: 400 }}>{rows.length}</span></header>
                <div className={styles.scroll}>
                  <table className={styles.table}>
                    <thead>
                      <tr><th>Property</th><th>{st === 'live' ? 'Onboarding' : 'Clock'}</th><th className={styles['hide-sm']}>{st === 'live' ? 'Live since' : 'Launch by'}</th><th>{st === 'live' ? 'Status' : 'Next step'}</th></tr>
                    </thead>
                    <tbody>
                      {rows.map(({ property: p, owner, onboarding: ob }) => {
                        const c = clock(ob, today);
                        const pill = clockPill(c);
                        const next = nextStep(ob);
                        const pr = progress(ob);
                        return (
                          <tr key={p.id}>
                            <td>
                              <a className={styles.rowlink} href={`/admin/properties/${p.id}`}>{p.address}{p.unit ? `, ${p.unit}` : ''}</a>
                              <div className={styles.sub}>{[p.neighborhood, p.city].filter(Boolean).join(', ')} · {owner?.name ?? 'Unknown owner'}{owner?.founder ? ' · Founding member' : ''}</div>
                              <div className={styles.sub}>{MARKETS[p.market].city} · {unitTypeOf(p)}{p.bathrooms !== undefined ? ` · ${bedBathLine({ bathrooms: p.bathrooms, halfBaths: p.halfBaths })}` : ''}</div>
                            </td>
                            <td>
                              <span className={`${styles.pill} ${styles[pill.cls]}`}><i />{pill.label}</span>
                              {c.paused > 0 && !c.finished ? <div className={styles.sub}>{c.paused} days paused</div> : null}
                            </td>
                            <td className={`${styles['hide-sm']} ${styles.num}`}>{st === 'live' ? ob.milestones.live : (c.deadline ?? 'Day 0 not set')}</td>
                            <td>
                              {st === 'live' ? (next ? <>Wrapping up onboarding<div className={styles.sub}>{next.item.text}</div></> : <span className={styles.muted}>Operating</span>) : next ? (<>{next.item.text}<div className={styles.sub}>Phase {next.phase.n} · {pr.done} of {pr.total} done</div></>) : <span className={styles.muted}>Onboarding closed</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </>
  );
}
