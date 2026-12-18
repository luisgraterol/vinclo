import { clock, nextStep, progress, type Property } from '@/lib/admin/onboarding';
import { clockPill } from './propertyUi';
import styles from './Ops.module.css';

export default function PropertiesView({ properties, today }: { properties: Property[]; today: string }) {
  return (
    <>
      <div className={styles.top}>
        <h1>Properties</h1>
        <a className={`${styles.btn} ${styles.primary}`} href="/admin/properties/new">New property</a>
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
                    const c = clock(p, today);
                    const pill = clockPill(c, p.status);
                    const next = nextStep(p);
                    const pr = progress(p);
                    return (
                      <tr key={p.id}>
                        <td>
                          <a className={styles.rowlink} href={`/admin/properties/${p.id}`}>{p.address}{p.unit ? `, ${p.unit}` : ''}</a>
                          <div className={styles.sub}>{[p.neighborhood, p.city ?? (p.market === 'miami' ? 'Miami' : 'Nashville')].filter(Boolean).join(', ')} · {p.ownerName}{p.founder ? ' · Founder' : ''}</div>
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
