import { bedBathLine, type Owner, type Property } from '@/lib/admin/model';
import { clock, nextStep, progress, type Onboarding } from '@/lib/admin/onboarding';
import { clockPill } from './propertyUi';
import styles from './Ops.module.css';

export default function PropertiesView({ properties, owners, onboardings, today, demo }: { properties: Property[]; owners: Owner[]; onboardings: Onboarding[]; today: string; demo?: boolean }) {
  const ownerById = new Map(owners.map((o) => [o.id, o]));
  const onboardingById = new Map(onboardings.map((o) => [o.propertyId, o]));
  return (
    <>
      <div className={styles.top}>
        <h1>Properties</h1>
        {demo ? null : <a className={`${styles.btn} ${styles.primary}`} href="/admin/properties/new">New property</a>}
      </div>
      <div className={styles.body}>
        <div className={styles.panel}>
          {properties.length === 0 ? (
            <div className={styles.empty}>
              <span>No properties yet. Add one when an owner signs, and the 14-day clock starts from there.</span>
              <a className={`${styles.btn} ${styles.primary}`} href="/admin/properties/new">New property</a>
            </div>
          ) : (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead>
                  <tr><th>Property</th><th>Clock</th><th className={styles["hide-sm"]}>Launch by</th><th>Next step</th></tr>
                </thead>
                <tbody>
                  {properties.map((p) => {
                    const ob = onboardingById.get(p.id);
                    const owner = ownerById.get(p.ownerId);
                    if (!ob) return null;
                    const c = clock(ob, today);
                    const pill = clockPill(c);
                    const next = nextStep(ob);
                    const pr = progress(ob);
                    return (
                      <tr key={p.id}>
                        <td>
                          <a className={styles.rowlink} href={`/admin/properties/${p.id}`}>{p.address}{p.unit ? `, ${p.unit}` : ''}</a>
                          <div className={styles.sub}>{[p.neighborhood, p.city].filter(Boolean).join(', ')} · {owner?.name ?? 'Unknown owner'}{owner?.founder ? ' · Founding member' : ''}{bedBathLine(p) ? ` · ${bedBathLine(p)}` : ''}</div>
                        </td>
                        <td>
                          <span className={`${styles.pill} ${styles[pill.cls]}`}><i />{pill.label}</span>
                          {c.paused > 0 && !c.finished ? <div className={styles.sub}>{c.paused} days paused</div> : null}
                        </td>
                        <td className={`${styles["hide-sm"]} ${styles.num}`}>{c.finished ? '·' : (c.deadline ?? 'Day 0 not set')}</td>
                        <td>
                          {next ? (<>{next.item.text}<div className={styles.sub}>Phase {next.phase.n} · {pr.done} of {pr.total} done</div></>) : <span className={styles.muted}>Onboarding closed</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
