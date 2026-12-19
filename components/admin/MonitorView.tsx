'use client';

import { useCallback, useEffect, useState } from 'react';
import { ackAlertIn, ackRunIn, failureSummary, isFailed, runLabel } from '@/lib/admin/runs';
import {
  averageDuration,
  filterAlerts,
  health,
  leadStats,
  type AlertFilter,
} from '@/lib/admin/summary';
import { formatClock, formatDay, formatDuration, formatSpan, formatTime } from '@/lib/admin/time';
import type { AlertItem, Run, RunStage, Snapshot } from '@/lib/admin/types';
import styles from './MonitorView.module.css';

const POLL_MS = 30_000;

function ExternalIcon() {
  return (
    <svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3H3v10h10v-3M9 3h4v4M13 3L7 9" />
    </svg>
  );
}

function stageTitle(s: RunStage): string {
  const extra = [
    s.failedSteps.length ? `failed: ${s.failedSteps.join(', ')}` : '',
    s.warnSteps.length ? `optional step failed: ${s.warnSteps.join(', ')}` : '',
  ].filter(Boolean);
  return [`${s.name}: ${s.status}`, ...extra].join(' · ');
}

function runPill(run: Run): string {
  if (run.status === 'SUCCEEDED') return styles.ok;
  if (run.status === 'RUNNING') return styles.run;
  return styles.crit;
}

export default function MonitorView({ initial }: { initial: Snapshot }) {
  const [snap, setSnap] = useState(initial);
  const [filter, setFilter] = useState<AlertFilter>('open');
  const [now, setNow] = useState<number | null>(null); // client clock, set after mount
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [offline, setOffline] = useState(false);
  const [ackError, setAckError] = useState<'alert' | 'run' | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/monitor', { cache: 'no-store' });
      if (res.status === 401) {
        window.location.href = '/admin/login';
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setSnap((await res.json()) as Snapshot);
      setFetchedAt(Date.now());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    setNow(Date.now());
    setFetchedAt(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  async function acknowledge(what: 'alert' | 'run', id: string) {
    setAckError(null);
    setSnap((s) => (what === 'run' ? ackRunIn(s, id) : ackAlertIn(s, id)));
    try {
      const res = await fetch(what === 'run' ? '/api/admin/runs/ack' : '/api/admin/alerts/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(what === 'run' ? { name: id } : { sk: id }),
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      setAckError(what);
      void refresh(); // put it back as it really is
    }
  }

  // Everything below derives from the snapshot clock, so the server and the client render the same.
  const snapNow = new Date(snap.generatedAt);
  const h = health(snap.alerts);
  const leads = leadStats(snap.alerts, snapNow);
  const avg = averageDuration(snap.runs, snapNow);
  const last = snap.runs[0];
  const sheet = snap.callSheet;
  const rows = filterAlerts(snap.alerts, filter);
  const untilNext = now ? Math.max(0, (Date.parse(snap.nextRunAt) - now) / 1000) : null;
  const updatedAgo = now && fetchedAt ? Math.max(0, Math.round((now - fetchedAt) / 1000)) : null;

  return (
    <>
      <div className={styles.top}>
        <h1>Monitor</h1>
        <span className={styles.live}>
          <i className={`${styles.dot} ${offline ? styles.warn : styles.ok}`} />
          {offline ? 'Offline · retrying' : `Live${updatedAgo !== null ? ` · updated ${updatedAgo} s ago` : ''}`}
        </span>
      </div>

      <div className={styles.body}>
        <div className={`${styles.status} ${h.level === 'critical' ? '' : h.level === 'attention' ? styles.statusWarn : styles.statusOk}`}>
          <i className={`${styles.dot} ${h.level === 'critical' ? styles.crit : h.level === 'attention' ? styles.warn : styles.ok}`} />
          {h.level === 'critical' ? 'Needs attention' : h.level === 'attention' ? 'Attention' : 'All systems operational'}
          <small>
            {h.level === 'ok' ? 'No open alerts' : `${h.critical} critical · ${h.other} other open`}
          </small>
        </div>

        <div className={styles.tiles}>
          <div className={styles.tile}>
            <span>Leads in call sheet</span>
            <b>
              {sheet ? sheet.leads.toLocaleString('en-US') : '—'}
              {!!sheet?.change && (
                <em title="Change since the previous call sheet">
                  {sheet.change > 0 ? '+' : '−'}
                  {Math.abs(sheet.change).toLocaleString('en-US')}
                </em>
              )}
            </b>
            <small>
              {sheet
                ? `${sheet.units.toLocaleString('en-US')} units · ${formatDay(sheet.publishedAt)}`
                : (snap.errors.callSheet ?? 'Shown after the next run')}
            </small>
          </div>
          <div className={styles.tile}>
            <span>Last run</span>
            <b className={last && isFailed(last) && !last.acknowledged ? styles.textCrit : ''}>
              {last ? runLabel(last) : '—'}
            </b>
            <small>
              {last ? formatTime(last.startedAt) : 'No runs yet'}
              {last?.acknowledged ? ' · acknowledged' : ''}
            </small>
          </div>
          <div className={styles.tile}>
            <span>Duration</span>
            <b>{last?.durationSec != null ? formatDuration(last.durationSec) : last ? 'Running' : '—'}</b>
            <small>{avg !== null ? `4-week avg ${formatDuration(avg)}` : 'No successful runs yet'}</small>
          </div>
          <div className={styles.tile}>
            <span>Next run</span>
            <b>{formatDay(snap.nextRunAt)}</b>
            <small>{formatClock(snap.nextRunAt)}{untilNext !== null ? ` · in ${formatSpan(untilNext)}` : ''}</small>
          </div>
          <div className={styles.tile}>
            <span>Leads with listing</span>
            <b>{leads.last7d}</b>
            <small>last 7 days · {leads.unreviewed} unreviewed</small>
          </div>
        </div>

        <section className={styles.panel} aria-labelledby="alerts-h">
          <header>
            <span id="alerts-h">Alerts</span>
            <span className={styles.seg} role="group" aria-label="Filter alerts">
              {(
                [
                  ['open', 'Open'],
                  ['all', 'All'],
                  ['lead', 'Leads'],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" className={filter === value ? styles.on : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                  {label}
                </button>
              ))}
            </span>
          </header>
          {snap.errors.alerts && <div className={styles.note + ' ' + styles.pad}>{snap.errors.alerts}</div>}
          {ackError === 'alert' && <div className={styles.note + ' ' + styles.pad}>Could not acknowledge that alert. Try again.</div>}
          {!snap.errors.alerts && rows.length === 0 && (
            <div className={styles.note + ' ' + styles.pad}>
              {filter === 'lead' ? 'No leads yet.' : filter === 'open' ? 'No open alerts. All clear.' : 'No alerts yet.'}
            </div>
          )}
          {rows.map((a: AlertItem) => (
            <div key={a.sk} className={`${styles.row} ${a.status === 'acknowledged' ? styles.acked : ''}`}>
              <i className={`${styles.dot} ${a.severity === 'critical' ? styles.crit : a.severity === 'warning' ? styles.warn : styles.info}`} />
              <div>
                <div className={styles.title}>
                  {a.title} <span className={styles.chip}>{kindLabel(a.kind)}</span>
                </div>
                <div className={styles.sub}>
                  {formatTime(a.ts)}
                  {a.detail ? ` · ${a.detail}` : ''}
                </div>
              </div>
              <div className={styles.acts}>
                {a.links.map((l) => (
                  <a key={l.url} className={styles.btn} href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.label} <ExternalIcon />
                  </a>
                ))}
                {a.status === 'open' ? (
                  <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={() => void acknowledge('alert', a.sk)}>
                    Acknowledge
                  </button>
                ) : (
                  <span className={styles.note} title={a.ackedBy ? `by ${a.ackedBy}` : undefined}>
                    Acknowledged
                  </span>
                )}
              </div>
            </div>
          ))}
        </section>

        <section className={styles.panel} aria-labelledby="runs-h">
          <header>
            <span id="runs-h">Pipeline runs</span>
            <span className={styles.note}>Each bar is a stage, in order. Hover for details.</span>
          </header>
          {snap.errors.runs && <div className={styles.note + ' ' + styles.pad}>{snap.errors.runs}</div>}
          {ackError === 'run' && <div className={styles.note + ' ' + styles.pad}>Could not acknowledge that run. Try again.</div>}
          {!snap.errors.runs && snap.runs.length === 0 && <div className={styles.note + ' ' + styles.pad}>No runs yet.</div>}
          {snap.runs.length > 0 && (
            <div className={styles.scroll}>
              <table className={styles.runs}>
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Started</th>
                    <th>Duration</th>
                    <th>Stages</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {snap.runs.map((r) => {
                    const warn = r.stages.flatMap((s) => s.warnSteps);
                    const reason = failureSummary(r);
                    return (
                      <tr key={r.name} className={r.acknowledged ? styles.acked : ''}>
                        <td>
                          <span className={`${styles.pill} ${runPill(r)}`}>
                            <i />
                            {runLabel(r)}
                          </span>
                        </td>
                        <td>{formatTime(r.startedAt)}</td>
                        <td className={styles.num}>{r.durationSec != null ? formatDuration(r.durationSec) : '—'}</td>
                        <td>
                          <span className={styles.stages}>
                            {r.stages.map((s) => (
                              <i key={s.name} className={styles[`stage_${s.status}`]} title={stageTitle(s)} />
                            ))}
                          </span>
                          {warn.length > 0 && <div className={styles.warnNote}>Optional step failed: {warn.join(', ')}</div>}
                        </td>
                        <td>
                          <div className={styles.runActs}>
                            <a className={`${styles.btn} ${reason ? '' : styles.ghost}`} href={r.url} target="_blank" rel="noopener noreferrer">
                              {reason ?? 'View in AWS'} <ExternalIcon />
                            </a>
                            {r.acknowledged ? (
                              <span className={styles.note} title={r.ackedBy ? `by ${r.ackedBy}` : undefined}>
                                Acknowledged
                              </span>
                            ) : (
                              isFailed(r) && (
                                <button
                                  type="button"
                                  className={`${styles.btn} ${styles.ghost}`}
                                  aria-label={`Acknowledge the run of ${formatTime(r.startedAt)}`}
                                  onClick={() => void acknowledge('run', r.name)}
                                >
                                  Acknowledge
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function kindLabel(kind: AlertItem['kind']): string {
  switch (kind) {
    case 'ecs_task':
      return 'ECS task';
    case 'pipeline':
      return 'Pipeline';
    case 'earnings_gap':
      return 'Earnings Gap';
    case 'lead':
      return 'Lead';
    default:
      return 'Other';
  }
}
