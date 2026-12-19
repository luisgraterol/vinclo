'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Entry } from '@/lib/admin/entries';
import { emptyFriday, fileNo, fileNumber, ownerShort, prefill, propertyShort, TABLES, tiles, weekLabel, type FridayData, type FridayFile, type FridayTableKey } from '@/lib/admin/friday';
import { previewPdf, saveDraft, setStatus } from '@/lib/admin/fridayClient';
import type { Owner, Property } from '@/lib/admin/model';
import styles from './Ops.module.css';

const STATUS = { draft: 'Draft', ready: 'Ready to send', sent: 'Sent' } as const;

/** One property's file for one week: edit, preview the real PDF, mark ready and sent. */
export default function FridayEditor({ property, owner, entries, file: saved, weekEnd, live, demo }: { property: Property; owner: Owner; entries: Entry[]; file: FridayFile | null; weekEnd: string; live?: string; demo: boolean }) {
  const [file, setFile] = useState<FridayFile | null>(saved);
  const [data, setData] = useState<FridayData>(() => {
    if (saved) return saved.data;
    const base = emptyFriday();
    return { ...base, ...prefill({ entries, property, weekEnd }) };
  });
  const [dirty, setDirty] = useState(!saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [rendering, setRendering] = useState(false);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const router = useRouter();
  const urlRef = useRef('');
  const builtRef = useRef('');
  const locked = file?.status === 'sent';

  const set = (patch: Partial<FridayData>) => { setData((d) => ({ ...d, ...patch })); setDirty(true); };
  const setCell = (key: FridayTableKey, r: number, c: number, v: string) => {
    const rows = data.tables[key].map((row) => [...row]);
    while (rows.length <= r) rows.push([]);
    rows[r][c] = v;
    set({ tables: { ...data.tables, [key]: rows } });
  };
  const lines = (arr: string[], n: number) => Array.from({ length: n }, (_, i) => arr[i] ?? '');

  const signature = JSON.stringify(data);
  async function refresh() {
    builtRef.current = signature;
    setRendering(true);
    setError('');
    try {
      const blob = await previewPdf(property.id, weekEnd, data);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      setUrl(urlRef.current);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not build the PDF.'); }
    setRendering(false);
  }
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  const show = (v: 'edit' | 'preview') => { setView(v); if (v === 'preview' && (builtRef.current !== signature || !url)) void refresh(); };

  async function run(job: () => Promise<FridayFile>) {
    setBusy(true);
    setError('');
    try { setFile(await job()); setDirty(false); if (!demo) router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); }
    setBusy(false);
  }
  const save = () => run(() => saveDraft(demo, property.id, weekEnd, data, file));
  const move = (status: 'draft' | 'ready' | 'sent') => run(async () => {
    const current = dirty || !file ? await saveDraft(demo, property.id, weekEnd, data, file) : file;
    return setStatus(demo, current, status);
  });

  const t = tiles(data);
  const name = `Friday-File-${property.address.replace(/[^A-Za-z0-9]+/g, '-')}-${weekEnd}.pdf`;

  return (
    <div className={styles.report}>
      <div className={styles.reportBar}>
        <div className={styles.seg} role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view === 'edit'} className={view === 'edit' ? styles.segOn : ''} onClick={() => show('edit')}>Edit</button>
          <button type="button" role="tab" aria-selected={view === 'preview'} className={view === 'preview' ? styles.segOn : ''} onClick={() => show('preview')}>PDF preview</button>
        </div>
        <span className={file?.status === 'sent' ? `${styles.chip} ${styles.ok}` : styles.chip}>{file ? STATUS[file.status] : 'Not saved yet'}{dirty && file ? ' · unsaved changes' : ''}</span>
        <div className={styles.actions}>
          {!locked ? <button type="button" className={styles.btn} onClick={save} disabled={busy || (!dirty && !!file)}>{demo ? 'Save (demo: not stored)' : 'Save draft'}</button> : null}
          {file?.status === 'ready' || file?.status === 'sent' ? null : <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => move('ready')} disabled={busy}>Mark ready</button>}
          {file?.status === 'ready' ? <>
            <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => move('sent')} disabled={busy}>Mark sent</button>
            <button type="button" className={styles.btn} onClick={() => move('draft')} disabled={busy}>Back to draft</button></> : null}
          {url ? <a className={styles.btn} href={url} download={name}>Download PDF</a> : null}
        </div>
      </div>
      {error ? <div className={styles.err} role="alert">{error}</div> : null}
      {locked ? <div className={styles.muted}>This one was sent, so it is final.</div> : null}
      {view === 'preview' ? (
        <div className={styles.previewBox}>
          {rendering && !url ? <div className={styles.empty}>Building the PDF…</div> : url ? <iframe title="PDF preview" src={`${url}#toolbar=0&navpanes=0&view=FitH`} className={styles.previewFrame} /> : null}
          <div className={styles.actions}>
            <button type="button" className={styles.btn} onClick={refresh} disabled={rendering}>{rendering ? 'Building…' : 'Rebuild'}</button>
            {url ? <a className={styles.btn} href={url} target="_blank" rel="noopener noreferrer">Open full size</a> : null}
          </div>
        </div>
      ) : (
          <fieldset disabled={locked || busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <div className={styles.panel}><div className={styles.pad}>
              <div className={styles.field}><label htmlFor="ff-sum">This week in one line</label>
                <textarea id="ff-sum" className={styles.input} rows={2} maxLength={200} value={data.summary} onChange={(e) => set({ summary: e.target.value })} /></div>
              <label className={styles.opt}><input type="checkbox" checked={data.noDecision} onChange={(e) => set({ noDecision: e.target.checked })} /><span><b>Nothing needs the owner this week</b></span></label>
              {data.noDecision ? null : <div className={styles.field}><label htmlFor="ff-dec">Needs your decision</label>
                <textarea id="ff-dec" className={styles.input} rows={2} maxLength={160} value={data.decisions} onChange={(e) => set({ decisions: e.target.value })} /></div>}
              <div className={styles.field}><label htmlFor="ff-reply">Reply by</label><input id="ff-reply" type="date" className={styles.input} value={data.replyBy} onChange={(e) => set({ replyBy: e.target.value })} /></div>
              <div className={styles.field}><label htmlFor="ff-msg">Guest messages this week (from the messaging tool)</label><input id="ff-msg" className={styles.input} inputMode="numeric" value={data.messages} onChange={(e) => set({ messages: e.target.value })} /></div>
              <div className={styles.muted}>{t.map((x) => `${x.value} ${x.label.toLowerCase()}`).join(' · ')}</div>
            </div></div>

            {TABLES.map((tb) => (
              <div key={tb.key} className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
                <b>{tb.title}</b> <span className={styles.muted}>{tb.rows} rows fit on the page</span>
                {Array.from({ length: tb.rows }, (_, r) => (
                  <div key={r} className={styles.gridRow}>
                    {tb.cols.map((c, ci) => {
                      const v = data.tables[tb.key][r]?.[ci] ?? '';
                      const common = { 'aria-label': `${tb.title} row ${r + 1} ${c.label}`, className: styles.input, value: v };
                      const on = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setCell(tb.key, r, ci, e.target.value);
                      let field: React.ReactNode;
                      if (c.kind === 'choice') field = <select {...common} onChange={on}><option value=""></option>{c.choices!.map((o) => <option key={o}>{o}</option>)}</select>;
                      else if (c.kind === 'date') field = <input {...common} type="date" onChange={on} />;
                      else if (c.kind === 'stars') field = <select {...common} onChange={on}><option value=""></option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>;
                      else if (c.kind === 'int' || c.kind === 'money') field = <input {...common} type="number" min="0" step={c.kind === 'money' ? '0.01' : '1'} onChange={on} />;
                      else field = <input {...common} maxLength={c.max} onChange={on} />;
                      return <label key={c.key} className={styles.cell}>{c.label}{field}</label>;
                    })}
                  </div>
                ))}
              </div></div>
            ))}

            <div className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
              <b>Calendar and response times</b>
              <div className={styles.muted} style={{ marginTop: 6 }}>Booked nights, next 30 days, next 60 days, and blocked by the owner</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6, marginTop: 6 }}>
                {([['n30', '30d booked'], ['of30', 'of 30'], ['n60', '60d booked'], ['of60', 'of 60'], ['blocked', 'Blocked']] as const).map(([k, label]) => (
                  <input key={k} aria-label={label} placeholder={label} className={styles.input} inputMode="numeric" value={data.booked[k]} onChange={(e) => set({ booked: { ...data.booked, [k]: e.target.value } })} />
                ))}
              </div>
              <div className={styles.muted} style={{ marginTop: 10 }}>Response times, this week and month to date (for example 97%)</div>
              {([['guestsDay', 'Guests, 7am to 11pm'], ['guestsNight', 'Guests, overnight'], ['owner', 'Owner, any time']] as const).map(([k, label]) => (
                <div key={k} style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr', gap: 6, marginTop: 6, alignItems: 'center' }}>
                  <span>{label}</span>
                  {[0, 1].map((i) => <input key={i} aria-label={`${label} ${i ? 'month to date' : 'this week'}`} placeholder={i ? 'Month' : 'Week'} className={styles.input} value={data.response[k][i]} onChange={(e) => { const row = [...data.response[k]] as [string, string]; row[i] = e.target.value; set({ response: { ...data.response, [k]: row } }); }} />)}
                </div>
              ))}
            </div></div>

            <div className={styles.panel} style={{ marginTop: 12 }}><div className={styles.pad}>
              <b>Coming up</b>
              <div className={styles.muted} style={{ marginTop: 6 }}>Next week at the property</div>
              {lines(data.weekAhead, 3).map((l, i) => <input key={i} aria-label={`Next week line ${i + 1}`} className={styles.input} style={{ marginTop: 6 }} maxLength={70} value={l} onChange={(e) => { const a = lines(data.weekAhead, 3); a[i] = e.target.value; set({ weekAhead: a }); }} />)}
              <div className={styles.muted} style={{ marginTop: 10 }}>Dates to know</div>
              {lines(data.datesToKnow, 3).map((l, i) => <input key={i} aria-label={`Date to know ${i + 1}`} className={styles.input} style={{ marginTop: 6 }} maxLength={70} value={l} onChange={(e) => { const a = lines(data.datesToKnow, 3); a[i] = e.target.value; set({ datesToKnow: a }); }} />)}
              <div className={styles.field} style={{ marginTop: 10 }}><label htmlFor="ff-by">Prepared by</label><input id="ff-by" className={styles.input} maxLength={40} value={data.preparedBy} onChange={(e) => set({ preparedBy: e.target.value })} /></div>
            </div></div>
          </fieldset>

      )}
    </div>
  );
}
