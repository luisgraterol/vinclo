'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { DISPLAY_TZ } from '@/lib/admin/time';
import { addressLine, bedBathLine, type Owner, type Property } from '@/lib/admin/model';
import { MILESTONES, PHASES, OpError, applyOp, clock, nextStep, progress, type Onboarding, type Op } from '@/lib/admin/onboarding';
import { phoneDigits } from '@/lib/admin/phone';
import type { Entry } from '@/lib/admin/entries';
import ActivityPanel from './ActivityPanel';
import PropertyTabs, { type PropertyTab } from './PropertyTabs';
import type { DueReport, TimelineEvent } from '@/lib/admin/timeline';
import { messagesFor } from '@/lib/admin/onboardingMessages';
import { clockPill } from './propertyUi';
import styles from './Ops.module.css';

const ERRORS: Record<string, string> = {
  slot_not_opened: 'Set “Slot opened” (Day 0) first.',
  before_day0: 'That date is before Day 0.',
  future_date: 'That date is in the future.',
  locked: 'Already recorded. Past dates are never edited: add a note instead.',
  already_paused: 'The clock is already paused.',
  reason_required: 'Say why the clock is paused.',
  already_live: 'This property is already live.',
  conflict: 'Someone else just changed this property. Reload and try again.',
  cannot_undo: 'That can no longer be undone. Add a note instead.',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-18 -> "Dec 18" (with the year when it is not the current one). */
const day = (iso: string, today: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}${iso.slice(0, 4) === today.slice(0, 4) ? '' : `, ${iso.slice(0, 4)}`}`;
/** An ISO instant in Venezuela time: "Dec 18, 3:35 PM". */
const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: DISPLAY_TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "lgraterol@vinclorealestate.com" -> "lgraterol" */
const who = (by: string) => by.split('@')[0];
const channels = (c: string) => [/email/i.test(c) && 'Email', /whatsapp/i.test(c) && 'WhatsApp'].filter(Boolean) as string[];
const LOG_SHOWN = 5;

const Tick = () => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 6.5 5 9l4.5-6" /></svg>
);

function Copy({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={styles.btn} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard blocked */ }
    }}>{done ? 'Copied' : label}</button>
  );
}

export default function PropertyView({ initial, property, owner, today, demo, entries, events, due, tab, report, from }: { initial: Onboarding; property: Property; owner: Owner; today: string; demo?: boolean; entries: Entry[]; events: TimelineEvent[]; due: DueReport[]; tab: PropertyTab; report?: React.ReactNode; from?: boolean }) {
  const [p, setP] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [dates, setDates] = useState<Record<string, string>>({});
  const [undoable, setUndoable] = useState(false);
  const [allLog, setAllLog] = useState(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const c = useMemo(() => clock(p, today), [p, today]);
  const pill = clockPill(c);
  const next = nextStep(p);
  const pr = progress(p);
  const open = p.pauses.find((x) => !x.to);
  const messages = useMemo(() => messagesFor(p, owner, property, today), [p, owner, property, today]);

  async function run(op: Op): Promise<boolean> {
    setError('');
    if (demo) {
      // Demo mode: apply the same rules in the browser. Nothing is sent or saved.
      try { setP((cur) => ({ ...applyOp(cur, op, 'demo', today), version: cur.version + 1 })); } catch (e) { setError((e instanceof OpError && ERRORS[e.message]) || 'That is not allowed here.'); return false; }
      clearTimeout(undoTimer.current);
      setUndoable(op.op === 'check' || op.op === 'milestone');
      if (op.op === 'check' || op.op === 'milestone') undoTimer.current = setTimeout(() => setUndoable(false), 8000);
      return true;
    }
    setBusy(true);
    const res = await fetch(`/api/admin/properties/${property.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setP((await res.json()).onboarding);
      clearTimeout(undoTimer.current);
      setUndoable(op.op === 'check' || op.op === 'milestone');
      if (op.op === 'check' || op.op === 'milestone') undoTimer.current = setTimeout(() => setUndoable(false), 8000);
      return true;
    }
    setUndoable(false);
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    setError((code && ERRORS[code]) || 'Could not save. Try again.');
    return false;
  }

  const phone = phoneDigits(owner.phone);
  const title = property.unit ? `${property.address}, ${property.unit}` : property.address;
  return (
    <>
      <div className={styles.top}>
        <h1>{from ? <><a href="/admin/owners">Owners</a> / <a href={`/admin/owners/${owner.id}`}>{owner.name}</a></> : <a href="/admin/properties">Properties</a>} / <span>{title}</span></h1>
        <span className={`${styles.pill} ${styles[pill.cls]}`}><i />{pill.label}</span>
      </div>
      <PropertyTabs id={property.id} tab={tab} due={due} from={from} />
      {tab !== 'overview' ? <div className={styles.body}>{report}</div> : (
      <div className={styles.body}>
        <div className={styles.tiles}>
          <div className={styles.tile}><span>Day</span><b className={styles[pill.cls === 'mute' ? 'muted' : pill.cls]}>{c.started ? `${c.day} of 14` : '—'}</b><small>{c.started ? (c.finished ? 'at go-live' : 'minus paused days') : 'Set Day 0 to start'}</small></div>
          <div className={styles.tile}><span>{c.finished ? 'Guarantee' : 'Launch by'}</span><b className={c.finished ? (c.met ? styles.ok : styles.crit) : undefined}>{c.finished ? (c.met ? 'Met' : 'Missed') : (c.deadline ? day(c.deadline, today) : '—')}</b><small>{c.finished ? 'live in ≤ 14 days' : c.daysLeft !== undefined ? `${c.daysLeft} days left` : 'counted from Day 0'}</small></div>
          <div className={styles.tile}><span>Paused</span><b>{c.paused} days</b><small>{open ? 'clock paused now' : `${p.pauses.length} pauses`}</small></div>
          <div className={styles.tile}><span>Checklist {p.express ? <i className={styles.chip}>Express</i> : null}</span><b>{pr.done} of {pr.total}</b><div className={styles.bar} aria-hidden="true"><i style={{ width: `${(pr.done / pr.total) * 100}%` }} /></div></div>
        </div>

        <div className={`${styles.panel} ${styles.two}`} style={{ gap: 0 }}>
          <div className={styles.pad}>
            <div className={styles.cardHead}><div className={styles.sub}>Property</div>{demo ? null : <a className={styles.link} href={`/admin/properties/${property.id}/edit`}>Edit</a>}</div>
            <div>{addressLine(property)}</div>
            <div className={styles.sub}>{[bedBathLine(property), property.approvalLimit !== undefined ? `Approval limit $${property.approvalLimit}` : '', property.priceFloor !== undefined ? `Floor $${property.priceFloor}/night` : ''].filter(Boolean).join(' · ') || 'No details yet'}</div>
          </div>
          <div className={`${styles.pad} ${styles.ownerCard}`}>
            <div className={styles.sub}>Owner</div>
            <div><a className={styles.link} style={{ fontSize: "inherit", fontWeight: 500 }} href={`/admin/owners/${owner.id}`}>{owner.name}</a> {owner.founder ? <span className={styles.chip}>Founding member</span> : null}</div>
            <div className={styles.contact}>
              {phone ? <><a href={`tel:+${phone}`}>{owner.phone}</a><a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer">WhatsApp</a></> : owner.phone ? <span>{owner.phone}</span> : null}
              {owner.email ? <a href={`mailto:${owner.email}`}>{owner.email}</a> : null}
              <span className={styles.muted}>Speaks {owner.lang === 'es' ? 'Spanish' : 'English'}</span>
            </div>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.next}>
            {next ? (
              <>
                <div><small>Next step · Phase {next.phase.n}, {next.phase.title}</small><b>{next.item.text}</b></div>
                <button className={`${styles.btn} ${styles.primary}`} disabled={busy} onClick={() => run({ op: 'check', key: next.item.key, date: today })}>Mark done</button>
              </>
            ) : <b>Onboarding closed. This property now follows the daily operations.</b>}
          </div>
        </div>

        {due.length ? (
          <div className={styles.panel}>
            <header>Reports waiting</header>
            <div className={styles.dueCards}>
              {due.map((d) => (
                <div key={d.tab} className={styles.dueCard}>
                  <a className={`${styles.btn} ${styles.primary}`} href={`/admin/properties/${property.id}?tab=${d.tab}&${d.tab === 'friday' ? 'week' : 'month'}=${d.period}`}>{d.status === 'none' ? 'Start' : 'Open'}</a>
                  <span className={styles.dueText}>
                    <b>{d.title}</b>
                    <span className={styles.sub}>{d.label}</span>
                  </span>
                  <span className={d.status === 'none' ? `${styles.chip} ${styles.chipWarn}` : styles.chip}>{d.status === 'none' ? 'Not started' : d.status === 'draft' ? 'Draft' : 'Ready to send'}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <ActivityPanel property={property} initial={entries} events={events} today={today} demo={!!demo} />

        <div className={styles.panel}>
          <header>Milestones <span className={styles.muted} style={{ fontWeight: 400 }}>Pick the real date if it was not today</span></header>
          <ul className={styles.list}>
            {MILESTONES.map((m) => {
              const date = p.milestones[m.key];
              const blocked = !date && m.key !== 'signed' && m.key !== 'slotOpened' && !p.milestones.slotOpened;
              const min = m.key === 'signed' || m.key === 'slotOpened' ? undefined : p.milestones.slotOpened;
              const chosen = dates[m.key] || today;
              return (
                <li key={m.key} className={styles.mile}>
                  <span className={styles.grow}><b className={styles.name}>{m.label}</b>{m.hint ? <span className={styles.sub}>{m.hint}</span> : null}</span>
                  {date ? <span className={styles.when}>{day(date, today)}</span>
                    : blocked ? <span className={styles.sub}>Set Day 0 first</span>
                    : (
                      <span className={styles.setter}>
                        <input type="date" className={styles.input} value={chosen} min={min} max={today} aria-label={`${m.label} date`} onChange={(e) => setDates((d) => ({ ...d, [m.key]: e.target.value }))} />
                        <button className={styles.btn} disabled={busy || !chosen} onClick={() => run({ op: 'milestone', key: m.key, date: chosen })}>Set</button>
                      </span>
                    )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className={styles.panel}>
          <header>Clock pauses</header>
          <div className={styles.pad}>
            {!c.started ? (
              <span className={styles.sub}>The clock starts when Day 0 (slot opened) is set. Pauses are available from then.</span>
            ) : open ? (
              <div className={styles.field}>
                <span><b>Paused since {day(open.from, today)}</b></span>
                <span className={styles.sub}>{open.reason}</span>
                <div><button className={`${styles.btn} ${styles.primary}`} disabled={busy} onClick={() => run({ op: 'endPause', date: today })}>Resume clock today</button></div>
                <span className={styles.sub}>Tell the owner the same day (pause notice message below).</span>
              </div>
            ) : (
              <form className={styles.inline} onSubmit={async (e) => { e.preventDefault(); if (await run({ op: 'startPause', reason, date: today })) setReason(''); }}>
                <input id="reason" className={styles.input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why pause? e.g. owner has not approved the Readiness" maxLength={200} aria-label="Why pause the clock" disabled={c.finished} />
                <button className={styles.btn} disabled={busy || !reason.trim() || c.finished}>Pause from today</button>
              </form>
            )}
          </div>
          {p.pauses.filter((x) => x.to).length ? (
            <ul className={styles.list}>
              {p.pauses.filter((x) => x.to).map((x, i) => (
                <li key={i}><span className={styles.grow}>{x.reason}</span><span className={styles.when}>{day(x.from, today)} → {day(x.to!, today)}</span></li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className={styles.panel}>
          <header>Log</header>
          <form className={styles.pad} style={{ display: 'flex', gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (await run({ op: 'note', text: note })) setNote(''); }}>
            <input className={styles.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (dates are never edited, notes explain)" maxLength={500} aria-label="Add a note" />
            <button className={styles.btn} disabled={busy || !note.trim()}>Add</button>
          </form>
          <ul className={styles.list}>
            {[...p.log].reverse().slice(0, allLog ? undefined : LOG_SHOWN).map((l, i) => (
              <li key={i}><span className={styles.grow}>{l.text.replace(/\d{4}-\d{2}-\d{2}/g, (d) => day(d, today))}<span className={styles.sub}>{who(l.by)}</span></span><span className={styles.when}>{stamp(l.at)}</span></li>
            ))}
          </ul>
          {p.log.length > LOG_SHOWN ? <button type="button" className={styles.more} onClick={() => setAllLog((v) => !v)}>{allLog ? 'Show less' : `Show all ${p.log.length}`}</button> : null}
        </div>

        <div className={styles.panel}>
          <header>Checklist <span className={styles.muted} style={{ fontWeight: 400 }}>D01 agreement · D03 settings · D04 Permissions Map · D09 Readiness</span></header>
          {PHASES.map((ph) => {
            const done = ph.items.filter((i) => p.checks[i.key]).length;
            const current = next?.phase.n === ph.n;
            return (
              <details key={`${ph.n}${current ? 'c' : ''}`} className={styles.phaseBox} open={current}>
                <summary className={styles.phase}><span>Phase {ph.n} · {ph.title}</span><span>{done === ph.items.length ? 'Done' : `${done} of ${ph.items.length}`}</span></summary>
                <ul className={styles.list}>
                  {ph.items.map((i) => {
                    const at = p.checks[i.key];
                    return (
                      <li key={i.key}>
                        <button type="button" className={`${styles.check} ${at ? styles.on : ''}`} disabled={busy || !!at} aria-label={`${at ? 'Done' : 'Mark done'}: ${i.text}`} onClick={() => run({ op: 'check', key: i.key, date: today })}>{at ? <Tick /> : null}</button>
                        <span className={styles.grow}>{i.text}</span>
                        {at ? <span className={styles.when}>{day(at, today)}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </details>
            );
          })}
        </div>

        <div className={styles.panel}>
          <header>Messages to copy <span className={styles.muted} style={{ fontWeight: 400 }}>In the owner&apos;s language. Complete the [brackets] before sending.</span></header>
          {messages.map((m) => (
            <details className={styles.msg} key={m.key}>
              <summary><b>{m.title}</b><span className={styles.sub}>{m.when}</span><span className={styles.chips}>{channels(m.channel).map((ch) => <i key={ch} className={styles.chip}>{ch}</i>)}</span></summary>
              <div className={styles.text}>
                <span className={styles.sub}>{m.channel}</span>
                {m.subject ? <pre>{m.subject}</pre> : null}
                <pre>{m.body}</pre>
                <div style={{ display: 'flex', gap: 6 }}>
                  {m.subject ? <Copy text={m.subject} label="Copy subject" /> : null}
                  <Copy text={m.body} label="Copy message" />
                </div>
              </div>
            </details>
          ))}
        </div>

        {error || undoable ? (
          <div className={`${styles.toast} ${error ? styles.toastErr : ''}`} role={error ? 'alert' : 'status'}>
            <span>{error || 'Saved.'}</span>
            {error ? <button type="button" onClick={() => setError('')}>Dismiss</button> : <button type="button" disabled={busy} onClick={() => run({ op: 'undo' })}>Undo</button>}
          </div>
        ) : null}
      </div>
      )}
    </>
  );
}
