'use client';

import { propertyShort } from '@/lib/admin/friday';
import type { Owner, Property } from '@/lib/admin/model';
import { includedInMonth, monthLabel, shiftMonth, type MonthlyFile } from '@/lib/admin/monthly';
import type { Onboarding } from '@/lib/admin/onboarding';
import styles from './Ops.module.css';

const STATUS = { draft: 'Draft', ready: 'Ready to send', sent: 'Sent' } as const;

/** The month's Monthly Owner Reports: one row per property that was live, with where each one stands. */
export default function MonthlyView({ properties, owners, onboardings, files, month, thisMonth, demo }: { properties: Property[]; owners: Owner[]; onboardings: Onboarding[]; files: MonthlyFile[]; month: string; thisMonth: string; demo: boolean }) {
  const live = new Map(onboardings.map((o) => [o.propertyId, o.milestones.live]));
  const rows = properties.filter((p) => includedInMonth(live.get(p.id), month));
  const byProp = new Map(files.map((f) => [f.propertyId, f]));
  const go = (m: string) => `/admin/monthly?month=${m}`;
  return (
    <>
      <div className={styles.top}>
        <h1>Monthly report <span className={styles.muted} style={{ fontWeight: 400 }}>{monthLabel(month, 'en')}, due by the 10th</span></h1>
        <div className={styles.actions}>
          <a className={styles.btn} href={go(shiftMonth(month, -1))}>Previous month</a>
          {month !== thisMonth ? <a className={styles.btn} href={go(thisMonth)}>This report</a> : null}
          {month < thisMonth ? <a className={styles.btn} href={go(shiftMonth(month, 1))}>Next month</a> : null}
        </div>
      </div>
      <div className={styles.body}>
        <div className={styles.panel}>
          {rows.length === 0 ? <div className={styles.empty}>No property was live by the end of this month, so there is no report to send.</div> : (
            <div className={styles.list}>
              {rows.map((p) => {
                const f = byProp.get(p.id);
                const owner = owners.find((o) => o.id === p.ownerId);
                return (
                  <a key={p.id} className={styles.row} href={`/admin/monthly/${p.id}?month=${month}`}>
                    <span className={styles.name}>{propertyShort(p)} <span className={styles.muted}>{owner ? `${owner.firstName} ${owner.lastName}` : ''}</span></span>
                    <span className={styles.muted}>{(f?.lang ?? owner?.lang ?? 'en').toUpperCase()}</span>
                    <span className={f?.status === 'sent' ? `${styles.chip} ${styles.ok}` : styles.chip}>{f ? STATUS[f.status] : 'Not started'}</span>
                  </a>
                );
              })}
            </div>
          )}
        </div>
        {demo ? <p className={styles.muted}>Demo mode: drafts and the PDF work, nothing is saved.</p> : null}
      </div>
    </>
  );
}
