// Time helpers for the admin. Times are shown in Venezuela time (UTC-4 all year), where the team works.

export const DISPLAY_TZ = 'America/Caracas';
/** Zone of the pipeline's weekly schedule; only used to work out the next run. */
const SCHEDULE_TZ = 'America/Chicago';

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

function offsetMs(at: Date): number {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: SCHEDULE_TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at.getTime();
}

/** Converts a Chicago wall-clock time to a UTC Date. */
function chicagoToUtc(y: number, m: number, d: number, h: number): Date {
  const guess = Date.UTC(y, m - 1, d, h, 0, 0);
  const first = guess - offsetMs(new Date(guess));
  return new Date(guess - offsetMs(new Date(first)));
}

/** Next run of the weekly schedule (cron "0 5 ? * MON *", America/Chicago) after `now`. */
export function nextWeeklyRun(now: Date): Date {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: SCHEDULE_TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  });
  for (let i = 0; i <= 8; i++) {
    const day = new Date(now.getTime() + i * 86400000);
    const p = Object.fromEntries(f.formatToParts(day).map((x) => [x.type, x.value]));
    if (p.weekday !== 'Mon') continue;
    const at = chicagoToUtc(Number(p.year), Number(p.month), Number(p.day), 5);
    if (at.getTime() > now.getTime()) return at;
  }
  throw new Error('no next run found');
}
