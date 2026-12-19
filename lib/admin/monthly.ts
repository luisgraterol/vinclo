// The Monthly Owner Report (template D21): how the month went and where the money went. Pure functions, no I/O.
// The arithmetic follows the internal "D21 · Calculation sheet" cell by cell (Management Agreement v1.0: 5.1 fee base,
// 5.8 referral credit, 8.2 service credit, 3.3 launch credit), in whole cents so nothing drifts.
import type { Entry } from './entries';
import type { Lang } from './model';
import { fromDay, toDay } from './onboarding';

export const FEE_RATE = 0.2;
export const REFERRAL_RATE = 0.1; // the fee falls to 10% in a referral month
export const MAX_STAYS = 16; // page 1 shows 4; the rest go on a continuation page
export const MAX_COSTS = 10;

/** One stay, as the Airbnb earnings report lists it. Money is typed in dollars. */
export const STAY_COLS = ['checkIn', 'checkOut', 'nights', 'accommodation', 'cleaning', 'other', 'adjustments', 'hostFee'] as const;
export const COST_COLS = ['date', 'category', 'what', 'amount', 'receipt'] as const;
export const RECEIPT = ['Attached', 'None'];

export interface MonthlyData {
  summary: string; // two or three sentences
  availableNights: string; // nights the property could be booked (blocked dates already out)
  ownBlocked: string; // "Coming up" boxes, a few words each
  permits: string;
  work: string;
  dueBy: string; // YYYY-MM-DD: when the balance is due
  settings: { cleaningInFeeBase: boolean; referralCredits: number; serviceMissed: boolean; launchMissed: boolean; hostEarnings30: string };
  stays: string[][]; // STAY_COLS
  costs: string[][]; // COST_COLS
}

export type MonthlyStatus = 'draft' | 'ready' | 'sent';
export interface MonthlyFile {
  propertyId: string;
  month: string; // YYYY-MM, the month the report covers
  lang: Lang;
  data: MonthlyData;
  status: MonthlyStatus;
  updatedAt: string;
  by: string;
  readyAt?: string;
  sentAt?: string;
  version: number;
}

export class MonthlyError extends Error {}

export const emptyMonthly = (month: string): MonthlyData => ({
  summary: '', availableNights: '', ownBlocked: '', permits: '', work: '', dueBy: defaultDueBy(month),
  settings: { cleaningInFeeBase: false, referralCredits: 0, serviceMissed: false, launchMissed: false, hostEarnings30: '' },
  stays: [], costs: [],
});

// ---- Months

export const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
/** The month a report is due for today: the one that just ended. */
export const reportMonth = (today: string) => shiftMonth(today.slice(0, 7), -1);
/** The report goes out by the 10th of the next month; that month is the "period" of its routine. */
export const routineMonth = (month: string) => shiftMonth(month, 1);
export const defaultDueBy = (month: string) => `${shiftMonth(month, 1)}-20`;
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => fromDay(toDay(`${shiftMonth(month, 1)}-01`) - 1);
/** A property gets a report for a month once it is live by the month's last day. */
export const includedInMonth = (liveDate: string | undefined, month: string) => !!liveDate && toDay(liveDate) <= toDay(monthEnd(month));
export const daysInMonth = (month: string) => toDay(monthEnd(month)) - toDay(monthStart(month)) + 1;

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
};
const SHORT = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  es: ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'],
};
/** 2026-11 -> "November 2026" / "noviembre 2026" */
export const monthLabel = (month: string, lang: Lang) => `${MONTHS[lang][Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
/** 2026-12-05 -> "Dec 5" / "5 dic" */
export const dateShort = (iso: string, lang: Lang) => {
  if (!iso) return '';
  const m = SHORT[lang][Number(iso.slice(5, 7)) - 1];
  const d = Number(iso.slice(8, 10));
  return lang === 'es' ? `${d} ${m}` : `${m} ${d}`;
};
/** 2026-12-20 -> "Dec 20, 2026" / "20 dic 2026" */
export const dateLong = (iso: string, lang: Lang) => (iso ? (lang === 'es' ? `${dateShort(iso, lang)} ${iso.slice(0, 4)}` : `${dateShort(iso, lang)}, ${iso.slice(0, 4)}`) : '');
export const nightsBetween = (a: string, b: string) => (a && b ? Math.max(0, toDay(b) - toDay(a)) : 0);

// ---- Money, in cents

export const cents = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(typeof v === 'string' && v.trim() !== '' ? v.trim() : NaN);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export const usd = (c: number) => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "($1,234.50)" for amounts shown as deductions; a negative amount (we owe the owner) reads "(-$1,234.50)". */
export const usdParens = (c: number) => (c === 0 ? usd(0) : `(${usd(c)})`);
const round = (n: number) => Math.round(n);

export interface Calc {
  nights: number;
  accommodation: number; cleaning: number; other: number; adjustments: number; hostFee: number;
  totalPayout: number; feeBase: number; fee: number; paidToYou: number;
  referral: number; referralLeft: number; service: number; launch: number; credits: number;
  costs: number; balance: number; net: number;
  occupancy: number | null; // 0..1
  adr: number; // cents per night booked
  creditLines: { key: 'referral' | 'service' | 'launch'; amount: number }[];
}

/** Everything the report prints, from the inputs. */
export function calcMonthly(d: MonthlyData): Calc {
  const s = d.settings;
  let nights = 0, accommodation = 0, cleaning = 0, other = 0, adjustments = 0, hostFee = 0;
  for (const r of d.stays) {
    nights += Number(r[2]) || 0;
    accommodation += cents(r[3]); cleaning += cents(r[4]); other += cents(r[5]); adjustments += cents(r[6]); hostFee += cents(r[7]);
  }
  const totalPayout = accommodation + cleaning + other + adjustments - hostFee;
  // 5.1: the fee is on host earnings; cleaning fees count only when the agreement says so.
  const feeBase = accommodation + (s.cleaningInFeeBase ? cleaning : 0) + other + adjustments - hostFee;
  const fee = round(feeBase * FEE_RATE);
  const paidToYou = totalPayout - fee;
  const referralUsed = s.referralCredits > 0 && feeBase > 0 ? 1 : 0;
  const referral = round(referralUsed * feeBase * (FEE_RATE - REFERRAL_RATE));
  const service = s.serviceMissed ? round(0.25 * fee) : 0;
  const launch = s.launchMissed ? round(cents(s.hostEarnings30) * FEE_RATE) : 0;
  const credits = referral + service + launch;
  const costs = d.costs.reduce((t, r) => t + cents(r[3]), 0);
  const balance = costs - credits;
  const avail = Number(d.availableNights) || 0;
  return {
    nights, accommodation, cleaning, other, adjustments, hostFee, totalPayout, feeBase, fee, paidToYou,
    referral, referralLeft: s.referralCredits - referralUsed, service, launch, credits, costs, balance,
    net: paidToYou - balance,
    occupancy: avail > 0 ? nights / avail : null,
    adr: nights > 0 ? round(accommodation / nights) : 0,
    creditLines: ([['referral', referral], ['service', service], ['launch', launch]] as const).filter(([, a]) => a !== 0).map(([key, amount]) => ({ key, amount })),
  };
}

export const CREDIT_LABEL: Record<Lang, Record<'referral' | 'service' | 'launch', string>> = {
  en: { referral: 'Referral credit', service: 'Service standard credit', launch: '14-day launch credit' },
  es: { referral: 'Crédito por referido', service: 'Crédito por estándar de servicio', launch: 'Crédito de lanzamiento de 14 días' },
};

// ---- Starting point from the operations log

/** The costs we covered that month, from the log: repairs and expenses with an amount, in date order. */
export function prefillCosts(entries: Entry[], month: string): string[][] {
  return entries
    .filter((e) => (e.type === 'repair' || e.type === 'expense') && e.amount !== undefined && e.date.startsWith(month))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MAX_COSTS)
    .map((e) => [e.date, e.type === 'repair' ? 'Repairs and maintenance' : 'Operating expense', e.text.slice(0, 60), String(e.amount), e.receipt ? 'Attached' : 'None']);
}

// ---- Validation

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const iso = (v: unknown) => (typeof v === 'string' && DATE.test(v) && fromDay(toDay(v)) === v ? v : '');
const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
// Money may be negative here: refunds and resolutions are adjustments.
const dollars = (v: unknown, neg = false) => {
  if (blank(v)) return '';
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) && Math.abs(n) < 1_000_000 && (neg || n >= 0) ? String(Math.round(n * 100) / 100) : '';
};
const whole = (v: unknown, max: number) => {
  if (blank(v)) return '';
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? String(n) : '';
};

/** Cleans a draft sent by the browser. Rows left empty are dropped; too many rows is an error. */
export function parseMonthly(body: unknown, month: string): { ok: true; value: MonthlyData } | { ok: false; error: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  if (!b) return { ok: false, error: 'bad_request' };
  const out = emptyMonthly(month);
  out.summary = str(b.summary, 320);
  out.availableNights = whole(b.availableNights, 31);
  out.ownBlocked = str(b.ownBlocked, 90);
  out.permits = str(b.permits, 90);
  out.work = str(b.work, 90);
  out.dueBy = iso(b.dueBy) || defaultDueBy(month);
  const st = b.settings && typeof b.settings === 'object' ? (b.settings as Record<string, unknown>) : {};
  out.settings = {
    cleaningInFeeBase: st.cleaningInFeeBase === true,
    referralCredits: Number.isInteger(st.referralCredits) && (st.referralCredits as number) >= 0 && (st.referralCredits as number) <= 12 ? (st.referralCredits as number) : 0,
    serviceMissed: st.serviceMissed === true,
    launchMissed: st.launchMissed === true,
    hostEarnings30: dollars(st.hostEarnings30),
  };
  const stays = Array.isArray(b.stays) ? (b.stays as unknown[]) : [];
  const costs = Array.isArray(b.costs) ? (b.costs as unknown[]) : [];
  if (stays.length > MAX_STAYS) return { ok: false, error: 'rows:stays' };
  if (costs.length > MAX_COSTS) return { ok: false, error: 'rows:costs' };
  const cell = (r: unknown, i: number) => (Array.isArray(r) ? (r as unknown[])[i] : undefined);
  out.stays = stays
    .map((r) => {
      const checkIn = iso(cell(r, 0)), checkOut = iso(cell(r, 1));
      const nights = whole(cell(r, 2), 400) || (checkIn && checkOut ? String(nightsBetween(checkIn, checkOut)) : '');
      return [checkIn, checkOut, nights, dollars(cell(r, 3)), dollars(cell(r, 4)), dollars(cell(r, 5)), dollars(cell(r, 6), true), dollars(cell(r, 7))];
    })
    .filter((r) => r[0] || r[1] || r.slice(3).some(Boolean));
  out.costs = costs
    .map((r) => [iso(cell(r, 0)), str(cell(r, 1), 40), str(cell(r, 2), 60), dollars(cell(r, 3)), RECEIPT.includes(cell(r, 4) as string) ? (cell(r, 4) as string) : 'None'])
    .filter((r) => r[0] || r[1] || r[2] || r[3]);
  return { ok: true, value: out };
}

export function newMonthly(propertyId: string, month: string, lang: Lang, data: MonthlyData, by: string, now = new Date()): MonthlyFile {
  return { propertyId, month, lang, data, status: 'draft', updatedAt: now.toISOString(), by, version: 0 };
}

/** draft -> ready -> sent. Going back is allowed until it is sent; a sent report is final. */
export function applyMonthlyStatus(f: MonthlyFile, status: MonthlyStatus, now = new Date()): MonthlyFile {
  if (f.status === 'sent') throw new MonthlyError('already_sent');
  if (status === 'sent' && f.status !== 'ready') throw new MonthlyError('not_ready');
  const next: MonthlyFile = { ...f, status, updatedAt: now.toISOString() };
  if (status === 'ready' || status === 'sent') next.readyAt = f.readyAt ?? now.toISOString();
  if (status === 'sent') next.sentAt = now.toISOString();
  if (status === 'draft') delete next.readyAt;
  return next;
}
