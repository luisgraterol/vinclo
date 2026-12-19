'use client';

import { useMemo, useState } from 'react';
import { MARKETS, type Market, type Owner, type Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import { NO_OWNER_FILTERS, filterOwners, isFilteringOwners, ownerRows, type OwnerFilters } from '@/lib/admin/ownerFilter';
import styles from './Ops.module.css';

/** Every owner with how many properties they have and where those stand. Search and filters narrow the list. */
export default function OwnersView({ owners, properties, onboardings }: { owners: Owner[]; properties: Property[]; onboardings: Onboarding[] }) {
  const [f, setF] = useState<OwnerFilters>(NO_OWNER_FILTERS);
  const set = (patch: Partial<OwnerFilters>) => setF((cur) => ({ ...cur, ...patch }));
  const all = useMemo(() => ownerRows(owners, properties, onboardings), [owners, properties, onboardings]);
  const shown = useMemo(() => filterOwners(all, f), [all, f]);
  const markets = useMemo(() => [...new Set(properties.map((p) => p.market))] as Market[], [properties]);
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
        <h1>Owners <span className={styles.muted} style={{ fontWeight: 400 }}>{all.length} {all.length === 1 ? 'owner' : 'owners'}</span></h1>
      </div>
      <div className={styles.body}>
        {all.length === 0 ? (
          <div className={styles.panel}><div className={styles.empty}><span>No owners yet. They are added together with their first property.</span><a className={`${styles.btn} ${styles.primary}`} href="/admin/properties/new">New property</a></div></div>
        ) : (
          <>
            <div className={`${styles.filters} ${styles.ownerFilters}`} role="search">
              <input type="search" className={`${styles.input} ${styles.search}`} placeholder="Search name, email, phone, property" aria-label="Search owners" value={f.q} onChange={(e) => set({ q: e.target.value })} />
              {sel('All markets', f.market, (v) => set({ market: v as Market | '' }), markets.map((m) => ({ value: m, label: MARKETS[m].city })))}
              {sel('Any language', f.lang, (v) => set({ lang: v as OwnerFilters['lang'] }), [{ value: 'en', label: 'English' }, { value: 'es', label: 'Spanish' }])}
              {sel('Founding or not', f.founder, (v) => set({ founder: v as OwnerFilters['founder'] }), [{ value: 'yes', label: 'Founding members' }, { value: 'no', label: 'Not founding' }])}
              {isFilteringOwners(f) ? <button type="button" className={styles.btn} onClick={() => setF(NO_OWNER_FILTERS)}>Clear</button> : null}
            </div>
            <div className={styles.muted} aria-live="polite">{isFilteringOwners(f) ? `${shown.length} of ${all.length} owners` : `${all.length} owners`}</div>
            {shown.length === 0 ? <div className={styles.panel}><div className={styles.empty}><span>No owner matches these filters.</span><button type="button" className={styles.btn} onClick={() => setF(NO_OWNER_FILTERS)}>Clear filters</button></div></div> : (
              <div className={styles.panel}>
                <div className={styles.scroll}>
                  <table className={styles.table}>
                    <thead><tr><th>Owner</th><th>Properties</th><th className={styles['hide-sm']}>Markets</th><th className={styles['hide-sm']}>Language</th></tr></thead>
                    <tbody>
                      {shown.map(({ owner, properties: mine, live, onboarding }) => (
                        <tr key={owner.id}>
                          <td>
                            <a className={styles.rowlink} href={`/admin/owners/${owner.id}`}>{owner.name}</a>
                            <div className={styles.sub}>{[owner.founder ? 'Founding member' : '', owner.email, owner.phone].filter(Boolean).join(' · ') || 'No contact details'}</div>
                          </td>
                          <td>
                            {mine.length === 0 ? <span className={styles.muted}>None yet</span> : <>{mine.length} {mine.length === 1 ? 'property' : 'properties'}<div className={styles.sub}>{[live ? `${live} live` : '', onboarding ? `${onboarding} onboarding` : ''].filter(Boolean).join(' · ')}</div></>}
                          </td>
                          <td className={styles['hide-sm']}>{[...new Set(mine.map((p) => MARKETS[p.market].city))].join(', ') || '·'}</td>
                          <td className={styles['hide-sm']}>{owner.lang === 'es' ? 'Spanish' : 'English'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
