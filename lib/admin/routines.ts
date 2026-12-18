// Routines from the Operations Playbook: what repeats every week, month and quarter. Pure functions, no I/O.
// Each routine has a due date. Today shows it from its start date until it is done, and flags it overdue once
// its due date has passed. A routine that is still open stays visible for a week after its period ends.
import { fromDay, toDay } from './onboarding';

export type Scope = 'portfolio' | 'property';

import type { Onboarding } from './onboarding';

export interface RoutineDef {
  key: string;
  title: string;
  hint: string; // what to do, in one line
  when: string; // the rhythm, for people
  scope: Scope; // portfolio: once; property: once per live property
  freq: 'week' | 'month' | 'quarter';
  /** Offsets from the first day of the period (Monday for weeks, day 1 for months), or a rule. */
  due: number | 'firstBusinessDay' | 'firstMonday';
}

export const ROUTINES: RoutineDef[] = [
  { key: 'pricing', title: 'Pricing review', hint: 'Pickup, next 30 to 90 days, gaps, events, comp set, overrides, floor. Log the changes for the Friday File.', when: 'Every Monday', scope: 'property', freq: 'week', due: 0 },
  { key: 'bench', title: 'Bench capacity check', hint: 'Safe capacity on the busiest upcoming Saturday against booked turnovers.', when: 'Every Monday', scope: 'portfolio', freq: 'week', due: 0 },
  { key: 'roster', title: 'Guest Desk roster', hint: 'Confirm every block next week is covered and test the phone alerts.', when: 'Every Monday', scope: 'portfolio', freq: 'week', due: 0 },
  { key: 'prepFriday', title: 'Prepare the Friday File', hint: 'Pull the week from the log, response times, compliance line and "Needs your decision".', when: 'Every Thursday', scope: 'property', freq: 'week', due: 3 },
  { key: 'sendFriday', title: 'Send the Friday File', hint: 'Email the PDF with a WhatsApp heads-up, even in a quiet week. Save a copy in folder 07.', when: 'Every Friday', scope: 'property', freq: 'week', due: 4 },
  { key: 'coi', title: 'Vendor insurance check', hint: 'Pause new jobs for any vendor with an expired certificate.', when: 'First business day', scope: 'portfolio', freq: 'month', due: 'firstBusinessDay' },
  { key: 'compliance', title: 'Compliance check', hint: 'Permit number on every live listing, and the next 90 days of renewal dates.', when: 'First business day', scope: 'portfolio', freq: 'month', due: 'firstBusinessDay' },
  { key: 'responseLog', title: 'Close the response-time log', hint: 'Last month from the messaging export. Credit if a standard was missed.', when: 'First business day', scope: 'portfolio', freq: 'month', due: 'firstBusinessDay' },
  { key: 'improvement', title: 'Improvement review', hint: 'Owner messages, reviews and incidents: fix the most common problem. Referral rate and churn.', when: 'First Monday', scope: 'portfolio', freq: 'month', due: 'firstMonday' },
  { key: 'taxReports', title: 'Download tax and earnings reports', hint: "Last month's reports from each platform, for every property.", when: 'By the 5th', scope: 'portfolio', freq: 'month', due: 4 },
  { key: 'monthlyReport', title: 'Monthly Performance Report', hint: 'Three pages, with the referral line. Email the PDF with a WhatsApp heads-up.', when: 'By the 10th', scope: 'property', freq: 'month', due: 9 },
  { key: 'invoice', title: 'Operating-cost invoice', hint: 'Costs at cost with every receipt, net of credits. Due 10 days after sending.', when: 'By the 10th', scope: 'property', freq: 'month', due: 9 },
  { key: 'propertyFile', title: 'Update the Property File', hint: 'Report and statement to folder 07, receipts to 04, inventory to 03, dates checked.', when: 'By the 15th', scope: 'property', freq: 'month', due: 14 },
  { key: 'pricingQuarter', title: 'Quarterly pricing review', hint: 'Reset base, min and max for the season, refresh the comp set and the events calendar.', when: 'First week of Jan, Apr, Jul, Oct', scope: 'property', freq: 'quarter', due: 6 },
  { key: 'benchReview', title: 'Vendor bench review', hint: 'Check every certificate, call each backup cleaner, refresh peak capacity and rates.', when: 'First week of Jan, Apr, Jul, Oct', scope: 'portfolio', freq: 'quarter', due: 6 },
  { key: 'complianceReview', title: 'Compliance rules review', hint: 'Re-verify rates, fees and rules at the source and update the calendar.', when: 'First week of Jan, Apr, Jul, Oct', scope: 'portfolio', freq: 'quarter', due: 6 },
];
const KEYS = new Set(ROUTINES.map((r) => r.key));
export const isRoutineKey = (k: string) => KEYS.has(k);

const GRACE = 7; // days an open routine stays visible after its period ends

// Days are counted from 1970-01-01 (a Thursday), as in onboarding.ts.
const dow = (n: number) => (n + 4) % 7; // 0 Sunday .. 6 Saturday
const mondayOf = (n: number) => n - ((dow(n) + 6) % 7);
const monthStart = (y: number, m: number) => toDay(`${y}-${String(m).padStart(2, '0')}-01`);
const nextMonth = (y: number, m: number): [number, number] => (m === 12 ? [y + 1, 1] : [y, m + 1]);
const prevMonth = (y: number, m: number): [number, number] => (m === 1 ? [y - 1, 12] : [y, m - 1]);

export const routineId = (key: string, period: string, propertyId?: string) => `${key}:${period}:${propertyId ?? 'all'}`;

export interface RoutineItem {
  id: string;
  key: string;
  title: string;
  hint: string;
  when: string;
  period: string; // week: Monday's date; month and quarter: YYYY-MM
  propertyId?: string;
  start: string;
  due: string;
  state: 'overdue' | 'today' | 'soon';
  done: boolean;
}

/**
 * The routines to show today. `live` maps each live property to its go-live date; `done` holds finished ids.
 * Weekly routines apply to properties live by the due date, monthly and quarterly ones to properties live
 * before the month began (the first report covers the first full month).
 */
export function routinesFor(input: { today: string; live: Record<string, string>; done: Set<string> | string[] }): RoutineItem[] {
  const today = toDay(input.today);
  const done = input.done instanceof Set ? input.done : new Set(input.done);
  const out: RoutineItem[] = [];

  const push = (r: RoutineDef, period: string, start: number, due: number, end: number, monthFirst?: number) => {
    if (today < start || today > end + GRACE) return;
    const targets: (string | undefined)[] =
      r.scope === 'portfolio'
        ? [undefined]
        : Object.entries(input.live)
            .filter(([, liveDate]) => (monthFirst === undefined ? toDay(liveDate) <= due : toDay(liveDate) < monthFirst))
            .map(([id]) => id);
    for (const propertyId of targets) {
      const id = routineId(r.key, period, propertyId);
      out.push({
        id, key: r.key, title: r.title, hint: r.hint, when: r.when, period, propertyId,
        start: fromDay(start), due: fromDay(due), done: done.has(id),
        state: today > due ? 'overdue' : today === due ? 'today' : 'soon',
      });
    }
  };

  // Weeks: this one and last (an open routine from last week stays visible and overdue).
  for (const monday of [mondayOf(today), mondayOf(today) - 7]) {
    for (const r of ROUTINES.filter((x) => x.freq === 'week')) push(r, fromDay(monday), monday + (r.due as number), monday + (r.due as number), monday + 6);
  }

  // Months and quarters: this one and last.
  const [y0, m0] = fromDay(today).split('-').map(Number);
  const months: [number, number][] = [[y0, m0], prevMonth(y0, m0)];
  for (const [y, m] of months) {
    const first = monthStart(y, m);
    const [ny, nm] = nextMonth(y, m);
    const last = monthStart(ny, nm) - 1;
    const businessDay = [0, 1, 2, 3, 4].map((i) => first + i).find((d) => dow(d) >= 1 && dow(d) <= 5)!;
    const firstMonday = [0, 1, 2, 3, 4, 5, 6].map((i) => first + i).find((d) => dow(d) === 1)!;
    const period = fromDay(first).slice(0, 7);
    for (const r of ROUTINES.filter((x) => x.freq === 'month')) {
      const due = r.due === 'firstBusinessDay' ? businessDay : r.due === 'firstMonday' ? firstMonday : first + r.due;
      push(r, period, first, due, last, first);
    }
    if ([1, 4, 7, 10].includes(m)) {
      for (const r of ROUTINES.filter((x) => x.freq === 'quarter')) push(r, period, first, first + (r.due as number), first + (r.due as number), first);
    }
  }

  const rank = { overdue: 0, today: 1, soon: 2 } as const;
  return out.sort((a, b) => Number(a.done) - Number(b.done) || rank[a.state] - rank[b.state] || a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
}

export interface RoutineGroup {
  id: string;
  key: string;
  title: string;
  hint: string;
  when: string;
  period: string;
  due: string;
  /** The most urgent state among the rows still open. */
  state: RoutineItem['state'];
  rows: RoutineItem[];
  total: number;
  doneCount: number;
  complete: boolean;
  /** One row for the whole portfolio, nothing to expand. */
  portfolio: boolean;
}

const RANK = { overdue: 0, today: 1, soon: 2 } as const;

/** One group per routine and period, with a progress count over its properties. Open and urgent groups first. */
export function groupRoutines(items: RoutineItem[]): RoutineGroup[] {
  const map = new Map<string, RoutineGroup>();
  for (const i of items) {
    const id = `${i.key}:${i.period}`;
    let g = map.get(id);
    if (!g) {
      g = { id, key: i.key, title: i.title, hint: i.hint, when: i.when, period: i.period, due: i.due, state: 'soon', rows: [], total: 0, doneCount: 0, complete: false, portfolio: !i.propertyId };
      map.set(id, g);
    }
    g.rows.push(i);
  }
  const groups = [...map.values()];
  for (const g of groups) {
    g.total = g.rows.length;
    g.doneCount = g.rows.filter((r) => r.done).length;
    g.complete = g.doneCount === g.total;
    const open = g.rows.filter((r) => !r.done);
    g.state = (open.length ? open : g.rows).reduce<RoutineItem['state']>((w, r) => (RANK[r.state] < RANK[w] ? r.state : w), 'soon');
  }
  return groups.sort((a, b) => Number(a.complete) - Number(b.complete) || RANK[a.state] - RANK[b.state] || a.due.localeCompare(b.due) || a.title.localeCompare(b.title));
}

/** Go-live date per property, from the onboardings that reached Live. */
export const liveDates = (onboardings: Onboarding[]): Record<string, string> =>
  Object.fromEntries(onboardings.filter((o) => o.milestones.live).map((o) => [o.propertyId, o.milestones.live as string]));
