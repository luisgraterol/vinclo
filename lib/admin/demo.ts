// Demo mode: sample owners, properties and onboardings built in code, never stored. Dates are relative to
// today so the clocks always look alive. The pages read these instead of DynamoDB while the demo cookie is on,
// and actions run in the browser only (applyOp is pure), so nothing here can reach real data or real reports.
import { newEntry, type Entry } from './entries';
import { emptyFriday, newFriday, weekStartOf, weekEndOf, applyFridayStatus, type FridayFile } from './friday';
import { applyMonthlyStatus, emptyMonthly, newMonthly, reportMonth, shiftMonth, type MonthlyFile } from './monthly';
import { routinesFor } from './routines';
import type { Owner, Property } from './model';
import { MILESTONES, PHASES, fromDay, toDay, type MilestoneKey, type Onboarding } from './onboarding';

export const DEMO_COOKIE = 'vinclo_admin_demo';
export const isDemoId = (id: string) => id.startsWith('demo-');

const owner = (id: string, firstName: string, lastName: string, lang: 'en' | 'es', phone: string, email: string, founder = false): Owner => ({
  id, firstName, lastName, name: `${firstName} ${lastName}`, lang, phone, email, founder, createdAt: '2026-01-01T00:00:00.000Z', version: 0,
});

type Spec = {
  id: string; ownerId: string; express?: boolean; prop: Omit<Property, 'id' | 'ownerId' | 'createdAt' | 'version'>;
  signed: number; // days ago
  at?: Partial<Record<Exclude<MilestoneKey, 'signed'>, number>>; // days ago for each milestone reached
  checks: number; // checklist items done, in order
  pause?: { from: number; to?: number; reason: string }; // days ago
};

const SPECS: Spec[] = [
  { id: 'demo-1', ownerId: 'demo-o1', prop: { address: '820 Brickell Ave', unit: '2104', neighborhood: 'Brickell', city: 'Miami', state: 'FL', zip: '33131', market: 'miami', bedrooms: 2, bathrooms: 2, halfBaths: 0, approvalLimit: 400, priceFloor: 190 }, signed: 1, checks: 2 },
  { id: 'demo-2', ownerId: 'demo-o2', express: true, prop: { address: '1450 Collins Ave', unit: '12B', neighborhood: 'South Beach', city: 'Miami Beach', state: 'FL', zip: '33139', market: 'miami', bedrooms: 1, bathrooms: 1, halfBaths: 0, approvalLimit: 300, priceFloor: 160 }, signed: 4, at: { slotOpened: 3, accessReceived: 3, intakeComplete: 2 }, checks: 11 },
  { id: 'demo-3', ownerId: 'demo-o3', prop: { address: '3301 NE 1st Ave', unit: '804', neighborhood: 'Edgewater', city: 'Miami', state: 'FL', zip: '33137', market: 'miami', bedrooms: 3, bathrooms: 2, halfBaths: 1, approvalLimit: 500, priceFloor: 240 }, signed: 14, at: { slotOpened: 12, accessReceived: 12, intakeComplete: 11, readinessSent: 10, readinessApproved: 8, purchasesDone: 4 }, checks: 25 },
  { id: 'demo-4', ownerId: 'demo-o4', prop: { address: '2215 12th Ave S', neighborhood: '12 South', city: 'Nashville', state: 'TN', zip: '37204', market: 'nashville', bedrooms: 3, bathrooms: 2, halfBaths: 0, approvalLimit: 400, priceFloor: 210 }, signed: 22, at: { slotOpened: 20, accessReceived: 19, intakeComplete: 17, readinessSent: 15 }, checks: 16, pause: { from: 8, reason: 'Owner has not approved the Readiness' } },
  { id: 'demo-5', ownerId: 'demo-o5', prop: { address: '908 Woodland St', neighborhood: 'East Nashville', city: 'Nashville', state: 'TN', zip: '37206', market: 'nashville', bedrooms: 2, bathrooms: 1, halfBaths: 0, approvalLimit: 350, priceFloor: 170 }, signed: 21, at: { slotOpened: 19, accessReceived: 18, intakeComplete: 16, readinessSent: 15, readinessApproved: 12, purchasesDone: 9, photosDelivered: 6 }, checks: 30 },
  { id: 'demo-6', ownerId: 'demo-o1', prop: { address: '1010 Washington Ave', unit: '5C', neighborhood: 'South Beach', city: 'Miami Beach', state: 'FL', zip: '33139', market: 'miami', bedrooms: 2, bathrooms: 2, halfBaths: 0, approvalLimit: 400, priceFloor: 200 }, signed: 34, at: { slotOpened: 32, accessReceived: 31, intakeComplete: 30, readinessSent: 29, readinessApproved: 27, purchasesDone: 24, photosDelivered: 23, live: 21 }, checks: 38 },
  { id: 'demo-7', ownerId: 'demo-o6', prop: { address: '700 Biscayne Blvd', unit: '3905', neighborhood: 'Downtown', city: 'Miami', state: 'FL', zip: '33132', market: 'miami', bedrooms: 1, bathrooms: 1, halfBaths: 1, approvalLimit: 300, priceFloor: 175 }, signed: 45, at: { slotOpened: 42, accessReceived: 40, intakeComplete: 38, readinessSent: 36, readinessApproved: 31, purchasesDone: 27, photosDelivered: 25, live: 23 }, checks: 39, pause: { from: 36, to: 34, reason: 'Waiting for the building to approve the vendor COIs' } },
];

export function demoData(today: string, now = new Date()): { owners: Owner[]; properties: Property[]; onboardings: Onboarding[]; entries: Entry[]; routineDone: string[] } {
  const ago = (n: number) => fromDay(toDay(today) - n);
  const owners = [
    owner('demo-o1', 'Carla', 'Mendoza', 'es', '(305) 555-0141', 'carla@example.com', true),
    owner('demo-o2', 'David', 'Klein', 'en', '(305) 555-0172', 'david@example.com'),
    owner('demo-o3', 'Sofía', 'Rojas', 'es', '(786) 555-0108', 'sofia@example.com'),
    owner('demo-o4', 'Mike', 'Turner', 'en', '(615) 555-0126', 'mike@example.com'),
    owner('demo-o5', 'Amy', 'Brooks', 'en', '(615) 555-0193', 'amy@example.com'),
    owner('demo-o6', 'Luis', 'Ortega', 'es', '+5491155551234', 'luis@example.com'),
  ];
  const keys = PHASES.flatMap((ph) => ph.items.map((i) => i.key));
  const properties: Property[] = [];
  const onboardings: Onboarding[] = SPECS.map((s, i) => {
    const created = `${ago(s.signed)}T15:00:00.000Z`;
    properties.push({ ...s.prop, id: s.id, ownerId: s.ownerId, createdAt: `2026-01-0${i + 1}T00:00:00.000Z`, version: 0 });
    const milestones: Onboarding['milestones'] = { signed: ago(s.signed) };
    const log: Onboarding['log'] = [{ at: created, by: 'demo', text: 'Onboarding started' }];
    for (const m of MILESTONES) {
      const n = m.key === 'signed' ? undefined : s.at?.[m.key];
      if (n === undefined) continue;
      milestones[m.key] = ago(n);
      log.push({ at: `${ago(n)}T16:00:00.000Z`, by: 'demo', text: `${m.label}: ${ago(n)}` });
    }
    const first = toDay(ago(s.signed));
    const last = toDay(ago(Math.min(...Object.values(s.at ?? { x: 0 }))));
    const checks: Record<string, string> = {};
    keys.slice(0, s.checks).forEach((k, j) => { checks[k] = fromDay(first + Math.floor((j / Math.max(1, s.checks - 1)) * Math.max(0, last - first))); });
    const pauses = s.pause ? [{ reason: s.pause.reason, from: ago(s.pause.from), ...(s.pause.to !== undefined ? { to: ago(s.pause.to) } : {}) }] : [];
    for (const p of pauses) log.push({ at: `${p.from}T17:00:00.000Z`, by: 'demo', text: `Clock paused from ${p.from}: ${p.reason}` });
    return { propertyId: s.id, express: !!s.express, milestones, pauses, checks, log, createdAt: created, version: 0 };
  });
  const e = (id: string, propertyId: string, daysAgo: number, input: Parameters<typeof newEntry>[0], extra: Partial<Entry> = {}): Entry => ({
    ...newEntry(input, propertyId, id, 'demo', new Date(`${ago(daysAgo)}T15:00:00.000Z`)), ...extra,
  });
  const entries: Entry[] = [
    e('demo-e1', 'demo-6', 3, { type: 'turnover', date: ago(3), text: 'Checkout clean and inspection. Two towels replaced.' }),
    e('demo-e2', 'demo-6', 8, { type: 'turnover', date: ago(8), text: 'Checkout clean. No issues.' }),
    e('demo-e3', 'demo-6', 5, { type: 'expense', date: ago(5), text: 'Cleaning supplies and bulbs', amount: 85, receipt: 'demo' }),
    e('demo-e4', 'demo-6', 1, { type: 'expense', date: ago(1), text: 'Replace the dishwasher', amount: 620, ownerApproved: false }),
    e('demo-e5', 'demo-6', 2, { type: 'request', date: ago(2), text: 'Owner wants to block Dec 24 to 27 for family' }),
    e('demo-e6', 'demo-6', 4, { type: 'repair', date: ago(4), text: 'Balcony door lock sticks', amount: 60 }),
    e('demo-e7', 'demo-7', 0, { type: 'incident', date: today, text: 'Guest broke the glass shower door', amount: 780 }, { createdAt: new Date(now.getTime() - 20 * 3_600_000).toISOString() }),
    e('demo-e8', 'demo-7', 5, { type: 'incident', date: ago(5), text: 'Stain on the living room sofa', amount: 140 }, { claimOpened: true }),
    e('demo-e9', 'demo-5', 6, { type: 'expense', date: ago(6), text: 'Photo retouching and a second set', amount: 410, ownerApproved: true }),
    e('demo-e10', 'demo-3', 3, { type: 'note', date: ago(3), text: 'Owner prefers WhatsApp voice notes in the evening.' }),
  ];
  entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Routines: most are done, a few are left open so Today shows each state (overdue, due today).
  const live = Object.fromEntries(onboardings.filter((o) => o.milestones.live).map((o) => [o.propertyId, o.milestones.live as string]));
  const open = (k: string, pid?: string) => k === 'sendFriday' || (k === 'prepFriday' && pid === 'demo-7') || ((k === 'monthlyReport' || k === 'invoice') && pid === 'demo-7') || (k === 'pricing' && pid === 'demo-6') || (k === 'propertyFile' && pid === 'demo-6');
  const routineDone = routinesFor({ today, live, done: new Set() }).filter((i) => !open(i.key, i.propertyId)).map((i) => i.id);
  return { owners, properties, onboardings, entries, routineDone };
}

/** Sample Friday Files for the week: one complete and ready to send, one still a draft. Dates follow the week asked for. */
export function demoFridays(weekEnd: string): FridayFile[] {
  const d = (n: number) => fromDay(toDay(weekStartOf(weekEnd)) + n);
  const full = emptyFriday();
  Object.assign(full, {
    summary: 'Two stays, two clean turnovers, one AC fix before it became a complaint. Rates raised for the weekend.',
    noDecision: false,
    decisions: '1. Replace the bedroom curtain, $64 at cost (above your limit).',
    replyBy: d(10),
    messages: '41',
    booked: { n30: '19', of30: '30', n60: '27', of60: '60', blocked: '4' },
    response: { guestsDay: ['97%', '95%'], guestsNight: ['100%', '100%'], owner: ['100%', '100%'] },
    weekAhead: ['Two check-ins on the weekend', 'Pest control, Tuesday at 10am', 'Beach chairs delivered and listed'],
    datesToKnow: ['City STR registration renewal, Nov 15', 'HOA guest registration renewal, Nov 1', 'Peak season booking window open now'],
  });
  full.tables = {
    stays: [['Daniel R.', d(0), d(2), '2', '4', 'Arrived late, self check-in worked fine'], ['Mariana G.', d(2), d(5), '3', '2', 'Asked for early check-in, granted at 1pm'], ['Kevin T.', d(5), d(8), '3', '3', 'In house now']],
    turnovers: [['' + d(2), 'Cleaner', 'Yes, 2:40pm', 'Passed', '12 photos'], ['' + d(5), 'Cleaner', 'Yes, 3:05pm', 'Issue found, fixed', '14 photos']],
    repairs: [[d(3), 'Bedroom AC not cooling', 'Filter replaced, coil cleaned', 'HVAC', '95', 'Attached'], [d(5), 'Stain on sofa cushion', 'Cushion cover cleaned same day', 'Cleaner', '0', 'None'], [d(5), 'Restock', 'Coffee pods, dish soap, trash bags', 'Vinclo', '38.4', 'Attached']],
    pricing: [['Weekend base rate up 9%', 'Fri to Sun', 'Two concerts nearby, comp set filling fast'], ['Minimum stay 3 to 2 nights', 'Next 2 weeks', 'Fill weekday gaps between bookings'], ['Last-minute discount 10%', 'Next 3 days', 'Three open nights inside the 5-day window']],
    issues: [['Wi-Fi dropped Saturday 10pm', 'Guided router restart by chat in 8 min', 'Guest back online, 5-star review'], ['Guest asked to bring a dog', 'Declined per your no-pets rule', 'Guest kept the booking']],
    reviews: [[d(3), '5', 'Spotless, easy check-in', 'None needed'], [d(6), '4', 'Bedroom warm first night', 'AC serviced']],
    requests: [['Block Nov 21 to Nov 24 for family', d(6), 'Done, same day'], ['Add beach chairs to amenities', d(6), 'Approved, arriving soon']],
  };
  const ready = applyFridayStatus(newFriday('demo-6', weekEnd, full, 'demo'), 'ready');
  const draft = newFriday('demo-7', weekEnd, { ...emptyFriday(), summary: 'Quiet week, one guest damage claim in progress.', noDecision: true }, 'demo');
  return [ready, draft];
}

/** Sample Monthly Owner Reports: one complete and ready to send, one draft with only the costs from the log. */
export function demoMonthlies(month: string): MonthlyFile[] {
  const d = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
  const full = emptyMonthly(month);
  Object.assign(full, {
    summary: 'A strong month: three stays at full price and one AC fix before it became a complaint. Weekend rates held up well, and nothing needs your decision.',
    availableNights: '27', ownBlocked: 'The 21st to the 24th', permits: 'City STR registration renewal, Nov 15', work: 'Pest control on the 1st. Beach chairs arrive on the 4th.',
    settings: { cleaningInFeeBase: false, referralCredits: 0, serviceMissed: false, launchMissed: false, hostEarnings30: '' },
    stays: [
      [d(2), d(6), '4', '640', '80', '20', '', '19.2'],
      [d(8), d(12), '4', '720', '80', '0', '-30', '21.6'],
      [d(14), d(18), '4', '760', '80', '25', '', '22.8'],
      [d(19), d(24), '5', '980', '80', '0', '', '29.4'],
    ],
    costs: [[d(5), 'Repairs and maintenance', 'Bedroom AC filter and coil cleaning', '95', 'Attached'], [d(9), 'Operating expense', 'Coffee pods, soap, trash bags', '38.4', 'Attached'], [d(15), 'Operating expense', 'Replacement bedroom curtain', '64', 'None']],
  });
  const ready = applyMonthlyStatus(newMonthly('demo-6', month, 'en', full, 'demo'), 'ready');
  const draft = newMonthly('demo-7', month, 'es', { ...emptyMonthly(month), summary: 'Mes tranquilo, con un reclamo por daño de huésped en curso.', availableNights: '30' }, 'demo');
  return [ready, draft];
}

/** Demo reports for the property pages: the last Friday Files and last month's report, with the older ones already sent. */
export function demoReports(today: string): { fridays: FridayFile[]; monthlies: MonthlyFile[] } {
  const last = weekEndOf(today);
  const fridays: FridayFile[] = [];
  for (const back of [1, 2, 3]) {
    const we = fromDay(toDay(last) - 7 * back);
    const sent = applyFridayStatus(applyFridayStatus(demoFridays(we)[0], 'ready', new Date(`${fromDay(toDay(we) + 1)}T15:00:00Z`)), 'sent', new Date(`${fromDay(toDay(we) + 1)}T16:00:00Z`));
    fridays.push(sent);
  }
  fridays.push(...demoFridays(last));
  const month = reportMonth(today);
  const older = shiftMonth(month, -1);
  const sentMonth = applyMonthlyStatus(demoMonthlies(older)[0], 'sent', new Date(`${month}-04T16:00:00Z`));
  return { fridays, monthlies: [sentMonth, ...demoMonthlies(month)] };
}
