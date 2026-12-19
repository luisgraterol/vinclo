// Time helpers for the admin. Times are shown in Venezuela time (UTC-4 all year), where the team works.

export const DISPLAY_TZ = 'America/Caracas';
/** The pipeline's schedule; keep in step with `pipeline` in infra/live/prod/us-east-1/tasks/terragrunt.hcl. */
const PIPELINE_START = Date.parse('2026-12-21T11:00:00Z');
const PIPELINE_INTERVAL_MS = 3 * 86400000;

const dtf = new Intl.DateTimeFormat('en-US', {
  timeZone: DISPLAY_TZ,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parts(d: Date): Record<string, string> {
  return Object.fromEntries(dtf.formatToParts(d).map((p) => [p.type, p.value]));
}

/** "8:42 VET" */
export function formatClock(iso: string): string {
  const p = parts(new Date(iso));
  return `${Number(p.hour)}:${p.minute} VET`;
}

/** "Mon Dec 15, 8:42 VET" */
export function formatTime(iso: string): string {
  const p = parts(new Date(iso));
  return `${p.weekday} ${p.month} ${p.day}, ${formatClock(iso)}`;
}

/** "Mon Dec 15" */
export function formatDay(iso: string): string {
  const p = parts(new Date(iso));
  return `${p.weekday} ${p.month} ${p.day}`;
}

/** "1h 42m", "12m", "45s" */
export function formatDuration(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/** "4d 11h", "3h 20m", "12m" for a time span in seconds. */
export function formatSpan(sec: number): string {
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))}m`;
  const h = Math.floor(sec / 3600);
  if (h < 24) return `${h}h ${Math.round((sec % 3600) / 60)}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Next run of the pipeline after `now`: every 3 days, counted from its first run. */
export function nextPipelineRun(now: Date): Date {
  const runs = Math.floor((now.getTime() - PIPELINE_START) / PIPELINE_INTERVAL_MS) + 1;
  return new Date(PIPELINE_START + Math.max(0, runs) * PIPELINE_INTERVAL_MS);
}
