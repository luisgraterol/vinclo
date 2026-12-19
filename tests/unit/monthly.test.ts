import { describe, expect, it } from 'vitest';
import type { Entry } from '@/lib/admin/entries';
import { applyMonthlyStatus, calcMonthly, dateLong, dateShort, defaultDueBy, emptyMonthly, includedInMonth, monthEnd, monthLabel, newMonthly, parseMonthly, prefillCosts, reportMonth, routineMonth, shiftMonth, usd, usdParens, type MonthlyData } from '@/lib/admin/monthly';

const sample = (over: Partial<MonthlyData['settings']> = {}): MonthlyData => ({
  ...emptyMonthly('2026-11'),
  availableNights: '30',
  settings: { cleaningInFeeBase: true, referralCredits: 1, serviceMissed: true, launchMissed: true, hostEarnings30: '500', ...over },
  stays: [
    ['2026-11-02', '2026-11-06', '4', '600', '80', '20', '-30', '18'],
    ['2026-11-10', '2026-11-13', '3', '450', '60', '', '', '13.5'],
  ],
  costs: [['2026-11-05', 'Repairs and maintenance', 'AC filter', '95', 'Attached'], ['2026-11-07', 'Operating expense', 'Restock', '38.4', 'None']],
});

describe('monthly months', () => {
  it('moves between months and names them', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(reportMonth('2026-12-19')).toBe('2026-11');
    expect(routineMonth('2026-11')).toBe('2026-12');
    expect(defaultDueBy('2026-11')).toBe('2026-12-20');
    expect(monthEnd('2026-02')).toBe('2026-02-28');
    expect(monthLabel('2026-11', 'en')).toBe('November 2026');
    expect(monthLabel('2026-11', 'es')).toBe('noviembre 2026');
    expect(dateShort('2026-12-05', 'en')).toBe('Dec 5');
    expect(dateShort('2026-12-05', 'es')).toBe('5 dic');
    expect(dateLong('2026-12-20', 'en')).toBe('Dec 20, 2026');
    expect(includedInMonth('2026-11-30', '2026-11')).toBe(true);
    expect(includedInMonth('2026-12-01', '2026-11')).toBe(false);
  });
});

describe('monthly calculation (matches the D21 sheet)', () => {
  it('computes the fee, credits, balance and net', () => {
    const c = calcMonthly(sample());
    expect(c.nights).toBe(7);
    expect(c.totalPayout).toBe(114850);
    expect(c.feeBase).toBe(114850); // cleaning included, as the sheet's switch says
    expect(c.fee).toBe(22970);
    expect(c.paidToYou).toBe(91880);
    expect(c.referral).toBe(11485); // fee base x (20% - 10%)
    expect(c.service).toBe(5743); // 25% of the fee
    expect(c.launch).toBe(10000); // 20% of the first 30 days' earnings
    expect(c.credits).toBe(27228);
    expect(c.costs).toBe(13340);
    expect(c.balance).toBe(-13888); // negative: we pay the owner
    expect(c.net).toBe(105768);
    expect(c.paidToYou + c.fee).toBe(c.totalPayout);
    expect(c.occupancy).toBeCloseTo(7 / 30);
    expect(c.creditLines.map((l) => l.key)).toEqual(['referral', 'service', 'launch']);
  });
  it('leaves cleaning out of the fee base by default', () => {
    const c = calcMonthly(sample({ referralCredits: 0, serviceMissed: false, launchMissed: false, cleaningInFeeBase: false }));
    expect(c.feeBase).toBe(114850 - 14000);
    expect(c.fee).toBe(Math.round(100850 * 0.2));
    expect(c.credits).toBe(0);
    expect(c.balance).toBe(13340);
    expect(c.net).toBe(c.paidToYou - 13340);
  });
  it('an empty month is all zeros', () => {
    const c = calcMonthly(emptyMonthly('2026-11'));
    expect(c.net).toBe(0);
    expect(c.occupancy).toBeNull();
    expect(c.adr).toBe(0);
  });
  it('formats money', () => {
    expect(usd(123456)).toBe('$1,234.56');
    expect(usd(-500)).toBe('-$5.00');
    expect(usdParens(1800)).toBe('($18.00)');
    expect(usdParens(-4673)).toBe('(-$46.73)');
    expect(usdParens(0)).toBe('$0.00');
  });
});

describe('monthly prefill and parse', () => {
  const e = (o: Partial<Entry> & Pick<Entry, 'type' | 'date' | 'text'>) => ({ id: 'x', propertyId: 'p', createdAt: '', by: '', ...o }) as Entry;
  it('takes the month\'s costs from the log', () => {
    const rows = prefillCosts([e({ type: 'repair', date: '2026-11-05', text: 'AC', amount: 95, receipt: 'a.jpg' }), e({ type: 'expense', date: '2026-10-30', text: 'old', amount: 5 }), e({ type: 'turnover', date: '2026-11-06', text: 'clean' }), e({ type: 'expense', date: '2026-11-02', text: 'Soap', amount: 12.5 })], '2026-11');
    expect(rows.map((r) => r[2])).toEqual(['Soap', 'AC']);
    expect(rows[1][4]).toBe('Attached');
    expect(rows[0][4]).toBe('None');
  });
  it('cleans values, fills nights and drops empty rows', () => {
    const r = parseMonthly({ summary: '  ok ', stays: [['2026-11-02', '2026-11-05', '', '300', '', '', '-20', '9'], ['', '', '', '', '', '', '', '']], costs: [], settings: { cleaningInFeeBase: true } }, '2026-11');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.stays).toHaveLength(1);
      expect(r.value.stays[0][2]).toBe('3');
      expect(r.value.stays[0][6]).toBe('-20');
      expect(r.value.settings.cleaningInFeeBase).toBe(true);
    }
  });
  it('rejects too many rows', () => {
    expect(parseMonthly({ stays: Array.from({ length: 17 }, () => ['2026-11-02']) }, '2026-11')).toEqual({ ok: false, error: 'rows:stays' });
    expect(parseMonthly(null, '2026-11').ok).toBe(false);
  });
});

describe('monthly status', () => {
  it('goes draft, ready, sent and stays', () => {
    const f = newMonthly('p', '2026-11', 'en', emptyMonthly('2026-11'), 'me');
    expect(() => applyMonthlyStatus(f, 'sent')).toThrow('not_ready');
    const r = applyMonthlyStatus(f, 'ready');
    const s = applyMonthlyStatus(r, 'sent');
    expect(s.sentAt).toBeTruthy();
    expect(() => applyMonthlyStatus(s, 'draft')).toThrow('already_sent');
  });
});

import { demoMonthlies } from '@/lib/admin/demo';
describe('demo monthly reports', () => {
  it('are valid and the complete one balances', () => {
    const [ready, draft] = demoMonthlies('2026-11');
    expect(ready.status).toBe('ready');
    expect(draft.status).toBe('draft');
    for (const f of [ready, draft]) expect(parseMonthly(f.data, '2026-11').ok).toBe(true);
    const c = calcMonthly(ready.data);
    expect(c.paidToYou + c.fee).toBe(c.totalPayout);
    expect(c.net).toBe(c.paidToYou - c.balance);
  });
});
