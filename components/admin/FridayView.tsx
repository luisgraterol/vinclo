'use client';

import { fileNo, fileNumber, includedIn, ownerShort, propertyShort, shiftWeek, weekLabel, type FridayFile } from '@/lib/admin/friday';
import type { Owner, Property } from '@/lib/admin/model';
import type { Onboarding } from '@/lib/admin/onboarding';
import styles from './Ops.module.css';

const STATUS = { draft: 'Draft', ready: 'Ready to send', sent: 'Sent' } as const;

/** The week's Friday Files: one row per live property, with where each one stands. */
export default function FridayView({ properties, owners, onboardings, fridays, weekEnd, thisWeek, demo }: { properties: Property[]; owners: Owner[]; onboardings: Onboarding[]; fridays: FridayFile[]; weekEnd: string; thisWeek: string; demo: boolean }) {
  const live = new Map(onboardings.map((o) => [o.propertyId, o.milestones.live]));
  const rows = properties.filter((p) => includedIn(live.get(p.id), weekEnd));
  const byProp = new Map(fridays.map((f) => [f.propertyId, f]));
  const week = (w: string) => `/admin/friday?week=${w}`;
  return (
    <>
      <div className={styles.top}>
        <h1>Friday File <span className={styles.muted} style={{ fontWeight: 400 }}>{weekLabel(weekEnd)}</span></h1>
        <div className={styles.actions}>
          <a className={styles.btn} href={week(shiftWeek(weekEnd, -1))}>Previous week</a>
          {weekEnd !== thisWeek ? <a className={styles.btn} href={week(thisWeek)}>This week</a> : null}
          {weekEnd < thisWeek ? <a className={styles.btn} href={week(shiftWeek(weekEnd, 1))}>Next week</a> : null}
        </div>
      </div>
      <div className={styles.body}>
        <div className={styles.panel}>
          {rows.length === 0 ? <div className={styles.empty}>No property was live by the end of this week, so there is no file to send.</div> : (
            <div className={styles.list}>
              {rows.map((p) => {
                const f = byProp.get(p.id);
                const owner = owners.find((o) => o.id === p.ownerId);
                return (
                  <a key={p.id} className={styles.row} href={`/admin/friday/${p.id}?week=${weekEnd}`}>
                    <span className={styles.name}>{propertyShort(p)} <span className={styles.muted}>{owner ? ownerShort(owner) : ''}</span></span>
                    <span className={styles.muted}>File {fileNo(fileNumber(live.get(p.id) as string, weekEnd))}</span>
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
