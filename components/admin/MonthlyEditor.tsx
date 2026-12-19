'use client';

import { useEffect, useRef, useState } from 'react';
import type { Entry } from '@/lib/admin/entries';
import { propertyShort } from '@/lib/admin/friday';
import type { Lang, Owner, Property } from '@/lib/admin/model';
import { calcMonthly, emptyMonthly, MAX_COSTS, MAX_STAYS, monthLabel, nightsBetween, prefillCosts, usd, type MonthlyData, type MonthlyFile } from '@/lib/admin/monthly';
import { previewMonthlyPdf, saveMonthlyDraft, setMonthlyStatus } from '@/lib/admin/monthlyClient';
import styles from './Ops.module.css';

const STATUS = { draft: 'Draft', ready: 'Ready to send', sent: 'Sent' } as const;
const STAY_HEAD = ['Check-in', 'Check-out', 'Nights', 'Accommodation', 'Cleaning fee', 'Other guest fees', 'Adjustments (− for refunds)', 'Airbnb host fee'];

/** One property's Monthly Owner Report: type the Airbnb figures, check the math, preview the PDF, mark ready and sent. */
export default function MonthlyEditor({ property, owner, entries, file: saved, month, demo }: { property: Property; owner: Owner; entries: Entry[]; file: MonthlyFile | null; month: string; demo: boolean }) {
  const [file, setFile] = useState<MonthlyFile | null>(saved);
  const [lang, setLang] = useState<Lang>(saved?.lang ?? owner.lang);
  const [data, setData] = useState<MonthlyData>(() => saved?.data ?? { ...emptyMonthly(month), costs: prefillCosts(entries, month) });
  const [dirty, setDirty] = useState(!saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [rendering, setRendering] = useState(false);
  const urlRef = useRef('');
  const locked = file?.status === 'sent';
  const c = calcMonthly(data);

  const set = (patch: Partial<MonthlyData>) => { setData((d) => ({ ...d, ...patch })); setDirty(true); };
  const setSettings = (patch: Partial<MonthlyData['settings']>) => set({ settings: { ...data.settings, ...patch } });
  const setCell = (kind: 'stays' | 'costs', r: number, i: number, v: string) => {
    const rows = data[kind].map((row) => [...row]);
    while (rows.length <= r) rows.push([]);
    rows[r][i] = v;
    if (kind === 'stays' && (i === 0 || i === 1) && rows[r][0] && rows[r][1]) rows[r][2] = String(nightsBetween(rows[r][0], rows[r][1]));
    set({ [kind]: rows } as Partial<MonthlyData>);
  };
  const addRow = (kind: 'stays' | 'costs') => set({ [kind]: [...data[kind], []] } as Partial<MonthlyData>);
  const dropRow = (kind: 'stays' | 'costs', r: number) => set({ [kind]: data[kind].filter((_, k) => k !== r) } as Partial<MonthlyData>);

  async function refresh() {
    setRendering(true);
    setError('');
    try {
      const blob = await previewMonthlyPdf(property.id, month, lang, data);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      setUrl(urlRef.current);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not build the PDF.'); }
    setRendering(false);
  }
  useEffect(() => { void refresh(); return () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function run(job: () => Promise<MonthlyFile>) {
    setBusy(true);
    setError('');
    try { setFile(await job()); setDirty(false); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); }
    setBusy(false);
  }
  const save = () => run(() => saveMonthlyDraft(demo, property.id, month, lang, data, file));
  const move = (status: 'draft' | 'ready' | 'sent') => run(async () => {
    const current = dirty || !file ? await saveMonthlyDraft(demo, property.id, month, lang, data, file) : file;
    return setMonthlyStatus(demo, current, status);
  });

  const name = `Monthly-Owner-Report-${property.address.replace(/[^A-Za-z0-9]+/g, '-')}-${month}.pdf`;
  const input = (label: string, value: string, onChange: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input aria-label={label} placeholder={label} className={styles.input} value={value} onChange={(e) => onChange(e.target.value)} {...extra} />
  );
  const noReceipt = data.costs.filter((r) => r[4] === 'None').length;

  return (
    <>
      <div className={styles.top}>
        <h1>{propertyShort(property)} <span className={styles.muted} style={{ fontWeight: 400 }}>{owner.firstName} {owner.lastName} · {monthLabel(month, 'en')}</span></h1>
        <div className={styles.actions}>
          <span className={styles.chip}>{file ? STATUS[file.status] : 'Not saved yet'}</span>
          <a className={styles.btn} href={`/admin/monthly?month=${month}`}>All reports</a>
        </div>
      </div>
      <div className={styles.body}>
        {error ? <div className={styles.err} role="alert">{error}</div> : null}
        {locked ? <div className={styles.muted}>This report was sent, so it is final.</div> : null}
        <div className={styles.two}>
          <fieldset disabled={locked || busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div className={styles.panel}><div className={styles.pad}>
              <div className={styles.field}><label htmlFor="mo-lang">Report language</label>
                <div className={styles.select}><select id="mo-lang" className={styles.input} value={lang} onChange={(e) => { setLang(e.target.value as Lang); setDirty(true); }}><option value="en">English</option><option value="es">Español</option></select></div></div>
              <div className={styles.field}><label htmlFor="mo-sum">The month in brief (two or three sentences)</label>
                <textarea id="mo-sum" className={styles.input} rows={3} maxLength={320} value={data.summary} onChange={(e) => set({ summary: e.target.value })} /></div>
              <div className={styles.field}><label htmlFor="mo-avail">Nights available this month (without the dates the owner blocked)</label>
                {input('Available nights', data.availableNights, (v) => set({ availableNights: v }), { id: 'mo-avail', inputMode: 'numeric' })}
                {data.availableNights === '' ? <span className={styles.muted}>Without it the report shows no occupancy.</span> : null}</div>
              <div className={styles.muted}>Coming up, a few words each</div>
              {input('Own stays blocked', data.ownBlocked, (v) => set({ ownBlocked: v }), { maxLength: 90 })}
              {input('Permit and tax dates due', data.permits, (v) => set({ permits: v }), { maxLength: 90 })}
              {input('Work planned', data.work, (v) => set({ work: v }), { maxLength: 90 })}
              <div className={styles.field}><label htmlFor="mo-due">Balance due by</label>
                <input id="mo-due" type="date" className={styles.input} value={data.dueBy} onChange={(e) => set({ dueBy: e.target.value })} /></div>
            </div></div>

            <div className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
              <b>Stays</b> <span className={styles.muted}>one row per stay, from the Airbnb earnings report (up to {MAX_STAYS}; page 1 shows four, the rest go on page 3)</span>
              {data.stays.map((row, r) => (
                <div key={r} className={styles.gridRow}>
                  {STAY_HEAD.map((h, i) => (
                    <label key={h} className={styles.cell}>{h}
                      <input aria-label={`Stay ${r + 1} ${h}`} className={styles.input} value={row[i] ?? ''}
                        type={i < 2 ? 'date' : 'number'} step={i === 2 ? '1' : '0.01'} min={i === 6 ? undefined : '0'} onChange={(e) => setCell('stays', r, i, e.target.value)} />
                    </label>
                  ))}
                  <button type="button" className={styles.btn} aria-label={`Remove stay ${r + 1}`} onClick={() => dropRow('stays', r)}>Remove</button>
                </div>
              ))}
              {data.stays.length < MAX_STAYS ? <div style={{ marginTop: 8 }}><button type="button" className={styles.btn} onClick={() => addRow('stays')}>Add a stay</button></div> : null}
            </div></div>

            <div className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
              <b>Operating costs we covered</b> <span className={styles.muted}>taken from the log for {monthLabel(month, 'en')}; at cost, up to {MAX_COSTS}</span>
              {data.costs.map((row, r) => (
                <div key={r} className={styles.gridRow}>
                  <label className={styles.cell}>Date<input aria-label={`Cost ${r + 1} date`} type="date" className={styles.input} value={row[0] ?? ''} onChange={(e) => setCell('costs', r, 0, e.target.value)} /></label>
                  <label className={styles.cell}>Category<input aria-label={`Cost ${r + 1} category`} className={styles.input} maxLength={40} value={row[1] ?? ''} onChange={(e) => setCell('costs', r, 1, e.target.value)} /></label>
                  <label className={styles.cell}>What it was<input aria-label={`Cost ${r + 1} what it was`} className={styles.input} maxLength={60} value={row[2] ?? ''} onChange={(e) => setCell('costs', r, 2, e.target.value)} /></label>
                  <label className={styles.cell}>Amount<input aria-label={`Cost ${r + 1} amount`} type="number" min="0" step="0.01" className={styles.input} value={row[3] ?? ''} onChange={(e) => setCell('costs', r, 3, e.target.value)} /></label>
                  <label className={styles.cell}>Receipt<select aria-label={`Cost ${r + 1} receipt`} className={styles.input} value={row[4] ?? 'None'} onChange={(e) => setCell('costs', r, 4, e.target.value)}><option>Attached</option><option>None</option></select></label>
                  <button type="button" className={styles.btn} aria-label={`Remove cost ${r + 1}`} onClick={() => dropRow('costs', r)}>Remove</button>
                </div>
              ))}
              {data.costs.length < MAX_COSTS ? <div style={{ marginTop: 8 }}><button type="button" className={styles.btn} onClick={() => addRow('costs')}>Add a cost</button></div> : null}
              {noReceipt > 0 ? <p className={styles.muted} style={{ marginTop: 8 }}>{noReceipt} without a receipt. Add the photo from the property&apos;s Activity before sending.</p> : null}
            </div></div>

            <div className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
              <b>Agreement settings</b> <span className={styles.muted}>they change the math, so check them each month</span>
              <label className={styles.opt} style={{ marginTop: 6 }}><input type="checkbox" checked={data.settings.cleaningInFeeBase} onChange={(e) => setSettings({ cleaningInFeeBase: e.target.checked })} /><span><b>Cleaning fees count in the 20% base</b><span>Off by default: the report tells the owner the 20% excludes them</span></span></label>
              <div className={styles.field} style={{ marginTop: 6 }}><label htmlFor="mo-ref">Referral credits available at the start of the month</label>
                <input id="mo-ref" type="number" min="0" max="12" className={styles.input} value={data.settings.referralCredits} onChange={(e) => setSettings({ referralCredits: Math.max(0, Math.min(12, Number(e.target.value) || 0)) })} /></div>
              <label className={styles.opt}><input type="checkbox" checked={data.settings.serviceMissed} onChange={(e) => setSettings({ serviceMissed: e.target.checked })} /><span><b>A response standard was missed</b><span>Credits 25% of the fee</span></span></label>
              <label className={styles.opt}><input type="checkbox" checked={data.settings.launchMissed} onChange={(e) => setSettings({ launchMissed: e.target.checked })} /><span><b>The 14-day launch was missed</b><span>Credits 20% of the first 30 days&apos; host earnings</span></span></label>
              {data.settings.launchMissed ? <div className={styles.field}><label htmlFor="mo-h30">Host earnings in the first 30 days after go-live</label>
                <input id="mo-h30" type="number" min="0" step="0.01" className={styles.input} value={data.settings.hostEarnings30} onChange={(e) => setSettings({ hostEarnings30: e.target.value })} /></div> : null}
            </div></div>

            <div className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
              <b>The math</b>
              {([['Total payout from Airbnb', c.totalPayout], ['Paid to Vinclo (20%)', c.fee], ['Paid to the owner', c.paidToYou], ['Credits to the owner', c.credits], ['Operating costs', c.costs], ['Balance due to Vinclo', c.balance], ['Net to the owner', c.net]] as const).map(([label, v]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}><span>{label}</span><b>{usd(v)}</b></div>
              ))}
            </div></div>
          </fieldset>

          <div style={{ position: 'sticky', top: 12, alignSelf: 'start' }}>
            <div className={styles.actions} style={{ flexWrap: 'wrap', marginBottom: 8 }}>
              <button type="button" className={styles.btn} onClick={refresh} disabled={rendering}>{rendering ? 'Building…' : 'Refresh preview'}</button>
              {!locked ? <button type="button" className={styles.btn} onClick={save} disabled={busy || (!dirty && !!file)}>{demo ? 'Save (demo: not stored)' : 'Save draft'}</button> : null}
              {file?.status === 'ready' || file?.status === 'sent' ? null : <button type="button" className={styles.btn} onClick={() => move('ready')} disabled={busy}>Mark ready</button>}
              {file?.status === 'ready' ? <>
                <button type="button" className={styles.btn} onClick={() => move('sent')} disabled={busy}>Mark sent</button>
                <button type="button" className={styles.btn} onClick={() => move('draft')} disabled={busy}>Back to draft</button></> : null}
              {url ? <a className={styles.btn} href={url} download={name}>Download PDF</a> : null}
            </div>
            {url ? <iframe title="Monthly Owner Report preview" src={url} style={{ width: '100%', height: 'min(80vh, 900px)', border: '1px solid var(--line, #ccc)', borderRadius: 8, background: '#fff' }} /> : <div className={styles.empty}>Building the PDF…</div>}
          </div>
        </div>
      </div>
    </>
  );
}
