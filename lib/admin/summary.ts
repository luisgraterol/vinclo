import type { AlertItem, Run } from './types';

// Derived numbers for the Monitor tiles and status banner. They take `now` from the snapshot so
// server and client render the same thing.

export type Health = 'critical' | 'attention' | 'ok';

export function openAlerts(alerts: AlertItem[]): AlertItem[] {
  return alerts.filter((a) => a.status === 'open');
}

export function health(alerts: AlertItem[]): { level: Health; critical: number; other: number } {
  const open = openAlerts(alerts).filter((a) => a.kind !== 'lead'); // a new lead is not a problem
  const critical = open.filter((a) => a.severity === 'critical').length;
  const other = open.length - critical;
  return { level: critical ? 'critical' : other ? 'attention' : 'ok', critical, other };
}

export function leadStats(alerts: AlertItem[], now: Date): { last7d: number; unreviewed: number } {
  const since = now.getTime() - 7 * 86400000;
  const leads = alerts.filter((a) => a.kind === 'lead' && new Date(a.ts).getTime() >= since);
  return { last7d: leads.length, unreviewed: leads.filter((a) => a.status === 'open').length };
}

/** Average duration (seconds) of the successful runs of the last 28 days, or null. */
export function averageDuration(runs: Run[], now: Date): number | null {
  const since = now.getTime() - 28 * 86400000;
  const ok = runs.filter(
    (r) =>
      r.status === 'SUCCEEDED' && r.durationSec !== null && new Date(r.startedAt).getTime() >= since,
  );
  if (!ok.length) return null;
  return ok.reduce((sum, r) => sum + (r.durationSec ?? 0), 0) / ok.length;
}

export type AlertFilter = 'open' | 'all' | 'lead';

export function filterAlerts(alerts: AlertItem[], filter: AlertFilter): AlertItem[] {
  if (filter === 'open') return openAlerts(alerts);
  if (filter === 'lead') return alerts.filter((a) => a.kind === 'lead');
  return alerts;
}
