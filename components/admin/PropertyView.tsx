'use client';

import { useMemo, useState } from 'react';
import { addressLine, bedBathLine, type Owner, type Property } from '@/lib/admin/model';
import { MILESTONES, PHASES, clock, nextStep, progress, type Onboarding, type Op } from '@/lib/admin/onboarding';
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
};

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

export default function PropertyView({ initial, property, owner, today }: { initial: Onboarding; property: Property; owner: Owner; today: string }) {
  const [p, setP] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const c = useMemo(() => clock(p, today), [p, today]);
  const pill = clockPill(c);
  const next = nextStep(p);
  const pr = progress(p);
  const open = p.pauses.find((x) => !x.to);
  const messages = useMemo(() => messagesFor(p, owner, property, today), [p, owner, property, today]);

  async function run(op: Op): Promise<boolean> {
    setBusy(true);
    setError('');
    const res = await fetch(`/api/admin/properties/${property.id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) { setP((await res.json()).onboarding); return true; }
    const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    setError((code && ERRORS[code]) || 'Could not save. Try again.');
    return false;
  }

  const title = property.unit ? `${property.address}, ${property.unit}` : property.address;
  return (
    <>
      <div className={styles.top}>
        <h1><a href="/admin/properties">Properties</a> / <span>{title}</span></h1>
        <span className={`${styles.pill} ${styles[pill.cls]}`}><i />{pill.label}</span>
      </div>
      <div className={styles.body}>
        <div className={styles.tiles}>
          <div className={styles.tile}><span>Day</span><b className={styles[pill.cls === 'mute' ? 'muted' : pill.cls]}>{c.started ? `${c.day} of 14` : '·'}</b><small>{c.started ? (c.finished ? 'at go-live' : 'minus paused days') : 'Day 0 not set'}</small></div>
          <div className={styles.tile}><span>{c.finished ? 'Guarantee' : 'Launch by'}</span><b className={c.finished ? (c.met ? styles.ok : styles.crit) : undefined}>{c.finished ? (c.met ? 'Met' : 'Missed') : (c.deadline ?? '·')}</b><small>{c.finished ? 'live in ≤ 14 days' : c.daysLeft !== undefined ? `${c.daysLeft} days left` : 'starts at Day 0'}</small></div>
          <div className={styles.tile}><span>Paused</span><b>{c.paused} days</b><small>{open ? 'clock paused now' : `${p.pauses.length} pauses`}</small></div>
          <div className={styles.tile}><span>Checklist</span><b>{pr.done} of {pr.total}</b><small>{p.express ? 'Express track' : 'Standard track'}</small></div>
        </div>

        <div className={`${styles.panel} ${styles.two}`} style={{ gap: 0 }}>
          <div className={styles.pad}>
            <div className={styles.sub}>Property</div>
            <div>{addressLine(property)}</div>
            <div className={styles.sub}>{[bedBathLine(property), property.approvalLimit !== undefined ? `Approval limit $${property.approvalLimit}` : '', property.priceFloor !== undefined ? `Floor $${property.priceFloor}/night` : ''].filter(Boolean).join(' · ') || 'No details yet'}</div>
          </div>
          <div className={styles.pad} style={{ borderLeft: '1px solid var(--line)' }}>
            <div className={styles.sub}>Owner</div>
            <div>{owner.name} {owner.founder ? <span className={styles.chip}>Founder</span> : null}</div>
            <div className={styles.sub}>{[owner.phone, owner.email, owner.lang === 'es' ? 'Spanish' : 'English'].filter(Boolean).join(' · ')}</div>
          </div>
        </div>

        {error ? <div className={styles.err} role="alert">{error}</div> : null}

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

        <div className={styles.two}>
          <div className={styles.panel}>
            <header>Milestones</header>
            <ul className={styles.list}>
              {MILESTONES.map((m) => {
                const date = p.milestones[m.key];
                const blocked = !date && m.key !== 'signed' && m.key !== 'slotOpened' && !p.milestones.slotOpened;
                return (
                  <li key={m.key}>
                    <span className={styles.grow}>{m.label}{m.hint ? <span className={styles.sub}>{m.hint}</span> : null}</span>
                    {date ? <span className={`${styles.when} ${styles.num}`}>{date}</span>
                      : <button className={styles.btn} disabled={busy || blocked} onClick={() => run({ op: 'milestone', key: m.key, date: today })}>Set today</button>}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className={styles.panel}>
            <header>Clock pauses</header>
            <div className={styles.pad}>
              {open ? (
                <div className={styles.field}>
                  <span><b>Paused since {open.from}</b></span>
                  <span className={styles.sub}>{open.reason}</span>
                  <div><button className={`${styles.btn} ${styles.primary}`} disabled={busy} onClick={() => run({ op: 'endPause', date: today })}>Resume clock today</button></div>
                  <span className={styles.sub}>Tell the owner the same day (pause notice message below).</span>
                </div>
              ) : (
                <form className={styles.field} onSubmit={async (e) => { e.preventDefault(); if (await run({ op: 'startPause', reason, date: today })) setReason(''); }}>
                  <label htmlFor="reason">Pause the clock</label>
                  <input id="reason" className={styles.input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. owner has not approved the Readiness" maxLength={200} disabled={!c.started || c.finished} />
                  <div><button className={styles.btn} disabled={busy || !reason.trim() || !c.started || c.finished}>Pause from today</button></div>
                </form>
              )}
            </div>
            {p.pauses.filter((x) => x.to).length ? (
              <ul className={styles.list}>
                {p.pauses.filter((x) => x.to).map((x, i) => (
                  <li key={i}><span className={styles.grow}>{x.reason}</span><span className={`${styles.when} ${styles.num}`}>{x.from} → {x.to}</span></li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        <div className={styles.panel}>
          <header>Checklist <span className={styles.muted} style={{ fontWeight: 400 }}>Tap a box when the step is done</span></header>
          {PHASES.map((ph) => {
            const done = ph.items.filter((i) => p.checks[i.key]).length;
            return (
              <div key={ph.n}>
                <div className={styles.phase}><span>Phase {ph.n} · {ph.title}</span><span>{done} of {ph.items.length}</span></div>
                <ul className={styles.list}>
                  {ph.items.map((i) => {
                    const at = p.checks[i.key];
                    return (
                      <li key={i.key}>
                        <button type="button" className={`${styles.check} ${at ? styles.on : ''}`} disabled={busy || !!at} aria-label={`${at ? 'Done' : 'Mark done'}: ${i.text}`} onClick={() => run({ op: 'check', key: i.key, date: today })}>{at ? <Tick /> : null}</button>
                        <span className={styles.grow}>{i.text}</span>
                        {at ? <span className={`${styles.when} ${styles.num}`}>{at}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>

        <div className={styles.panel}>
          <header>Messages to copy <span className={styles.muted} style={{ fontWeight: 400 }}>In the owner&apos;s language. Complete the [brackets] before sending.</span></header>
          {messages.map((m) => (
            <details className={styles.msg} key={m.key}>
              <summary><b>{m.title}</b><span className={styles.sub}>{m.when} · {m.channel}</span></summary>
              <div className={styles.text}>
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

        <div className={styles.panel}>
          <header>Log</header>
          <form className={styles.pad} style={{ display: 'flex', gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (await run({ op: 'note', text: note })) setNote(''); }}>
            <input className={styles.input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (dates are never edited, notes explain)" maxLength={500} aria-label="Add a note" />
            <button className={styles.btn} disabled={busy || !note.trim()}>Add</button>
          </form>
          <ul className={styles.list}>
            {[...p.log].reverse().map((l, i) => (
              <li key={i}><span className={styles.grow}>{l.text}<span className={styles.sub}>{l.by}</span></span><span className={`${styles.when} ${styles.num}`}>{l.at.slice(0, 16).replace('T', ' ')}</span></li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
