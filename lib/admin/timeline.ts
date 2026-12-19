// A property's operational timeline: what happened (the log), what was delivered (reports) and the milestones, newest first.
// Also where a recurring routine sends you: the property's tab for that week or month. Pure functions, no I/O.
import type { Entry } from './entries';
import { weekLabel, weekEndOf, type FridayFile } from './friday';
import { monthLabel, shiftMonth, type MonthlyFile } from './monthly';
import { MILESTONES, fromDay, toDay, type Onboarding } from './onboarding';
import type { RoutineItem } from './routines';

export type ReportTab = 'friday' | 'monthly';

export interface TimelineEvent {
  id: string;
  date: string; // YYYY-MM-DD
  kind: 'report' | 'milestone';
  title: string;
  detail: string;
  tab?: ReportTab; // reports link to their tab
  period?: string; // the week end or the month
}

const STATUS_WORD = { draft: 'Draft saved', ready: 'Ready to send', sent: 'Sent' } as const;
const dayOf = (iso: string) => iso.slice(0, 10);

/** Reports that left draft, and the go-live date (the other milestones have their own panel). Entries are shown by the log itself. */
export function timelineEvents(input: { onboarding?: Onboarding | null; fridays: FridayFile[]; monthlies: MonthlyFile[] }): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  for (const m of MILESTONES) {
    const date = input.onboarding?.milestones[m.key];
    if (date && m.key === 'live') out.push({ id: `ms-${m.key}`, date, kind: 'milestone', title: m.key === 'live' ? 'Went live' : m.label, detail: m.key === 'live' ? 'Listing published and bookable' : '' });
  }
  for (const f of input.fridays) {
    if (f.status === 'draft') continue;
    const at = f.status === 'sent' ? f.sentAt : f.readyAt;
    out.push({ id: `ff-${f.weekEnd}`, date: dayOf(at ?? f.updatedAt), kind: 'report', title: 'Friday File', detail: `${weekLabel(f.weekEnd)} · ${STATUS_WORD[f.status]}`, tab: 'friday', period: f.weekEnd });
  }
  for (const f of input.monthlies) {
    if (f.status === 'draft') continue;
    const at = f.status === 'sent' ? f.sentAt : f.readyAt;
    out.push({ id: `mo-${f.month}`, date: dayOf(at ?? f.updatedAt), kind: 'report', title: 'Monthly Owner Report', detail: `${monthLabel(f.month, 'en')} · ${STATUS_WORD[f.status]}`, tab: 'monthly', period: f.month });
  }
  return out;
}

export interface TimelineRow { key: string; date: string; sort: string; entry?: Entry; event?: TimelineEvent }
export interface TimelineGroup { month: string; label: string; rows: TimelineRow[] }

/** Entries and events together, newest first, grouped by month. */
export function groupTimeline(entries: Entry[], events: TimelineEvent[]): TimelineGroup[] {
  const rows: TimelineRow[] = [
    ...entries.map((e) => ({ key: `e-${e.id}`, date: e.date, sort: `${e.date}|${e.createdAt}`, entry: e })),
    ...events.map((ev) => ({ key: ev.id, date: ev.date, sort: `${ev.date}|~`, event: ev })),
  ].sort((a, b) => b.sort.localeCompare(a.sort));
  const groups: TimelineGroup[] = [];
  for (const r of rows) {
    const month = r.date.slice(0, 7);
    let g = groups[groups.length - 1];
    if (!g || g.month !== month) { g = { month, label: monthLabel(month, 'en'), rows: [] }; groups.push(g); }
    g.rows.push(r);
  }
  return groups;
}

export type ReportStatus = 'none' | 'draft' | 'ready' | 'sent';

export interface DueReport { tab: ReportTab; period: string; title: string; label: string; status: ReportStatus }

/** What is waiting for this property now: last week's Friday File and last month's report, until they are sent. */
export function dueReports(input: { today: string; live?: string; fridays: FridayFile[]; monthlies: MonthlyFile[] }): DueReport[] {
  if (!input.live) return [];
  const out: DueReport[] = [];
  const weekEnd = weekEndOf(input.today);
  if (toDay(input.live) <= toDay(weekEnd)) {
    const f = input.fridays.find((x) => x.weekEnd === weekEnd);
    if (f?.status !== 'sent') out.push({ tab: 'friday', period: weekEnd, title: 'Friday File', label: weekLabel(weekEnd), status: f?.status ?? 'none' });
  }
  const month = shiftMonth(input.today.slice(0, 7), -1);
  const monthEndDay = toDay(`${shiftMonth(month, 1)}-01`) - 1;
  if (toDay(input.live) <= monthEndDay) {
    const f = input.monthlies.find((x) => x.month === month);
    if (f?.status !== 'sent') out.push({ tab: 'monthly', period: month, title: 'Monthly Owner Report', label: monthLabel(month, 'en'), status: f?.status ?? 'none' });
  }
  return out;
}

/** Where a routine row sends you, when it is about a report. */
export function reportHref(item: Pick<RoutineItem, 'key' | 'period' | 'propertyId'>): string | undefined {
  if (!item.propertyId) return undefined;
  const base = `/admin/properties/${item.propertyId}`;
  if (item.key === 'prepFriday' || item.key === 'sendFriday') {
    // the routine period is the Monday of the week the file goes out: the week it covers ends that Thursday
    const weekEnd = fromDay(toDay(item.period) + 3);
    return `${base}?tab=friday&week=${weekEnd}`;
  }
  if (item.key === 'monthlyReport') return `${base}?tab=monthly&month=${shiftMonth(item.period, -1)}`;
  return undefined;
}
