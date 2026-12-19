// The Friday File: the weekly work report every owner gets (template D20). Pure functions, no I/O.
// The week runs Friday to Thursday and the file goes out on the Friday after, so Thursday's work is never left half done.
// Every table has the same columns and room as the PDF template, so what is edited is what gets printed.
import type { Entry } from './entries';
import { fromDay, toDay } from './onboarding';
import type { Owner, Property } from './model';

export type FridayTableKey = 'stays' | 'turnovers' | 'repairs' | 'pricing' | 'issues' | 'reviews' | 'requests';
export type ColKind = 'text' | 'date' | 'int' | 'money' | 'stars' | 'choice';
export interface Col { key: string; label: string; kind: ColKind; choices?: string[]; max?: number }
export interface TableDef { key: FridayTableKey; title: string; note: string; cols: Col[]; rows: number }

const INSPECTION = ['Passed', 'Issue found, fixed', 'Hold'];
const RECEIPT = ['Attached', 'None'];

/** Columns and number of rows, as laid out in the PDF template. More rows do not fit on the page. */
export const TABLES: TableDef[] = [
  { key: 'stays', title: 'Stays', note: 'Guests who checked in, stayed or checked out this week', rows: 4, cols: [
    { key: 'guest', label: 'Guest', kind: 'text', max: 24 }, { key: 'checkIn', label: 'Check-in', kind: 'date' }, { key: 'checkOut', label: 'Check-out', kind: 'date' },
    { key: 'nights', label: 'Nights', kind: 'int' }, { key: 'guests', label: 'Guests', kind: 'int' }, { key: 'notes', label: 'Notes', kind: 'text', max: 60 } ] },
  { key: 'turnovers', title: 'Turnovers and inspections', note: 'Every clean is inspected and photographed before the next arrival', rows: 4, cols: [
    { key: 'date', label: 'Date', kind: 'date' }, { key: 'cleaner', label: 'Cleaner', kind: 'text', max: 24 }, { key: 'ready', label: 'Ready on time', kind: 'text', max: 24 },
    { key: 'inspection', label: 'Inspection', kind: 'choice', choices: INSPECTION }, { key: 'photos', label: 'Photo record', kind: 'text', max: 24 } ] },
  { key: 'repairs', title: 'Repairs, maintenance and restocks', note: '', rows: 4, cols: [
    { key: 'date', label: 'Date', kind: 'date' }, { key: 'what', label: 'What happened', kind: 'text', max: 40 }, { key: 'did', label: 'What we did', kind: 'text', max: 48 },
    { key: 'who', label: 'Who (trade only)', kind: 'text', max: 20 }, { key: 'cost', label: 'Cost', kind: 'money' }, { key: 'receipt', label: 'Receipt', kind: 'choice', choices: RECEIPT } ] },
  { key: 'pricing', title: 'Pricing and calendar', note: 'What we changed, and why', rows: 4, cols: [
    { key: 'change', label: 'Change', kind: 'text', max: 40 }, { key: 'dates', label: 'Dates affected', kind: 'text', max: 30 }, { key: 'why', label: 'Why', kind: 'text', max: 70 } ] },
  { key: 'issues', title: 'Guest issues handled', note: 'Anything beyond routine questions', rows: 4, cols: [
    { key: 'issue', label: 'Issue', kind: 'text', max: 60 }, { key: 'did', label: 'What we did', kind: 'text', max: 60 }, { key: 'outcome', label: 'Outcome', kind: 'text', max: 60 } ] },
  { key: 'reviews', title: 'Reviews', note: '', rows: 3, cols: [
    { key: 'date', label: 'Date', kind: 'date' }, { key: 'stars', label: 'Stars', kind: 'stars' }, { key: 'said', label: 'What they said', kind: 'text', max: 40 }, { key: 'fix', label: 'Fix made', kind: 'text', max: 24 } ] },
  { key: 'requests', title: 'Your requests', note: 'Date blocks and changes you ask for, done by us so nothing gets overwritten', rows: 3, cols: [
    { key: 'request', label: 'Request', kind: 'text', max: 44 }, { key: 'received', label: 'Received', kind: 'date' }, { key: 'status', label: 'Status', kind: 'text', max: 24 } ] },
];
export const TABLE = Object.fromEntries(TABLES.map((t) => [t.key, t])) as Record<FridayTableKey, TableDef>;

/** One response-time row: [this week, month to date]. */
export type ResponseRow = [string, string];

export interface FridayData {
  summary: string; // up to two lines
  noDecision: boolean; // "Nothing needs you this week."
  decisions: string; // up to two lines, used when noDecision is off
  replyBy: string; // YYYY-MM-DD or ''
  messages: string; // guest messages this week (the tile): from the messaging tool, typed by hand
  tables: Record<FridayTableKey, string[][]>;
  booked: { n30: string; of30: string; n60: string; of60: string; blocked: string }; // nights
  response: { guestsDay: ResponseRow; guestsNight: ResponseRow; owner: ResponseRow };
  weekAhead: string[]; // up to 3 lines
  datesToKnow: string[]; // up to 3 lines
  preparedBy: string;
}

export type FridayStatus = 'draft' | 'ready' | 'sent';
export interface FridayFile {
  propertyId: string;
  weekEnd: string; // the Thursday the week ends on
  data: FridayData;
  status: FridayStatus;
  updatedAt: string;
  by: string;
  readyAt?: string;
  sentAt?: string;
  version: number;
}

export class FridayError extends Error {}

export const emptyFriday = (): FridayData => ({
  summary: '', noDecision: true, decisions: '', replyBy: '', messages: '',
  tables: { stays: [], turnovers: [], repairs: [], pricing: [], issues: [], reviews: [], requests: [] },
  booked: { n30: '', of30: '', n60: '', of60: '', blocked: '' },
  response: { guestsDay: ['', ''], guestsNight: ['', ''], owner: ['', ''] },
  weekAhead: [], datesToKnow: [], preparedBy: 'Rafael Graterol',
});

// ---- Weeks: Friday to Thursday, 0 = Sunday

const dow = (n: number) => (n + 4) % 7;
/** The Thursday a week ends on: the latest Thursday on or before `today`. */
export const weekEndOf = (today: string): string => fromDay(toDay(today) - ((dow(toDay(today)) - 4 + 7) % 7));
export const weekStartOf = (weekEnd: string): string => fromDay(toDay(weekEnd) - 6);
export const shiftWeek = (weekEnd: string, weeks: number): string => fromDay(toDay(weekEnd) + weeks * 7);
export const isWeekEnd = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && fromDay(toDay(iso)) === iso && dow(toDay(iso)) === 4;
/** Monday of the week the Friday File goes out in: the routine period used by "Prepare" and "Send the Friday File". */
export const routineMonday = (weekEnd: string): string => fromDay(toDay(weekEnd) - 3);

/** The first Friday File is for the week that holds go-live (D11: the first Friday after go-live). */
export function firstWeekEnd(liveDate: string): string {
  const n = toDay(liveDate);
  return fromDay(n + ((4 - dow(n) + 7) % 7));
}
export const fileNumber = (liveDate: string, weekEnd: string): number => Math.max(1, Math.round((toDay(weekEnd) - toDay(firstWeekEnd(liveDate))) / 7) + 1);
/** A property gets a file for a week once it is live by the end of it. */
export const includedIn = (liveDate: string | undefined, weekEnd: string) => !!liveDate && toDay(liveDate) <= toDay(weekEnd);

// ---- Wording

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-18 -> "Fri, Dec 18" */
export const dayLabel = (iso: string) => (iso ? `${DAYS[dow(toDay(iso))]}, ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : '');
export const weekLabel = (weekEnd: string) => `${dayLabel(weekStartOf(weekEnd))} to ${dayLabel(weekEnd)}`;
export const ownerShort = (o: Pick<Owner, 'firstName' | 'lastName'>) => `${o.firstName} ${o.lastName.slice(0, 1)}.`.trim();
export const propertyShort = (p: Pick<Property, 'address' | 'unit'>) => `${p.address}${p.unit ? `, ${p.unit}` : ''}`;
export const fileNo = (n: number) => String(n).padStart(3, '0');
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The six numbers on the navy band. Everything but guest messages is counted from the tables. */
export function tiles(d: FridayData): { label: string; value: string }[] {
  const t = d.tables;
  const nights = t.stays.reduce((s, r) => s + (Number(r[3]) || 0), 0);
  const inspected = t.turnovers.filter((r) => r[3] && r[3] !== 'Hold').length;
  return [
    { label: 'Check-ins', value: String(t.stays.length) },
    { label: 'Nights hosted', value: String(nights) },
    { label: 'Turnovers inspected', value: t.turnovers.length ? `${inspected} / ${t.turnovers.length}` : '0' },
    { label: 'Guest messages', value: d.messages || '0' },
    { label: 'Jobs done', value: String(t.repairs.length) },
    { label: 'Price changes', value: String(t.pricing.length) },
  ];
}

// ---- Starting point from the operations log

/** What the log already says about the week: the owner never has to read the log, so it lands in the draft. */
export function prefill(input: { entries: Entry[]; property: Pick<Property, 'approvalLimit'>; weekEnd: string }): Pick<FridayData, 'tables' | 'decisions' | 'noDecision'> {
  const start = toDay(weekStartOf(input.weekEnd)), end = toDay(input.weekEnd);
  const inWeek = input.entries.filter((e) => toDay(e.date) >= start && toDay(e.date) <= end).sort((a, b) => a.date.localeCompare(b.date));
  const tables = emptyFriday().tables;
  for (const e of inWeek) {
    if (e.type === 'turnover') tables.turnovers.push([e.date, '', '', '', '']);
    if (e.type === 'repair' || e.type === 'expense') tables.repairs.push([e.date, e.text, '', e.type === 'expense' ? 'Vinclo' : '', e.amount !== undefined ? String(e.amount) : '', e.receipt ? 'Attached' : 'None']);
    if (e.type === 'request') tables.requests.push([e.text, e.date, e.status === 'done' ? 'Done' : 'In progress']);
    if (e.type === 'incident') tables.issues.push([e.text, e.claimOpened ? 'Claim opened with Airbnb' : '', e.status === 'done' ? 'Closed' : 'Open']);
  }
  const limit = input.property.approvalLimit;
  const asks = inWeek.filter((e) => e.type === 'expense' && limit !== undefined && (e.amount ?? 0) > limit && !e.ownerApproved);
  const decisions = asks.map((e, i) => `${i + 1}. ${e.text}, ${money(e.amount ?? 0)} at cost (above your limit).`).join(' ');
  for (const t of TABLES) tables[t.key] = tables[t.key].slice(0, t.rows);
  return { tables, decisions: decisions.slice(0, 160), noDecision: asks.length === 0 };
}

// ---- Validation

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isoOrEmpty = (v: unknown) => (typeof v === 'string' && DATE.test(v) && fromDay(toDay(v)) === v ? v : '');
const blank = (v: unknown) => typeof v === 'string' && v.trim() === '';
const intStr = (v: unknown) => { if (blank(v)) return ''; const n = typeof v === 'number' ? v : Number(typeof v === 'string' ? v.trim() : NaN); return Number.isFinite(n) && n >= 0 && n < 100000 ? String(Math.round(n)) : ''; };
const moneyStr = (v: unknown) => { if (blank(v)) return ''; const n = typeof v === 'number' ? v : Number(typeof v === 'string' ? v.trim() : NaN); return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? String(Math.round(n * 100) / 100) : ''; };
const pct = (v: unknown) => str(v, 12);

function cell(col: Col, v: unknown): string {
  if (col.kind === 'date') return isoOrEmpty(v);
  if (col.kind === 'int') return intStr(v);
  if (col.kind === 'money') return moneyStr(v);
  if (col.kind === 'stars') { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 5 ? String(n) : ''; }
  if (col.kind === 'choice') return typeof v === 'string' && col.choices!.includes(v) ? v : '';
  return str(v, col.max ?? 60);
}

/** Cleans a draft sent by the browser: right shape, right lengths, no more rows than the page has. Rows left empty are dropped. */
export function parseFriday(body: unknown): { ok: true; value: FridayData } | { ok: false; error: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  if (!b) return { ok: false, error: 'bad_request' };
  const out = emptyFriday();
  out.summary = str(b.summary, 130);
  out.noDecision = b.noDecision !== false;
  out.decisions = str(b.decisions, 160);
  out.replyBy = isoOrEmpty(b.replyBy);
  out.messages = intStr(b.messages);
  out.preparedBy = str(b.preparedBy, 40) || 'Rafael Graterol';
  const tables = b.tables && typeof b.tables === 'object' ? (b.tables as Record<string, unknown>) : {};
  for (const t of TABLES) {
    const rows = Array.isArray(tables[t.key]) ? (tables[t.key] as unknown[]) : [];
    if (rows.length > t.rows) return { ok: false, error: `rows:${t.key}` };
    out.tables[t.key] = rows
      .map((r) => (Array.isArray(r) ? t.cols.map((c, i) => cell(c, (r as unknown[])[i])) : t.cols.map(() => '')))
      .filter((r) => r.some(Boolean));
  }
  const bk = b.booked && typeof b.booked === 'object' ? (b.booked as Record<string, unknown>) : {};
  out.booked = { n30: intStr(bk.n30), of30: intStr(bk.of30), n60: intStr(bk.n60), of60: intStr(bk.of60), blocked: intStr(bk.blocked) };
  const rs = b.response && typeof b.response === 'object' ? (b.response as Record<string, unknown>) : {};
  const row = (v: unknown): ResponseRow => (Array.isArray(v) ? [pct(v[0]), pct(v[1])] : ['', '']);
  out.response = { guestsDay: row(rs.guestsDay), guestsNight: row(rs.guestsNight), owner: row(rs.owner) };
  const lines = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 64)).filter(Boolean).slice(0, 3) : []);
  out.weekAhead = lines(b.weekAhead);
  out.datesToKnow = lines(b.datesToKnow);
  if (!out.noDecision && !out.decisions) return { ok: false, error: 'decisions' };
  return { ok: true, value: out };
}

export function newFriday(propertyId: string, weekEnd: string, data: FridayData, by: string, now = new Date()): FridayFile {
  return { propertyId, weekEnd, data, status: 'draft', updatedAt: now.toISOString(), by, version: 0 };
}

/** draft -> ready -> sent. Going back is allowed until it is sent; a sent file is final. */
export function applyFridayStatus(f: FridayFile, status: FridayStatus, now = new Date()): FridayFile {
  if (f.status === 'sent') throw new FridayError('already_sent');
  if (status === 'sent' && f.status !== 'ready') throw new FridayError('not_ready');
  const next: FridayFile = { ...f, status, updatedAt: now.toISOString() };
  if (status === 'ready' || status === 'sent') next.readyAt = f.readyAt ?? now.toISOString();
  if (status === 'sent') next.sentAt = now.toISOString();
  if (status === 'draft') { delete next.readyAt; }
  return next;
}
