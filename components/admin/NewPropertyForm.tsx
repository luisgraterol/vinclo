'use client';

import { useState } from 'react';
import styles from './Ops.module.css';

export default function NewPropertyForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
        address: f.get('address'), unit: f.get('unit') || undefined, market: f.get('market'),
        ownerName: f.get('ownerName'), ownerEmail: f.get('ownerEmail') || undefined, ownerPhone: f.get('ownerPhone') || undefined,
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
    setError(res?.status === 400 ? 'Check the required fields.' : 'Could not save. Try again.');
  }

  return (
    <>
      <div className={styles.top}><h1><a href="/admin/properties">Properties</a> / New</h1></div>
      <div className={styles.body}>
        <form className={`${styles.panel} ${styles.form}`} onSubmit={submit}>
          <div className={`${styles.field} ${styles.full}`}><label htmlFor="address">Address</label><input id="address" name="address" className={styles.input} required maxLength={200} /></div>
          <div className={styles.field}><label htmlFor="unit">Unit</label><input id="unit" name="unit" className={styles.input} maxLength={40} /></div>
          <div className={styles.field}><label htmlFor="market">Market</label><select id="market" name="market" className={`${styles.input}`} defaultValue="miami"><option value="miami">Miami</option><option value="nashville">Nashville</option></select></div>
          <div className={styles.field}><label htmlFor="ownerName">Owner name</label><input id="ownerName" name="ownerName" className={styles.input} required maxLength={120} /></div>
          <div className={styles.field}><label htmlFor="lang">Owner language</label><select id="lang" name="lang" className={styles.input} defaultValue="es"><option value="es">Spanish</option><option value="en">English</option></select></div>
          <div className={styles.field}><label htmlFor="ownerEmail">Owner email</label><input id="ownerEmail" name="ownerEmail" type="email" className={styles.input} maxLength={200} /></div>
          <div className={styles.field}><label htmlFor="ownerPhone">Owner phone</label><input id="ownerPhone" name="ownerPhone" type="tel" className={styles.input} maxLength={40} /></div>
          <div className={styles.field}><label htmlFor="approvalLimit">Approval limit (USD)</label><input id="approvalLimit" name="approvalLimit" type="number" min="0" inputMode="decimal" className={styles.input} /></div>
          <div className={styles.field}><label htmlFor="priceFloor">Price floor (USD per night)</label><input id="priceFloor" name="priceFloor" type="number" min="0" inputMode="decimal" className={styles.input} /></div>
          <div className={`${styles.field} ${styles.full}`}>
            <span className={styles.lab}>Terms</span>
            <div className={styles.checks}>
              <label><input type="checkbox" name="founder" /> Founding member</label>
              <label><input type="checkbox" name="express" /> Express 48-hour track</label>
            </div>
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
