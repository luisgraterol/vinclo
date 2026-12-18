'use client';

import { useState } from 'react';
import type { Owner, Property } from '@/lib/admin/model';
import { formatPhone } from '@/lib/admin/phone';
import styles from './Ops.module.css';

const MARKETS = { miami: { city: 'Miami', state: 'FL' }, nashville: { city: 'Nashville', state: 'TN' } } as const;
type Market = keyof typeof MARKETS;

const FIELD_ERRORS: Record<string, string> = {
  owner_name: 'Add the owner\'s first and last name.', owner_phone: 'The phone needs 10 digits (or a + country code).', owner_email: 'That email does not look right.',
  address: 'Add the street address.', city: 'Add the city.', state: 'Use the 2-letter state, e.g. FL.', zip: 'The ZIP code needs 5 digits.',
};

function Select({ id, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { id: string }) {
  return (
    <div className={styles.select}>
      <select id={id} name={id} className={styles.input} {...rest}>{children}</select>
    </div>
  );
}

type Edit = { property: Property; owner: Owner };

export default function NewPropertyForm({ owners, edit }: { owners: Owner[]; edit?: Edit }) {
  const [ownerId, setOwnerId] = useState('new'); // 'new' or an existing owner's id
  const existing = edit ? undefined : owners.find((o) => o.id === ownerId);
  const P = edit?.property;
  const O = edit?.owner;
  const show = (n?: number) => (n === undefined ? undefined : String(n));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [market, setMarket] = useState<Market>(P?.market ?? 'miami');
  const [city, setCity] = useState<string>(P?.city ?? MARKETS.miami.city);
  const [state, setState] = useState<string>(P?.state ?? MARKETS.miami.state);
  const [phone, setPhone] = useState(O?.phone ?? '');

  function pickMarket(m: Market) {
    setMarket(m);
    setCity(MARKETS[m].city);
    setState(MARKETS[m].state);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : undefined);
    setBusy(true);
    setError('');
    const ownerFields = { firstName: f.get('ownerFirstName'), lastName: f.get('ownerLastName'), email: f.get('ownerEmail') || undefined, phone: phone || undefined, lang: f.get('lang'), founder: f.get('founder') === 'on' };
    const property = {
          address: f.get('address'), unit: f.get('unit') || undefined, neighborhood: f.get('neighborhood') || undefined,
          city, state, zip: f.get('zip'), market,
          bedrooms: num('bedrooms'), bathrooms: num('bathrooms'), halfBaths: num('halfBaths'),
          approvalLimit: num('approvalLimit'), priceFloor: num('priceFloor'),
    };
    const res = await (edit
      ? fetch(`/api/admin/properties/${edit.property.id}/details`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ property, owner: ownerFields }) })
      : fetch('/api/admin/properties', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ owner: existing ? { id: existing.id } : { create: ownerFields }, express: f.get('express') === 'on', property }),
      })).catch(() => null);
    if (res?.ok) {
      const id = edit ? edit.property.id : (await res.json()).id;
      window.location.href = `/admin/properties/${id}`;
      return;
    }
    setBusy(false);
    const code = res?.status === 400 ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    setError(res?.status === 409 ? 'Someone else just changed this. Reload and try again.' : code ? (FIELD_ERRORS[code] ?? 'Check the required fields.') : 'Could not save. Try again.');
  }

  return (
    <>
      <div className={styles.top}><h1><a href="/admin/properties">Properties</a> / {P ? <><a href={`/admin/properties/${P.id}`}>{P.address}</a> / Edit</> : 'New'}</h1></div>
      <div className={styles.body}>
        <form className={`${styles.panel} ${styles.form}`} onSubmit={submit}>
          <div className={styles.section}>Property</div>
          <div className={styles.field}><label htmlFor="market">Market</label>
            <Select id="market" value={market} onChange={(e) => pickMarket(e.target.value as Market)}><option value="miami">Miami</option><option value="nashville">Nashville</option></Select></div>
          <div className={styles.field}><label htmlFor="neighborhood">Neighborhood (optional)</label><input id="neighborhood" name="neighborhood" defaultValue={P?.neighborhood} className={styles.input} maxLength={80} placeholder="Brickell" /></div>
          <div className={`${styles.field} ${styles.full}`}><label htmlFor="address">Street address</label><input id="address" name="address" defaultValue={P?.address} className={styles.input} required maxLength={200} autoComplete="off" /></div>
          <div className={styles.field}><label htmlFor="unit">Unit (optional)</label><input id="unit" name="unit" defaultValue={P?.unit} className={styles.input} maxLength={40} /></div>
          <div className={styles.field}><label htmlFor="city">City</label><input id="city" className={styles.input} required maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} /></div>
          <div className={styles.field}><label htmlFor="state">State</label><input id="state" className={styles.input} required maxLength={2} value={state} onChange={(e) => setState(e.target.value.toUpperCase())} pattern="[A-Za-z]{2}" /></div>
          <div className={styles.field}><label htmlFor="zip">ZIP code</label><input id="zip" name="zip" defaultValue={P?.zip} className={styles.input} required inputMode="numeric" pattern="\d{5}(-\d{4})?" maxLength={10} placeholder="33131" /></div>
          <div className={styles.field}><label htmlFor="bedrooms">Bedrooms</label><input id="bedrooms" name="bedrooms" defaultValue={show(P?.bedrooms)} type="number" min="0" max="20" step="1" inputMode="numeric" className={styles.input} placeholder="2" /></div>
          <div className={styles.field}><label htmlFor="bathrooms">Full bathrooms</label><input id="bathrooms" name="bathrooms" defaultValue={show(P?.bathrooms)} type="number" min="0" max="20" step="1" inputMode="numeric" className={styles.input} placeholder="2" /></div>
          <div className={styles.field}><label htmlFor="halfBaths">Half bathrooms</label><input id="halfBaths" name="halfBaths" defaultValue={show(P?.halfBaths)} type="number" min="0" max="10" step="1" inputMode="numeric" className={styles.input} placeholder="0" /></div>

          <div className={styles.section}>Owner</div>
          {edit ? <div className={`${styles.field} ${styles.full}`}><span className={styles.sub}>Shared by every property of this owner.</span></div> : (
          <div className={`${styles.field} ${styles.full}`}><label htmlFor="ownerPick">Owner</label>
            <Select id="ownerPick" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="new">New owner</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.name}{o.phone ? ` · ${o.phone}` : ''}</option>)}
            </Select></div>)}
          {existing ? (
            <div className={`${styles.field} ${styles.full}`}><span className={styles.sub}>{[existing.phone, existing.email, existing.lang === 'es' ? 'Spanish' : 'English', existing.founder ? 'Founding member' : ''].filter(Boolean).join(' · ') || 'No contact details'}</span></div>
          ) : (
            <>
              <div className={styles.field}><label htmlFor="ownerFirstName">First name</label><input id="ownerFirstName" name="ownerFirstName" defaultValue={O?.firstName} className={styles.input} required maxLength={60} autoComplete="off" /></div>
              <div className={styles.field}><label htmlFor="ownerLastName">Last name</label><input id="ownerLastName" name="ownerLastName" defaultValue={O?.lastName} className={styles.input} required maxLength={60} autoComplete="off" /></div>
              <div className={styles.field}><label htmlFor="ownerEmail">Email</label><input id="ownerEmail" name="ownerEmail" type="email" defaultValue={O?.email} className={styles.input} maxLength={200} /></div>
              <div className={styles.field}><label htmlFor="ownerPhone">Phone</label><input id="ownerPhone" type="tel" inputMode="tel" autoComplete="off" className={styles.input} value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="(305) 555-0123" /></div>
              <div className={styles.field}><label htmlFor="lang">Language</label>
                <Select id="lang" defaultValue={O?.lang ?? 'es'}><option value="es">Spanish</option><option value="en">English</option></Select></div>
              <div className={styles.field}><span className={styles.lab}>Status</span>
                <label className={styles.opt}><input type="checkbox" name="founder" defaultChecked={O?.founder} /><span><b>Founding member</b><span>Onboarding fee waived</span></span></label></div>
            </>
          )}

          <div className={styles.section}>Agreed settings</div>
          <div className={styles.field}><label htmlFor="approvalLimit">Approval limit (USD)</label><input id="approvalLimit" name="approvalLimit" defaultValue={show(P?.approvalLimit)} type="number" min="0" inputMode="decimal" className={styles.input} /></div>
          <div className={styles.field}><label htmlFor="priceFloor">Price floor (USD per night)</label><input id="priceFloor" name="priceFloor" defaultValue={show(P?.priceFloor)} type="number" min="0" inputMode="decimal" className={styles.input} /></div>

          {edit ? null : (<>
          <div className={styles.section}>Onboarding</div>
          <div className={`${styles.opts} ${styles.full}`}>
            <label className={styles.opt}><input type="checkbox" name="express" /><span><b>Express 48-hour track</b><span>Live in 48 hours, $743</span></span></label>
          </div></>)}

          <div className={styles.actions}>
            {error ? <span className={styles.err} role="alert">{error}</span> : null}
            <a className={styles.btn} href={P ? `/admin/properties/${P.id}` : '/admin/properties'}>Cancel</a>
            <button className={`${styles.btn} ${styles.primary}`} disabled={busy}>{busy ? 'Saving…' : edit ? 'Save changes' : 'Create property'}</button>
          </div>
        </form>
      </div>
    </>
  );
}
