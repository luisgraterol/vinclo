// Onboarding domain: the 14-day clock, pauses and phase checklists. Pure functions, no I/O.
// Rules come from the Onboarding Playbook: Day 0 is the slot opening, the clock pauses while the owner
// is late, existing past dates are never edited (a note is added instead).

export type Market = 'miami' | 'nashville';
export type Lang = 'en' | 'es';
export type Status = 'onboarding' | 'live' | 'ended';

export const MILESTONES = [
  { key: 'signed', label: 'Signed', hint: 'Day S, not part of the count' },
  { key: 'slotOpened', label: 'Slot opened', hint: 'Day 0: the clock starts' },
  { key: 'accessReceived', label: 'Access received', hint: 'Co-host invite accepted, split at 20%' },
  { key: 'intakeComplete', label: 'Intake complete', hint: 'One-Pass Intake returned' },
  { key: 'readinessSent', label: 'Readiness sent', hint: 'Within 48 h of slot opening' },
  { key: 'readinessApproved', label: 'Readiness approved', hint: 'Owner signed and funded it' },
  { key: 'purchasesDone', label: 'Purchases and installs done', hint: '' },
  { key: 'photosDelivered', label: 'Photos delivered', hint: '' },
  { key: 'live', label: 'Live', hint: 'Listing published and bookable' },
] as const;
export type MilestoneKey = (typeof MILESTONES)[number]['key'];

export interface Pause {
  reason: string;
  from: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD, absent while the pause is open
}

export interface LogEntry {
  at: string; // ISO
  by: string;
  text: string;
}

export interface Property {
  id: string;
  address: string; // street
  unit?: string;
  city?: string;
  state?: string;
  zip?: string;
  neighborhood?: string; // e.g. Brickell
  bedrooms?: number;
  bathrooms?: number;
  market: Market;
  ownerName: string; // full name
  ownerFirstName?: string;
  ownerLastName?: string;
  ownerEmail?: string;
  ownerPhone?: string;
  lang: Lang;
  founder: boolean;
  express: boolean;
  approvalLimit?: number; // USD, D03
  priceFloor?: number; // USD per night, D03
  status: Status;
  milestones: Partial<Record<MilestoneKey, string>>;
  pauses: Pause[];
  checks: Record<string, string>; // checklist item key -> date done
  log: LogEntry[];
  createdAt: string;
  version: number;
}

const DAY = 86_400_000;

export function toDay(d: string): number {
  return Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY);
}
export function fromDay(n: number): string {
  return new Date(n * DAY).toISOString().slice(0, 10);
}
export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Days paused up to `until` (an open pause counts through `until`). */
export function pausedDays(pauses: Pause[], until: string): number {
  let total = 0;
  for (const p of pauses) {
    const end = p.to ?? until;
    total += Math.max(0, toDay(end) - toDay(p.from));
  }
  return total;
}

export function openPause(p: Pick<Property, 'pauses'>): Pause | undefined {
  return p.pauses.find((x) => !x.to);
}

export interface Clock {
  started: boolean;
  day: number; // days counted so far, minus paused days
  paused: number;
  deadline?: string; // Day 0 + 14 + paused days
  daysLeft?: number;
  finished: boolean;
  met?: boolean; // guarantee result once live
  state: 'waiting' | 'ok' | 'tight' | 'late' | 'met' | 'missed';
}

/** The 14-day clock. `today` is YYYY-MM-DD. */
export function clock(p: Pick<Property, 'milestones' | 'pauses'>, today: string): Clock {
  const day0 = p.milestones.slotOpened;
  if (!day0) return { started: false, day: 0, paused: 0, finished: false, state: 'waiting' };
  const live = p.milestones.live;
  const end = live ?? today;
  const paused = pausedDays(p.pauses, end);
  const day = Math.max(0, toDay(end) - toDay(day0) - paused);
  const deadline = fromDay(toDay(day0) + 14 + pausedDays(p.pauses, today));
  if (live) {
    const met = day <= 14;
    return { started: true, day, paused, deadline, finished: true, met, state: met ? 'met' : 'missed' };
  }
  const daysLeft = 14 - day;
  const state = daysLeft < 0 ? 'late' : daysLeft <= 3 ? 'tight' : 'ok';
  return { started: true, day, paused, deadline, daysLeft, finished: false, state };
}

// Phase checklists (Onboarding Playbook, exit checklists). A phase is done when all its items are checked.
export interface Phase {
  n: number;
  title: string;
  items: { key: string; text: string }[];
}

export const PHASES: Phase[] = [
  {
    n: 1,
    title: 'Signature day',
    items: [
      { key: 'p1.signed', text: 'D01 countersigned the same day; copy sent to the owner' },
      { key: 'p1.file', text: 'Property File created from the master folder (not shared yet)' },
      { key: 'p1.hubspot', text: 'HubSpot: stage Signed, capacity columns and D03 settings' },
      { key: 'p1.invoice', text: 'Invoice sent (only if a fee applies)' },
      { key: 'p1.referral', text: 'Referral asked; founder 60-day date in the calendar' },
    ],
  },
  {
    n: 2,
    title: 'First 48 hours',
    items: [
      { key: 'p2.welcome', text: 'Welcome email + 14-day timeline + Intake sent within 24 h; WhatsApp heads-up' },
      { key: 'p2.call', text: 'Access call booked on the slot opening date' },
      { key: 'p2.finding', text: 'First listing finding shared within 48 h' },
      { key: 'p2.d04', text: 'Permissions Map (D04) sent at least a day before the call' },
      { key: 'p2.vendors', text: 'Cleaner and photographer pencilled in; "before" screenshots saved' },
    ],
  },
  {
    n: 4,
    title: 'Day 0: access call and intake',
    items: [
      { key: 'p4.cohost', text: 'Co-host invite accepted with full access; permissions match D04' },
      { key: 'p4.split', text: 'Payout split at 20% visible and confirmed' },
      { key: 'p4.access', text: 'Lock, Wi-Fi and building access captured (codes only in the password manager)' },
      { key: 'p4.intake', text: 'Intake complete, or every gap listed with a due date' },
      { key: 'p4.bookings', text: 'Existing reservations listed and checked; guest inbox taken over' },
      { key: 'p4.share', text: 'Property File shared with the owner (view only)' },
    ],
  },
  {
    n: 5,
    title: 'Days 1 to 5: readiness and approval',
    items: [
      { key: 'p5.walk', text: 'Walkthrough photos and dated inventory in the Property File' },
      { key: 'p5.d09', text: 'Readiness Assessment (D09) sent within 48 h of slot opening' },
      { key: 'p5.building', text: 'Building or HOA notice sent with owner in cc; vendor COIs sent if required' },
      { key: 'p5.approved', text: 'D09 approved, signed and funded (or the pause logged and the owner told)' },
    ],
  },
  {
    n: 6,
    title: 'Days 5 to 9: purchases, clean, photos',
    items: [
      { key: 'p6.bought', text: 'Approved items bought and installed; receipts in the Property File' },
      { key: 'p6.locks', text: 'Lock codes working for guest, cleaner and team' },
      { key: 'p6.par', text: 'Par levels set; launch stock staged' },
      { key: 'p6.clean', text: 'Deep clean done; reference photos on file' },
      { key: 'p6.photos', text: 'Photo set delivered, checked and saved' },
    ],
  },
  {
    n: 7,
    title: 'Days 9 to 11: listing, pricing, guest setup',
    items: [
      { key: 'p7.listing', text: 'Listing rebuilt; pre-launch checklist 100% ticked and second-checked' },
      { key: 'p7.pricing', text: 'Pricing settings loaded; no rate below the owner floor; events loaded' },
      { key: 'p7.guest', text: 'Guidebook link tested; 8 scheduled messages previewed; Guest Desk on' },
      { key: 'p7.compliance', text: 'Compliance row complete; permit number on the listing' },
      { key: 'p7.approved', text: 'Owner approved the finished listing in writing' },
    ],
  },
  {
    n: 8,
    title: 'Days 12 to 13: test and go live',
    items: [
      { key: 'p8.checklist', text: 'Go-live checklist signed off' },
      { key: 'p8.live', text: 'Listing live and bookable from a logged-out browser; pricing on' },
      { key: 'p8.owner', text: 'Owner told, with the live link and the referral ask' },
      { key: 'p8.ops', text: 'Property added to every operations routine' },
    ],
  },
  {
    n: 9,
    title: 'Day 14 to 45: close the first month',
    items: [
      { key: 'p9.guarantee', text: 'Guarantee result written in the log; credit applied if missed' },
      { key: 'p9.friday', text: 'First Friday File sent' },
      { key: 'p9.turnover', text: 'First turnover inspected and released from photos' },
      { key: 'p9.monthly', text: 'First Monthly Owner Report sent by the 10th' },
      { key: 'p9.hubspot', text: 'HubSpot: stage Live, days to live, referral asks logged' },
    ],
  },
];

export interface NextStep {
  phase: Phase;
  item: { key: string; text: string };
  doneInPhase: number;
}

/** First unchecked item of the first incomplete phase, or null when everything is done. */
export function nextStep(p: Pick<Property, 'checks'>): NextStep | null {
  for (const phase of PHASES) {
    const doneInPhase = phase.items.filter((i) => p.checks[i.key]).length;
    const item = phase.items.find((i) => !p.checks[i.key]);
    if (item) return { phase, item, doneInPhase };
  }
  return null;
}

export function progress(p: Pick<Property, 'checks'>): { done: number; total: number } {
  const all = PHASES.flatMap((ph) => ph.items);
  return { done: all.filter((i) => p.checks[i.key]).length, total: all.length };
}

// Operations on a property. Past dates are locked: a milestone or a check, once set, is never changed.
export type Op =
  | { op: 'milestone'; key: MilestoneKey; date: string }
  | { op: 'check'; key: string; date: string }
  | { op: 'startPause'; reason: string; date: string }
  | { op: 'endPause'; date: string }
  | { op: 'note'; text: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (d: string) => DATE.test(d) && fromDay(toDay(d)) === d;
const CHECK_KEYS = new Set(PHASES.flatMap((ph) => ph.items.map((i) => i.key)));
const MILESTONE_KEYS = new Set<string>(MILESTONES.map((m) => m.key));

export class OpError extends Error {}

export function applyOp(p: Property, op: Op, by: string, today: string, now = new Date()): Property {
  const next: Property = { ...p, milestones: { ...p.milestones }, pauses: p.pauses.map((x) => ({ ...x })), checks: { ...p.checks }, log: [...p.log] };
  const log = (text: string) => next.log.push({ at: now.toISOString(), by, text });
  if (op.op !== 'note' && !validDate(op.date)) throw new OpError('invalid_date');
  if (op.op !== 'note' && toDay(op.date) > toDay(today)) throw new OpError('future_date');

  switch (op.op) {
    case 'milestone': {
      if (!MILESTONE_KEYS.has(op.key)) throw new OpError('unknown_milestone');
      if (next.milestones[op.key]) throw new OpError('locked');
      const day0 = op.key === 'slotOpened' ? undefined : next.milestones.slotOpened;
      if (op.key !== 'signed' && op.key !== 'slotOpened' && !day0) throw new OpError('slot_not_opened');
      if (day0 && toDay(op.date) < toDay(day0)) throw new OpError('before_day0');
      next.milestones[op.key] = op.date;
      const label = MILESTONES.find((m) => m.key === op.key)!.label;
      log(`${label}: ${op.date}`);
      if (op.key === 'live') {
        next.status = 'live';
        const c = clock(next, today);
        log(`Guarantee ${c.met ? 'met' : 'MISSED'}: ${c.day} days counted${c.paused ? `, ${c.paused} paused` : ''}`);
      }
      break;
    }
    case 'check': {
      if (!CHECK_KEYS.has(op.key)) throw new OpError('unknown_item');
      if (next.checks[op.key]) throw new OpError('locked');
      next.checks[op.key] = op.date;
      break;
    }
    case 'startPause': {
      const reason = op.reason.trim().slice(0, 200);
      if (!reason) throw new OpError('reason_required');
      if (!next.milestones.slotOpened) throw new OpError('slot_not_opened');
      if (next.milestones.live) throw new OpError('already_live');
      if (openPause(next)) throw new OpError('already_paused');
      if (toDay(op.date) < toDay(next.milestones.slotOpened)) throw new OpError('before_day0');
      next.pauses.push({ reason, from: op.date });
      log(`Clock paused from ${op.date}: ${reason}`);
      break;
    }
    case 'endPause': {
      const open = openPause(next);
      if (!open) throw new OpError('not_paused');
      if (toDay(op.date) < toDay(open.from)) throw new OpError('before_pause');
      open.to = op.date;
      log(`Clock resumed on ${op.date} (${toDay(op.date) - toDay(open.from)} days paused)`);
      break;
    }
    case 'note': {
      const text = op.text.trim().slice(0, 500);
      if (!text) throw new OpError('empty_note');
      log(text);
      break;
    }
  }
  return next;
}

/** One-line address for titles: "1285 Windsor Lane, 102, Brickell, Miami FL 33131". */
export function addressLine(p: Pick<Property, 'address' | 'unit' | 'neighborhood' | 'city' | 'state' | 'zip'>): string {
  const place = [p.city, [p.state, p.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [p.address, p.unit, p.neighborhood, place].filter(Boolean).join(', ');
}

export function newProperty(
  input: {
    address: string;
    unit?: string;
    city?: string;
    state?: string;
    zip?: string;
    neighborhood?: string;
    bedrooms?: number;
    bathrooms?: number;
    market: Market;
    ownerName: string;
    ownerFirstName?: string;
    ownerLastName?: string;
    ownerEmail?: string;
    ownerPhone?: string;
    lang: Lang;
    founder: boolean;
    express: boolean;
    approvalLimit?: number;
    priceFloor?: number;
  },
  id: string,
  by: string,
  now = new Date(),
): Property {
  return {
    ...input,
    id,
    status: 'onboarding',
    milestones: {},
    pauses: [],
    checks: {},
    log: [{ at: now.toISOString(), by, text: 'Property created' }],
    createdAt: now.toISOString(),
    version: 0,
  };
}
