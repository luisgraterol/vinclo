import { describe, expect, it } from 'vitest';
import { PHASES, applyOp, clock, newOnboarding, nextStep, OpError, pausedDays, type Onboarding } from '@/lib/admin/onboarding';
import { addressLine, bedBathLine, newOwner, newProperty, todayIn } from '@/lib/admin/model';
import { parseEdit, parseNewProperty } from '@/lib/admin/parse';
import { applyEntryOp, claimHoursLeft, newEntry, overLimit, parseEntry, todayItems } from '@/lib/admin/entries';
import { hasFilter, parseFilter, propertyMatches } from '@/lib/admin/filter';
import { RECEIPT_RE, isJpeg, receiptKey } from '@/lib/admin/receiptFile';
import { groupRoutines, routineId, routinesFor, ROUTINES } from '@/lib/admin/routines';
import { phoneDigits } from '@/lib/admin/phone';
import { messagesFor } from '@/lib/admin/onboardingMessages';

const base = (): Onboarding => newOnboarding('p1', false, 'r@x.com', new Date('2026-01-01T00:00:00Z'));
const owner = newOwner({ firstName: 'Ana María', lastName: 'Pérez', lang: 'es', founder: true }, 'o1');
const prop = newProperty({ address: '100 Main St', city: 'Miami', state: 'FL', zip: '33131', market: 'miami' }, 'p1', 'o1');

describe('14-day clock', () => {
  it('waits until the slot opens', () => {
    expect(clock(base(), '2026-01-05').state).toBe('waiting');
  });

  it('counts days from Day 0 and gives the deadline', () => {
    const p = applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-10' }, 'r', '2026-01-10');
    const c = clock(p, '2026-01-13');
    expect(c).toMatchObject({ day: 3, deadline: '2026-01-24', daysLeft: 11, state: 'ok' });
    expect(clock(p, '2026-01-21').state).toBe('tight');
    expect(clock(p, '2026-01-25').state).toBe('late');
  });

  it('pauses extend the deadline and are not counted', () => {
    let p = applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-10' }, 'r', '2026-01-10');
    p = applyOp(p, { op: 'startPause', reason: 'No approval', date: '2026-01-14' }, 'r', '2026-01-14');
    expect(clock(p, '2026-01-18')).toMatchObject({ day: 4, paused: 4, deadline: '2026-01-28' });
    p = applyOp(p, { op: 'endPause', date: '2026-01-18' }, 'r', '2026-01-18');
    expect(pausedDays(p.pauses, '2026-01-30')).toBe(4);
    expect(clock(p, '2026-01-20')).toMatchObject({ day: 6, deadline: '2026-01-28' });
  });

  it('records the guarantee result when live, counting only unpaused days', () => {
    let p = applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-10' }, 'r', '2026-01-10');
    p = applyOp(p, { op: 'startPause', reason: 'Late intake', date: '2026-01-12' }, 'r', '2026-01-12');
    p = applyOp(p, { op: 'endPause', date: '2026-01-20' }, 'r', '2026-01-20');
    p = applyOp(p, { op: 'milestone', key: 'live', date: '2026-01-27' }, 'r', '2026-01-27');
    expect(clock(p, '2026-02-10')).toMatchObject({ day: 9, met: true, state: 'met' });
    expect(p.log.at(-1)?.text).toContain('Guarantee met');
    const late = applyOp(applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-01' }, 'r', '2026-01-01'), { op: 'milestone', key: 'live', date: '2026-01-20' }, 'r', '2026-01-20');
    expect(clock(late, '2026-01-21')).toMatchObject({ day: 19, met: false, state: 'missed' });
  });
});

describe('applyOp', () => {
  it('never edits a past date', () => {
    const p = applyOp(base(), { op: 'milestone', key: 'signed', date: '2026-01-02' }, 'r', '2026-01-02');
    expect(() => applyOp(p, { op: 'milestone', key: 'signed', date: '2026-01-03' }, 'r', '2026-01-03')).toThrow(new OpError('locked'));
    const c = applyOp(p, { op: 'check', key: 'p1.signed', date: '2026-01-02' }, 'r', '2026-01-02');
    expect(() => applyOp(c, { op: 'check', key: 'p1.signed', date: '2026-01-03' }, 'r', '2026-01-03')).toThrow(new OpError('locked'));
  });

  it('rejects bad input', () => {
    const p = base();
    expect(() => applyOp(p, { op: 'milestone', key: 'live', date: '2026-01-02' }, 'r', '2026-01-02')).toThrow(new OpError('slot_not_opened'));
    expect(() => applyOp(p, { op: 'milestone', key: 'signed', date: '2026-02-30' }, 'r', '2026-03-01')).toThrow(new OpError('invalid_date'));
    expect(() => applyOp(p, { op: 'milestone', key: 'signed', date: '2026-02-01' }, 'r', '2026-01-02')).toThrow(new OpError('future_date'));
    expect(() => applyOp(p, { op: 'startPause', reason: 'x', date: '2026-01-02' }, 'r', '2026-01-02')).toThrow(new OpError('slot_not_opened'));
    expect(() => applyOp(p, { op: 'check', key: 'nope', date: '2026-01-02' }, 'r', '2026-01-02')).toThrow(new OpError('unknown_item'));
    const open = applyOp(p, { op: 'milestone', key: 'slotOpened', date: '2026-01-02' }, 'r', '2026-01-02');
    expect(() => applyOp(open, { op: 'endPause', date: '2026-01-03' }, 'r', '2026-01-03')).toThrow(new OpError('not_paused'));
    expect(() => applyOp(open, { op: 'milestone', key: 'accessReceived', date: '2026-01-01' }, 'r', '2026-01-03')).toThrow(new OpError('before_day0'));
  });

  it('does not mutate the original', () => {
    const p = base();
    applyOp(p, { op: 'note', text: 'hi' }, 'r', '2026-01-02');
    expect(p.log).toHaveLength(1);
  });
});

describe('nextStep', () => {
  it('walks the checklist in order', () => {
    let p = base();
    expect(nextStep(p)?.item.key).toBe('p1.signed');
    for (const i of PHASES[0].items) p = applyOp(p, { op: 'check', key: i.key, date: '2026-01-02' }, 'r', '2026-01-02');
    expect(nextStep(p)).toMatchObject({ phase: { n: 2 }, item: { key: 'p2.welcome' }, doneInPhase: 0 });
  });
});

describe('owner-facing time zone', () => {
  it("uses the property's market, not the admin's zone", () => {
    const now = new Date('2026-12-19T05:30:00Z'); // 00:30 in Miami, 23:30 the day before in Nashville
    expect(todayIn('miami', now)).toBe('2026-12-19');
    expect(todayIn('nashville', now)).toBe('2026-12-18');
    const nashville = { ...prop, market: 'nashville' as const };
    const call = messagesFor(base(), { ...owner, lang: 'en' }, nashville, '2026-01-10').find((m) => m.key === 'permissions')!;
    expect(call.body).toContain('at [time] (Nashville time)');
  });
});

describe('messagesFor', () => {
  it('fills known values in the owner language and leaves unknowns bracketed', () => {
    const p = applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-10' }, 'r', '2026-01-10');
    const welcome = messagesFor(p, owner, prop, '2026-01-10').find((m) => m.key === 'welcome')!;
    expect(welcome.body).toContain('Bienvenido, Ana María.');
    expect(welcome.body).toContain('su cupo abre el 2026-01-10');
    expect(welcome.body).toContain('[horario A] o [horario B] (hora de Miami)');
    expect(messagesFor(p, owner, prop, '2026-01-10').find((m) => m.key === 'reminder')!.body).toContain('2026-01-24');
  });
});

import { formatPhone, normalizePhone } from '@/lib/admin/phone';

describe('phone', () => {
  it('formats US numbers as the user types', () => {
    expect(formatPhone('9')).toBe('(9');
    expect(formatPhone('954100')).toBe('(954) 100');
    expect(formatPhone('9541001122')).toBe('(954) 100-1122');
    expect(formatPhone('+1 954-100-1122')).toBe('(954) 100-1122');
    expect(formatPhone('19541001122')).toBe('(954) 100-1122');
    expect(formatPhone('')).toBe('');
  });
  it('keeps international numbers and validates', () => {
    expect(formatPhone('+58 412 555 0100')).toBe('+584125550100');
    expect(normalizePhone('9541001122')).toBe('(954) 100-1122');
    expect(normalizePhone('+58 412 555 0100')).toBe('+584125550100');
    expect(normalizePhone('954100')).toBeNull();
  });
});

describe('model helpers', () => {
  it('builds the address and bed/bath lines from what exists', () => {
    expect(addressLine({ address: '1285 Windsor Lane', unit: '102', neighborhood: 'Brickell', city: 'Miami', state: 'FL', zip: '33131' })).toBe('1285 Windsor Lane, 102, Brickell, Miami, FL 33131');
    expect(bedBathLine({ bedrooms: 2, bathrooms: 2, halfBaths: 1 })).toBe('2 bd · 2 ba · 1 half ba');
    expect(bedBathLine({})).toBe('');
  });
});

describe('parseNewProperty', () => {
  const property = { address: '1285 Windsor Lane', city: 'Miami', state: 'fl', zip: '33131', market: 'miami', bathrooms: 2, halfBaths: 1 };
  const create = { firstName: 'Rafito', lastName: 'Perez', phone: '9541001122', lang: 'es', founder: true };
  it('accepts a new owner or an existing one and normalizes', () => {
    const a = parseNewProperty({ owner: { create }, property, express: true });
    expect(a).toMatchObject({ ok: true, value: { express: true, owner: { create: { phone: '(954) 100-1122', founder: true } }, property: { state: 'FL', halfBaths: 1 } } });
    expect(parseNewProperty({ owner: { id: 'o1' }, property })).toMatchObject({ ok: true, value: { owner: { id: 'o1' }, express: false } });
  });
  it('names the field that is wrong', () => {
    expect(parseNewProperty({ owner: { create: { ...create, lastName: '' } }, property })).toEqual({ ok: false, error: 'owner_name' });
    expect(parseNewProperty({ owner: { create: { ...create, phone: '954' } }, property })).toEqual({ ok: false, error: 'owner_phone' });
    expect(parseNewProperty({ owner: { id: 'o1' }, property: { ...property, zip: '331' } })).toEqual({ ok: false, error: 'zip' });
    expect(parseNewProperty({ owner: { id: 'o1' }, property: { ...property, city: '' } })).toEqual({ ok: false, error: 'city' });
    expect(parseNewProperty(null)).toEqual({ ok: false, error: 'bad_request' });
  });
});

describe('quick undo', () => {
  const t0 = new Date('2026-01-10T12:00:00Z');
  const opened = () => applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-10' }, 'r', '2026-01-10', t0);

  it('reverses a mis-tapped check and keeps an audit line', () => {
    const p = applyOp(opened(), { op: 'check', key: 'p1.signed', date: '2026-01-10' }, 'r', '2026-01-10', t0);
    const u = applyOp(p, { op: 'undo' }, 'r', '2026-01-10', new Date(t0.getTime() + 60_000));
    expect(u.checks['p1.signed']).toBeUndefined();
    expect(u.log.at(-1)?.text).toMatch(/^Undone: Done:/);
    expect(() => applyOp(u, { op: 'undo' }, 'r', '2026-01-10', t0)).toThrow(OpError); // no chained undo
  });

  it('reverses Live together with its guarantee line', () => {
    const p = applyOp(opened(), { op: 'milestone', key: 'live', date: '2026-01-12' }, 'r', '2026-01-12', t0);
    const u = applyOp(p, { op: 'undo' }, 'r', '2026-01-12', t0);
    expect(u.milestones.live).toBeUndefined();
    expect(u.log.some((l) => l.text.startsWith('Guarantee'))).toBe(false);
  });

  it('expires after 10 minutes and only covers checks and milestones', () => {
    const p = applyOp(opened(), { op: 'check', key: 'p1.signed', date: '2026-01-10' }, 'r', '2026-01-10', t0);
    expect(() => applyOp(p, { op: 'undo' }, 'r', '2026-01-10', new Date(t0.getTime() + 11 * 60_000))).toThrow(OpError);
    const paused = applyOp(opened(), { op: 'startPause', reason: 'x', date: '2026-01-10' }, 'r', '2026-01-10', t0);
    expect(() => applyOp(paused, { op: 'undo' }, 'r', '2026-01-10', t0)).toThrow(OpError);
  });
});

describe('edit and phone links', () => {
  it('validates the edit body', () => {
    const body = { property: { address: '1 A St', city: 'Miami', state: 'fl', zip: '33131', market: 'miami' }, owner: { firstName: 'A', lastName: 'B', lang: 'en' } };
    expect(parseEdit(body)).toMatchObject({ ok: true });
    expect(parseEdit({ ...body, owner: { ...body.owner, phone: '12' } })).toEqual({ ok: false, error: 'owner_phone' });
    expect(parseEdit({ ...body, property: { ...body.property, zip: '1' } })).toEqual({ ok: false, error: 'zip' });
  });

  it('builds call and WhatsApp digits', () => {
    expect(phoneDigits('(954) 100-1122')).toBe('19541001122');
    expect(phoneDigits('+5491155551234')).toBe('5491155551234');
    expect(phoneDigits(undefined)).toBeNull();
  });
});

describe('demo data', () => {
  it('covers every clock state, is consistent and only uses demo ids', async () => {
    const { demoData, isDemoId } = await import('@/lib/admin/demo');
    const d = demoData('2026-12-18');
    expect(d.properties.every((p) => isDemoId(p.id) && d.owners.some((o) => o.id === p.ownerId))).toBe(true);
    const states = new Set(d.onboardings.map((o) => clock(o, '2026-12-18').state));
    expect([...states].sort()).toEqual(['late', 'met', 'missed', 'ok', 'tight', 'waiting']);
    const paused = d.onboardings.find((o) => o.pauses.some((x) => !x.to));
    expect(paused).toBeDefined();
    for (const o of d.onboardings) expect(Object.keys(o.checks).length).toBeGreaterThan(0);
  });
});

describe('operations log and Today', () => {
  const today = '2026-12-18';
  const now = new Date('2026-12-18T15:00:00Z');
  const p = { ...prop, approvalLimit: 400 };
  const mk = (input: Parameters<typeof newEntry>[0], at = now) => newEntry(input, 'p1', 'e1', 'r', at);

  it('validates what is logged', () => {
    expect(parseEntry({ type: 'expense', date: today, text: 'Bulbs' }, today)).toEqual({ ok: false, error: 'amount' });
    expect(parseEntry({ type: 'note', date: '2026-12-19', text: 'x' }, today)).toEqual({ ok: false, error: 'date' });
    expect(parseEntry({ type: 'nope', date: today, text: 'x' }, today)).toEqual({ ok: false, error: 'type' });
    expect(parseEntry({ type: 'expense', date: today, text: 'Bulbs', amount: 12.345, ownerApproved: true }, today)).toMatchObject({ ok: true, value: { amount: 12.35, ownerApproved: true } });
    expect(parseEntry({ type: 'note', date: today, text: 'x', amount: 5 }, today)).toMatchObject({ ok: true, value: { amount: undefined } });
  });

  it('flags expenses above the limit until the owner approves', () => {
    expect(overLimit(mk({ type: 'expense', date: today, text: 'a', amount: 620, ownerApproved: false }), p)).toBe(true);
    expect(overLimit(mk({ type: 'expense', date: today, text: 'a', amount: 620, ownerApproved: true }), p)).toBe(false);
    expect(overLimit(mk({ type: 'expense', date: today, text: 'a', amount: 85, ownerApproved: false }), p)).toBe(false);
  });

  it('counts down the 24 hours to open an incident claim', () => {
    const e = mk({ type: 'incident', date: today, text: 'Broken door' }, new Date(now.getTime() - 20 * 3_600_000));
    expect(claimHoursLeft(e, now)).toBe(4);
    expect(claimHoursLeft(applyEntryOp(e, 'claim'), now)).toBeUndefined();
    expect(() => applyEntryOp(mk({ type: 'note', date: today, text: 'x' }), 'resolve')).toThrow();
  });

  it('lists the most urgent first', () => {
    const late = mk({ type: 'incident', date: today, text: 'Broken door' }, new Date(now.getTime() - 20 * 3_600_000));
    const big = { ...mk({ type: 'expense', date: today, text: 'Dishwasher', amount: 620, ownerApproved: false }), id: 'e2' };
    const o = applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-12-10' }, 'r', today); // day 8, on track
    const items = todayItems({ entries: [big, late], properties: [p], onboardings: [{ ...o, propertyId: 'p1' }], today, now });
    expect(items.map((i) => [i.sev, i.kind])).toEqual([['crit', 'incident'], ['warn', 'expense'], ['info', 'onboarding']]);
  });
});

describe('routines', () => {
  const live = { a: '2026-11-27', b: '2026-12-16' }; // a went live before December, b this week
  const at = (today: string, done: string[] = []) => routinesFor({ today, live, done });
  const coi = (today: string) => at(today).find((i) => i.key === 'coi' && i.period === today.slice(0, 7));

  it('puts the weekly rhythm on its weekdays', () => {
    const mon = at('2026-12-14').filter((i) => i.period === '2026-12-14'); // Monday
    expect(mon.filter((i) => i.key === 'pricing').map((i) => i.propertyId)).toEqual(['a']); // b is not live by Dec 14
    expect(mon.some((i) => i.key === 'bench' && i.state === 'today')).toBe(true);
    expect(mon.some((i) => i.key === 'sendFriday')).toBe(false); // Friday's routine is not out yet
    const fri = at('2026-12-18').filter((i) => i.period === '2026-12-14');
    expect(fri.filter((i) => i.key === 'sendFriday' && i.state === 'today').map((i) => i.propertyId).sort()).toEqual(['a', 'b']);
    expect(fri.find((i) => i.key === 'prepFriday')?.state).toBe('overdue');
  });

  it('keeps an open routine visible after its week, then drops it', () => {
    expect(at('2026-12-21').some((i) => i.id === routineId('sendFriday', '2026-12-14', 'a'))).toBe(true);
    expect(at('2026-12-29').some((i) => i.period === '2026-12-14')).toBe(false);
  });

  it('applies monthly property routines only to properties live before the month', () => {
    const report = at('2026-12-18').filter((i) => i.key === 'monthlyReport');
    expect(report.map((i) => i.propertyId)).toEqual(['a']);
    expect(report[0]).toMatchObject({ due: '2026-12-10', state: 'overdue' });
    expect(coi('2026-12-01')?.due).toBe('2026-12-01'); // Tuesday
    expect(coi('2027-02-01')?.due).toBe('2027-02-01'); // Monday
    expect(coi('2026-08-01')?.due).toBe('2026-08-03'); // Saturday: first business day is Monday
    expect(at('2026-12-18').find((i) => i.key === 'improvement' && i.period === '2026-12')?.due).toBe('2026-12-07'); // first Monday
  });

  it('groups rows by routine and period with a progress count', () => {
    const done = [routineId('pricing', '2026-12-14', 'a')];
    const groups = groupRoutines(at('2026-12-18', done));
    const g = groups.find((x) => x.key === 'pricing' && x.period === '2026-12-14')!;
    expect(g).toMatchObject({ total: 1, doneCount: 1, complete: true, portfolio: false });
    const send = groups.find((x) => x.key === 'sendFriday' && x.period === '2026-12-14')!;
    expect(send).toMatchObject({ total: 2, doneCount: 0, complete: false, state: 'today' });
    expect(groups.find((x) => x.key === 'compliance')?.portfolio).toBe(true);
    // Open groups come before finished ones, most urgent first.
    const firstDone = groups.findIndex((x) => x.complete);
    expect(groups.slice(firstDone).every((x) => x.complete)).toBe(true);
    expect(groups[0].state).toBe('overdue');
  });

  it('takes the most urgent state among the rows still open', () => {
    const only = groupRoutines(at('2026-12-18', [routineId('prepFriday', '2026-12-14', 'a')])).find((x) => x.key === 'prepFriday' && x.period === '2026-12-14')!;
    expect(only.state).toBe('overdue'); // b is still open and overdue
  });

  it('runs the quarterly reviews in January, April, July and October only', () => {
    expect(at('2027-01-04').some((i) => i.key === 'benchReview')).toBe(true);
    expect(at('2026-12-18').some((i) => i.key === 'benchReview')).toBe(false);
  });

  it('marks done ids and sorts open overdue first', () => {
    const items = at('2026-12-18', [routineId('prepFriday', '2026-12-14', 'a')]);
    expect(items.find((i) => i.id === routineId('prepFriday', '2026-12-14', 'a'))?.done).toBe(true);
    const open = items.filter((i) => !i.done);
    expect(open[0].state).toBe('overdue');
    expect(items.slice(0, open.length).every((i) => !i.done)).toBe(true); // done ones go last
    expect(new Set(ROUTINES.map((r) => r.key)).size).toBe(ROUTINES.length);
  });

  it('filters by market, owner and property', () => {
    const miami = { ...prop, market: 'miami' as const };
    const nash = { ...prop, id: 'p2', market: 'nashville' as const, ownerId: 'o2' };
    expect(propertyMatches(miami, { market: 'miami' })).toBe(true);
    expect(propertyMatches(nash, { market: 'miami' })).toBe(false);
    expect(propertyMatches(nash, { owner: 'o2', market: 'nashville' })).toBe(true);
    expect(parseFilter({ market: 'mars', owner: 'zz', property: 'p2' }, [owner], [miami, nash])).toEqual({ property: 'p2' });
    expect(hasFilter({})).toBe(false);
  });
});

describe('receipts', () => {
  const name = 'a'.repeat(32) + '.jpg';
  const body = { type: 'expense', date: '2026-12-18', text: 'Dishwasher', amount: 620 };

  it('accepts a receipt name on expenses and repairs only', () => {
    expect(parseEntry({ ...body, receipt: name }, '2026-12-18')).toMatchObject({ ok: true, value: { receipt: name } });
    expect(parseEntry({ ...body, type: 'repair', receipt: name }, '2026-12-18').ok).toBe(true);
    expect(parseEntry({ ...body, type: 'note', receipt: name }, '2026-12-18')).toEqual({ ok: false, error: 'receipt' });
    expect(parseEntry({ ...body, receipt: '../../etc/passwd' }, '2026-12-18')).toEqual({ ok: false, error: 'receipt' });
    expect(parseEntry(body, '2026-12-18')).toMatchObject({ ok: true, value: { receipt: undefined } });
  });

  it('attaches a receipt later, only to entries that take one', () => {
    const e = newEntry({ type: 'expense', date: '2026-12-18', text: 'x', amount: 5 }, 'p1', 'e1', 'me');
    expect(applyEntryOp(e, 'receipt', name).receipt).toBe(name);
    expect(() => applyEntryOp(e, 'receipt')).toThrow();
    const note = newEntry({ type: 'note', date: '2026-12-18', text: 'x' }, 'p1', 'e2', 'me');
    expect(() => applyEntryOp(note, 'receipt', name)).toThrow();
  });

  it('checks file names, keys and JPEG headers', () => {
    expect(RECEIPT_RE.test(name)).toBe(true);
    expect(RECEIPT_RE.test('A'.repeat(32) + '.jpg')).toBe(false);
    expect(RECEIPT_RE.test(name + '/../x')).toBe(false);
    expect(receiptKey('o1', 'p1', name)).toBe(`receipts/o1/p1/${name}`);
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });
});
