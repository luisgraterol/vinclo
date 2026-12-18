import { describe, expect, it } from 'vitest';
import { PHASES, applyOp, clock, newProperty, nextStep, OpError, pausedDays, type Property } from '@/lib/admin/onboarding';
import { messagesFor } from '@/lib/admin/onboardingMessages';

const base = (): Property =>
  newProperty({ address: '100 Main St', market: 'miami', ownerName: 'Ana Pérez', lang: 'es', founder: true, express: false }, 'p1', 'r@x.com', new Date('2026-01-01T00:00:00Z'));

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
    expect(p.status).toBe('live');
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

describe('messagesFor', () => {
  it('fills known values in the owner language and leaves unknowns bracketed', () => {
    const p = applyOp(base(), { op: 'milestone', key: 'slotOpened', date: '2026-01-10' }, 'r', '2026-01-10');
    const welcome = messagesFor(p, '2026-01-10').find((m) => m.key === 'welcome')!;
    expect(welcome.body).toContain('Bienvenido, Ana.');
    expect(welcome.body).toContain('su cupo abre el 2026-01-10');
    expect(welcome.body).toContain('[horario A]');
    expect(messagesFor(p, '2026-01-10').find((m) => m.key === 'reminder')!.body).toContain('2026-01-24');
  });
});

import { formatPhone, normalizePhone } from '@/lib/admin/phone';
import { addressLine } from '@/lib/admin/onboarding';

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

describe('addressLine', () => {
  it('joins the parts that exist', () => {
    expect(addressLine({ address: '1285 Windsor Lane', unit: '102', neighborhood: 'Brickell', city: 'Miami', state: 'FL', zip: '33131' })).toBe('1285 Windsor Lane, 102, Brickell, Miami, FL 33131');
    expect(addressLine({ address: '1285 Windsor Lane' })).toBe('1285 Windsor Lane');
  });
});

describe('owner first name', () => {
  it('uses the first name field in messages, falling back to the first word of the full name', () => {
    const p = { ...base(), ownerName: 'Ana María Pérez', ownerFirstName: 'Ana María' };
    expect(messagesFor(p, '2026-01-10').find((m) => m.key === 'reminder')!.body).toContain('Hola Ana María,');
    expect(messagesFor(base(), '2026-01-10').find((m) => m.key === 'reminder')!.body).toContain('Hola Ana,');
  });
});
