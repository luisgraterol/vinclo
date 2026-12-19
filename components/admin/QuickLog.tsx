'use client';

import { useState } from 'react';
import { ENTRY_TYPES, takesReceipt, type Entry, type EntryType } from '@/lib/admin/entries';
import { addEntry } from '@/lib/admin/entryClient';
import { uploadReceipt } from '@/lib/admin/receiptClient';
import styles from './Ops.module.css';

export interface PropOption { id: string; label: string }

/** Quick log: what happened, where, and how much. Works from a phone in a few taps. */
export default function QuickLog({ options, propertyId, today, demo, onAdded }: { options: PropOption[]; propertyId?: string; today: string; demo: boolean; onAdded: (e: Entry) => void }) {
  const [pid, setPid] = useState(propertyId ?? '');
  const [type, setType] = useState<EntryType>('turnover');
  const [text, setText] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [approved, setApproved] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoKey, setPhotoKey] = useState(0); // remounts the file input to clear it
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const money = type === 'expense' || type === 'repair' || type === 'incident';

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (!pid) { setError('Pick the property.'); return; }
    setBusy(true);
    setError('');
    try {
      const receipt = photo && takesReceipt(type) ? await uploadReceipt(demo, pid, photo) : undefined;
      const entry = await addEntry(demo, pid, { type, date, text, amount: amount === '' ? undefined : Number(amount), ownerApproved: type === 'expense' ? approved : undefined, receipt });
      onAdded(entry);
      setText(''); setAmount(''); setApproved(false); setDate(today); setPhoto(null); setPhotoKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    }
    setBusy(false);
  }

  return (
    <form className={`${styles.form} ${styles.quick}`} onSubmit={submit}>
      {propertyId ? null : (
        <div className={`${styles.field} ${styles.full}`}><label htmlFor="ql-prop">Property</label>
          <div className={styles.select}><select id="ql-prop" className={styles.input} value={pid} onChange={(e) => setPid(e.target.value)}>
            <option value="">Choose a property</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select></div></div>
      )}
      <div className={`${styles.chipsRow} ${styles.full}`} role="radiogroup" aria-label="What happened">
        {ENTRY_TYPES.map((t) => <button key={t.key} type="button" role="radio" aria-checked={type === t.key} className={`${styles.pick} ${type === t.key ? styles.pickOn : ''}`} onClick={() => setType(t.key)}>{t.label}</button>)}
      </div>
      <div className={`${styles.field} ${styles.full}`}><label htmlFor="ql-text">{ENTRY_TYPES.find((t) => t.key === type)!.hint || 'Note'}</label>
        <input id="ql-text" className={styles.input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} required placeholder="What happened?" autoComplete="off" /></div>
      <div className={styles.field}><label htmlFor="ql-date">Date</label><input id="ql-date" type="date" className={styles.input} value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></div>
      {money ? <div className={styles.field}><label htmlFor="ql-amount">{type === 'expense' ? 'Amount (USD)' : 'Cost (USD, if known)'}</label><input id="ql-amount" type="number" min="0" step="0.01" inputMode="decimal" className={styles.input} value={amount} onChange={(e) => setAmount(e.target.value)} required={type === 'expense'} /></div> : null}
      {type === 'expense' ? <label className={`${styles.opt} ${styles.full}`}><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /><span><b>Owner approved it</b><span>Needed when the amount is above the property&apos;s approval limit</span></span></label> : null}
      {takesReceipt(type) ? (
        <div className={`${styles.field} ${styles.full}`}><label htmlFor="ql-photo">Receipt photo (optional)</label>
          <input key={photoKey} id="ql-photo" type="file" accept="image/*" className={styles.input} onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></div>
      ) : null}
      <div className={styles.actions} style={{ marginTop: 0, paddingTop: 14 }}>
        {error ? <span className={styles.err} role="alert">{error}</span> : null}
        <button className={`${styles.btn} ${styles.primary}`} disabled={busy}>{busy ? 'Saving…' : 'Add to the log'}</button>
      </div>
    </form>
  );
}
