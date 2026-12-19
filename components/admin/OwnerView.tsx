import { MARKETS, bedBathLine, type Owner, type Property } from '@/lib/admin/model';
import { clock, nextStep, type Onboarding } from '@/lib/admin/onboarding';
import { phoneDigits } from '@/lib/admin/phone';
import { stageOf, unitTypeOf } from '@/lib/admin/propertyFilter';
import { clockPill } from './propertyUi';
import styles from './Ops.module.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const since = (iso: string) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '');

/** One owner: who they are, how to reach them, and their properties. Each property links to its page and comes back here. */
export default function OwnerView({ owner, properties, onboardings, today, demo }: { owner: Owner; properties: Property[]; onboardings: Onboarding[]; today: string; demo?: boolean }) {
  const byId = new Map(onboardings.map((o) => [o.propertyId, o]));
  const rows = properties.flatMap((p) => { const ob = byId.get(p.id); return ob ? [{ p, ob }] : []; });
  const live = rows.filter((r) => stageOf(r.ob) === 'live').length;
  const phone = phoneDigits(owner.phone);
  return (
    <>
      <div className={styles.top}>
        <h1><a href="/admin/owners">Owners</a> / <span>{owner.name}</span></h1>
        {owner.founder ? <span className={styles.chip}>Founding member</span> : null}
      </div>
      <div className={styles.body}>
        <div className={styles.tiles}>
          <div className={styles.tile}><span>Properties</span><b>{rows.length}</b><small>{rows.length ? 'under management' : 'none yet'}</small></div>
          <div className={styles.tile}><span>Live</span><b className={live ? styles.ok : undefined}>{live}</b><small>operating</small></div>
          <div className={styles.tile}><span>Onboarding</span><b>{rows.length - live}</b><small>in progress</small></div>
          <div className={styles.tile}><span>Language</span><b>{owner.lang === 'es' ? 'Spanish' : 'English'}</b><small>{owner.createdAt ? `Owner since ${since(owner.createdAt)}` : ''}</small></div>
        </div>

        <div className={styles.panel}>
          <header>Contact</header>
          <div className={styles.pad}>
            <div className={styles.contact} style={{ fontSize: 14, gap: '6px 16px' }}>
              {phone ? <><a href={`tel:+${phone}`}>{owner.phone}</a><a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer">WhatsApp</a></> : owner.phone ? <span>{owner.phone}</span> : null}
              {owner.email ? <a href={`mailto:${owner.email}`}>{owner.email}</a> : null}
              {!owner.phone && !owner.email ? <span className={styles.muted}>No contact details yet</span> : null}
            </div>
          </div>
        </div>

        <div className={styles.panel}>
          <header>Properties <span className={styles.muted} style={{ fontWeight: 400 }}>{rows.length}</span></header>
          {rows.length === 0 ? <div className={styles.empty}>No properties yet.</div> : (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead><tr><th>Property</th><th>Stage</th><th className={styles['hide-sm']}>Next step</th></tr></thead>
                <tbody>
                  {rows.map(({ p, ob }) => {
                    const c = clock(ob, today);
                    const pill = clockPill(c);
                    const next = nextStep(ob);
                    return (
                      <tr key={p.id}>
                        <td>
                          <a className={styles.rowlink} href={`/admin/properties/${p.id}?from=${owner.id}`}>{p.address}{p.unit ? `, ${p.unit}` : ''}</a>
                          <div className={styles.sub}>{[p.neighborhood, p.city].filter(Boolean).join(', ')} · {MARKETS[p.market].city} · {unitTypeOf(p)}{p.bathrooms !== undefined ? ` · ${bedBathLine({ bathrooms: p.bathrooms, halfBaths: p.halfBaths })}` : ''}</div>
                        </td>
                        <td><span className={`${styles.pill} ${styles[pill.cls]}`}><i />{stageOf(ob) === 'live' ? `Live since ${ob.milestones.live}` : pill.label}</span></td>
                        <td className={styles['hide-sm']}>{next ? next.item.text : <span className={styles.muted}>{stageOf(ob) === 'live' ? 'Operating' : 'Onboarding closed'}</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {demo ? <p className={styles.muted}>Demo mode: sample data.</p> : null}
      </div>
    </>
  );
}
