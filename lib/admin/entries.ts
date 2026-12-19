// Operations log ("registro"): what happens at each property day to day. Pure functions, no I/O.
// Also builds the Today list: the few things that need a person, most urgent first.
import type { Property } from './model';
import { RECEIPT_RE } from './receiptFile';
import { clock, nextStep, openPause, toDay, fromDay, type Onboarding } from './onboarding';

export const ENTRY_TYPES = [
  { key: 'turnover', label: 'Turnover', hint: 'Clean and inspection between guests', open: false },
  { key: 'repair', label: 'Repair', hint: 'Something broken or fixed', open: true },
  { key: 'request', label: 'Owner request', hint: 'Something the owner asked for', open: true },
  { key: 'expense', label: 'Expense', hint: 'Money spent on the property', open: false },
  { key: 'incident', label: 'Incident or damage', hint: 'Guest damage, complaint or emergency', open: true },
  { key: 'note', label: 'Note', hint: 'Anything worth remembering', open: false },
] as const;
export type EntryType = (typeof ENTRY_TYPES)[number]['key'];

export interface Entry {
  id: string;
  propertyId: string;
  type: EntryType;
  date: string; // YYYY-MM-DD, when it happened
  text: string;
  amount?: number; // USD: expenses and repairs
  ownerApproved?: boolean; // expenses above the approval limit need this
  claimOpened?: boolean; // incidents: the Airbnb claim is open
  receipt?: string; // expenses and repairs: file name of the receipt photo ('demo' in demo mode)
  status: 'open' | 'done';
  createdAt: string; // ISO
  by: string;
  version: number;
}

export type NewEntry = Pick<Entry, 'type' | 'date' | 'text' | 'amount' | 'ownerApproved' | 'receipt'>;
export type EntryOp = 'resolve' | 'reopen' | 'claim' | 'receipt';
/** Entries that can carry a receipt: what costs money. */
export const takesReceipt = (type: EntryType) => type === 'expense' || type === 'repair';

export class EntryError extends Error {}

const TYPE_KEYS = new Set<string>(ENTRY_TYPES.map((t) => t.key));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates a "new entry" body. Errors name the field. */
export function parseEntry(body: unknown, today: string): { ok: true; value: NewEntry } | { ok: false; error: string } {
  const b = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  if (!b) return { ok: false, error: 'bad_request' };
  if (typeof b.type !== 'string' || !TYPE_KEYS.has(b.type)) return { ok: false, error: 'type' };
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text || text.length > 500) return { ok: false, error: 'text' };
  const date = typeof b.date === 'string' && DATE.test(b.date) && fromDay(toDay(b.date)) === b.date ? b.date : '';
  if (!date || toDay(date) > toDay(today)) return { ok: false, error: 'date' };
  const type = b.type as EntryType;
  let amount: number | undefined;
  if (b.amount !== undefined && b.amount !== null && b.amount !== '') {
    if (typeof b.amount !== 'number' || !Number.isFinite(b.amount) || b.amount < 0 || b.amount >= 1_000_000) return { ok: false, error: 'amount' };
    amount = Math.round(b.amount * 100) / 100;
  }
  if (type === 'expense' && amount === undefined) return { ok: false, error: 'amount' };
  const takesMoney = type === 'expense' || type === 'repair' || type === 'incident';
  let receipt: string | undefined;
  if (b.receipt !== undefined && b.receipt !== null && b.receipt !== '') {
    if (typeof b.receipt !== 'string' || !RECEIPT_RE.test(b.receipt) || !takesReceipt(type)) return { ok: false, error: 'receipt' };
    receipt = b.receipt;
  }
  return { ok: true, value: { type, date, text, amount: takesMoney ? amount : undefined, ownerApproved: type === 'expense' ? b.ownerApproved === true : undefined, receipt } };
}

export function newEntry(input: NewEntry, propertyId: string, id: string, by: string, now = new Date()): Entry {
  const open = ENTRY_TYPES.find((t) => t.key === input.type)!.open;
  return { ...input, id, propertyId, status: open ? 'open' : 'done', createdAt: now.toISOString(), by, version: 0 };
}

export function applyEntryOp(e: Entry, op: EntryOp, receipt?: string): Entry {
  if (op === 'receipt') {
    if (!takesReceipt(e.type) || !receipt) throw new EntryError('no_receipt');
    return { ...e, receipt };
  }
  if (op === 'claim') {
    if (e.type !== 'incident') throw new EntryError('not_incident');
    return { ...e, claimOpened: true };
  }
  if (!ENTRY_TYPES.find((t) => t.key === e.type)!.open) throw new EntryError('not_trackable');
  return { ...e, status: op === 'resolve' ? 'done' : 'open' };
}

const HOUR = 3_600_000;
/** An incident needs its claim opened within 24 hours of being logged. */
export const CLAIM_OPEN_HOURS = 24;
/** The claim window closes 14 days after the incident date. */
export const CLAIM_LIMIT_DAYS = 14;

/** Hours left to open the claim (negative when late). Undefined once it is open or the incident is closed. */
export function claimHoursLeft(e: Entry, now: Date): number | undefined {
  if (e.type !== 'incident' || e.claimOpened || e.status === 'done') return undefined;
  return Math.floor((Date.parse(e.createdAt) + CLAIM_OPEN_HOURS * HOUR - now.getTime()) / HOUR);
}
export const claimLimit = (e: Entry) => fromDay(toDay(e.date) + CLAIM_LIMIT_DAYS);

export function overLimit(e: Entry, p: Pick<Property, 'approvalLimit'>): boolean {
  return e.type === 'expense' && p.approvalLimit !== undefined && (e.amount ?? 0) > p.approvalLimit && !e.ownerApproved;
}

export function daysOpen(e: Entry, today: string): number {
  return Math.max(0, toDay(today) - toDay(e.date));
}

export const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

export interface TodayItem {
  id: string;
  sev: 'crit' | 'warn' | 'info';
  kind: 'incident' | 'onboarding' | 'expense' | 'request' | 'repair';
  propertyId: string;
  address: string;
  title: string;
  sub: string;
  entryId?: string;
  action?: 'claim' | 'resolve';
}

const RANK = { crit: 0, warn: 1, info: 2 } as const;

/** What needs a person today, most urgent first. */
export function todayItems(input: { entries: Entry[]; properties: Property[]; onboardings: Onboarding[]; today: string; now: Date }): TodayItem[] {
  const { entries, properties, onboardings, today, now } = input;
  const items: (TodayItem & { order: number })[] = [];
  const prop = new Map(properties.map((p) => [p.id, p]));
  const add = (i: TodayItem, order = 0) => items.push({ ...i, order });

  for (const e of entries) {
    const p = prop.get(e.propertyId);
    if (!p) continue;
    const base = { propertyId: p.id, address: p.address, entryId: e.id };
    if (e.type === 'incident' && e.status === 'open') {
      const left = claimHoursLeft(e, now);
      if (left !== undefined) {
        add({ ...base, id: `${e.id}:claim`, kind: 'incident', sev: left < 6 ? 'crit' : 'warn', title: e.text, action: 'claim',
          sub: left < 0 ? `Claim not opened, ${-left} h late` : `Open the claim within ${left} h` }, left);
      } else {
        const limit = claimLimit(e);
        const days = toDay(limit) - toDay(today);
        add({ ...base, id: `${e.id}:open`, kind: 'incident', sev: days <= 3 ? 'warn' : 'info', title: e.text, action: 'resolve',
          sub: days < 0 ? `Claim window closed ${-days} days ago` : `Claim open. Window closes ${limit} (${days} days)` }, 1000 + days);
      }
    }
    if (overLimit(e, p)) {
      add({ ...base, id: `${e.id}:limit`, kind: 'expense', sev: 'warn', title: `${money(e.amount ?? 0)}: ${e.text}`,
        sub: `Above the ${money(p.approvalLimit ?? 0)} approval limit. Get the owner's approval.` });
    }
    if ((e.type === 'request' || e.type === 'repair') && e.status === 'open') {
      const d = daysOpen(e, today);
      add({ ...base, id: `${e.id}:open`, kind: e.type, sev: d >= 3 ? 'warn' : 'info', title: e.text, action: 'resolve',
        sub: `${e.type === 'request' ? 'Owner request' : 'Repair'} open ${d === 0 ? 'since today' : `${d} day${d === 1 ? '' : 's'}`}` }, -d);
    }
  }

  for (const o of onboardings) {
    const p = prop.get(o.propertyId);
    const next = nextStep(o);
    if (!p || !next) continue;
    const c = clock(o, today);
    const base = { propertyId: p.id, address: p.address, kind: 'onboarding' as const, id: `${p.id}:onboarding` };
    const step = `Next: ${next.item.text}`;
    if (c.state === 'late') add({ ...base, sev: 'crit', title: `Past 14 days (day ${c.day})`, sub: step }, -c.day);
    else if (c.state === 'tight') add({ ...base, sev: 'warn', title: `${c.daysLeft} days left to launch`, sub: step }, c.daysLeft ?? 0);
    else if (openPause(o)) add({ ...base, sev: 'warn', title: 'Clock paused', sub: `${openPause(o)!.reason}. ${step}` }, 50);
    else if (c.state === 'waiting') add({ ...base, sev: 'info', title: 'Waiting for Day 0', sub: step }, 100);
    else if (c.state === 'ok') add({ ...base, sev: 'info', title: `Onboarding day ${c.day} of 14`, sub: step }, 100 + (c.daysLeft ?? 0));
    else add({ ...base, sev: 'info', title: 'Close the first month', sub: step }, 300);
  }

  return items.sort((a, b) => RANK[a.sev] - RANK[b.sev] || a.order - b.order).map(({ order: _order, ...i }) => i);
}
