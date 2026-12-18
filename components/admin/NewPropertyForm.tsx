'use client';

import { useState } from 'react';
import { formatPhone } from '@/lib/admin/phone';
import styles from './Ops.module.css';

const MARKETS = { miami: { city: 'Miami', state: 'FL' }, nashville: { city: 'Nashville', state: 'TN' } } as const;
type Market = keyof typeof MARKETS;

function Select({ id, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { id: string }) {
  return (
    <div className={styles.select}>
      <select id={id} name={id} className={styles.input} {...rest}>{children}</select>
    </div>
  );
}

export default function NewPropertyForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [market, setMarket] = useState<Market>('miami');
  const [city, setCity] = useState<string>(MARKETS.miami.city);
  const [state, setState] = useState<string>(MARKETS.miami.state);
  const [phone, setPhone] = useState('');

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
    const res = await fetch('/api/admin/properties', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        address: f.get('address'), unit: f.get('unit') || undefined, neighborhood: f.get('neighborhood') || undefined,
        city, state, zip: f.get('zip'), market,
        bedrooms: num('bedrooms'), bathrooms: num('bathrooms'),
        ownerFirstName: f.get('ownerFirstName'), ownerLastName: f.get('ownerLastName'), ownerEmail: f.get('ownerEmail') || undefined, ownerPhone: phone || undefined,
        lang: f.get('lang'), founder: f.get('founder') === 'on', express: f.get('express') === 'on',
        approvalLimit: num('approvalLimit'), priceFloor: num('priceFloor'),
      }),
    }).catch(() => null);
    if (res?.ok) {
      const { id } = await res.json();
      window.location.href = `/admin/properties/${id}`;
      return;
    }
    setBusy(false);
    setError(res?.status === 400 ? 'Check the required fields: the ZIP code (5 digits) and the phone number (10 digits).' : 'Could not save. Try again.');
  }

  return (
    <>
      <div className={styles.top}><h1><a href="/admin/properties">Properties</a> / New</h1></div>
      <div className={styles.body}>
        <form className={`${styles.panel} ${styles.form}`} onSubmit={submit}>
          <div className={styles.section}>Property</div>
          <div className={styles.field}><label htmlFor="market">Market</label>
            <Select id="market" value={market} onChange={(e) => pickMarket(e.target.value as Market)}><option value="miami">Miami</option><option value="nashville">Nashville</option></Select></div>
          <div className={styles.field}><label htmlFor="neighborhood">Neighborhood (optional)</label><input id="neighborhood" name="neighborhood" className={styles.input} maxLength={80} placeholder="Brickell" /></div>
          <div className={`${styles.field} ${styles.full}`}><label htmlFor="address">Street address</label><input id="address" name="address" className={styles.input} required maxLength={200} autoComplete="off" /></div>
          <div className={styles.field}><label htmlFor="unit">Unit (optional)</label><input id="unit" name="unit" className={styles.input} maxLength={40} /></div>
          <div className={styles.field}><label htmlFor="city">City</label><input id="city" className={styles.input} required maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} /></div>
          <div className={styles.field}><label htmlFor="state">State</label><input id="state" className={styles.input} required maxLength={2} value={state} onChange={(e) => setState(e.target.value.toUpperCase())} pattern="[A-Za-z]{2}" /></div>
          <div className={styles.field}><label htmlFor="zip">ZIP code</label><input id="zip" name="zip" className={styles.input} required inputMode="numeric" pattern="\d{5}(-\d{4})?" maxLength={10} placeholder="33131" /></div>
          <div className={styles.field}><label htmlFor="bedrooms">Bedrooms</label><input id="bedrooms" name="bedrooms" type="number" min="0" max="20" step="1" inputMode="numeric" className={styles.input} placeholder="2" /></div>
          <div className={styles.field}><label htmlFor="bathrooms">Bathrooms</label><input id="bathrooms" name="bathrooms" type="number" min="0" max="20" step="0.5" inputMode="decimal" className={styles.input} placeholder="2" /></div>

          <div className={styles.section}>Owner</div>
          <div className={styles.field}><label htmlFor="ownerFirstName">First name</label><input id="ownerFirstName" name="ownerFirstName" className={styles.input} required maxLength={60} autoComplete="off" /></div>
          <div className={styles.field}><label htmlFor="ownerLastName">Last name</label><input id="ownerLastName" name="ownerLastName" className={styles.input} required maxLength={60} autoComplete="off" /></div>
          <div className={styles.field}><label htmlFor="ownerEmail">Email</label><input id="ownerEmail" name="ownerEmail" type="email" className={styles.input} maxLength={200} /></div>
          <div className={styles.field}><label htmlFor="ownerPhone">Phone</label><input id="ownerPhone" type="tel" inputMode="tel" autoComplete="off" className={styles.input} value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="(305) 555-0123" /></div>
          <div className={styles.field}><label htmlFor="lang">Language</label>
            <Select id="lang" defaultValue="es"><option value="es">Spanish</option><option value="en">English</option></Select></div>

          <div className={styles.section}>Agreed settings</div>
          <div className={styles.field}><label htmlFor="approvalLimit">Approval limit (USD)</label><input id="approvalLimit" name="approvalLimit" type="number" min="0" inputMode="decimal" className={styles.input} /></div>
          <div className={styles.field}><label htmlFor="priceFloor">Price floor (USD per night)</label><input id="priceFloor" name="priceFloor" type="number" min="0" inputMode="decimal" className={styles.input} /></div>

          <div className={styles.section}>Terms</div>
          <div className={`${styles.opts} ${styles.full}`}>
            <label className={styles.opt}><input type="checkbox" name="founder" /><span><b>Founding member</b><span>Onboarding fee waived</span></span></label>
            <label className={styles.opt}><input type="checkbox" name="express" /><span><b>Express 48-hour track</b><span>Live in 48 hours, $743</span></span></label>
          </div>

          <div className={styles.actions}>
            <button className={`${styles.btn} ${styles.primary}`} disabled={busy}>{busy ? 'Saving…' : 'Create property'}</button>
            <a className={styles.btn} href="/admin/properties">Cancel</a>
            {error ? <span className={styles.err} role="alert">{error}</span> : null}
          </div>
        </form>
      </div>
    </>
  );
}
