import { describe, expect, it } from 'vitest';
import type { Entry } from '@/lib/admin/entries';
import { applyFridayStatus, emptyFriday, fileNumber, firstWeekEnd, includedIn, isWeekEnd, newFriday, ownerShort, parseFriday, prefill, routineMonday, shiftWeek, tiles, weekEndOf, weekLabel, weekStartOf } from '@/lib/admin/friday';

// 2026-10-08 is a Thursday.
const entry = (o: Partial<Entry> & Pick<Entry, 'type' | 'date' | 'text'>): Entry => ({ id: 'e', propertyId: 'p', createdAt: '2026-10-05T00:00:00Z', by: 'x', ...o }) as Entry;

describe('friday weeks', () => {
  it('runs Friday to Thursday', () => {
    expect(weekEndOf('2026-10-08')).toBe('2026-10-08');
    expect(weekEndOf('2026-10-09')).toBe('2026-10-08');
    expect(weekEndOf('2026-10-14')).toBe('2026-10-08');
    expect(weekEndOf('2026-10-15')).toBe('2026-10-15');
    expect(weekStartOf('2026-10-08')).toBe('2026-10-02');
    expect(shiftWeek('2026-10-08', -1)).toBe('2026-10-01');
    expect(isWeekEnd('2026-10-08')).toBe(true);
    expect(isWeekEnd('2026-10-09')).toBe(false);
    expect(isWeekEnd('nope')).toBe(false);
    expect(weekLabel('2026-10-08')).toBe('Fri, Oct 2 to Thu, Oct 8');
    expect(routineMonday('2026-10-08')).toBe('2026-10-05');
  });
  it('numbers files from the week that holds go-live', () => {
    expect(firstWeekEnd('2026-10-03')).toBe('2026-10-08');
    expect(fileNumber('2026-10-03', '2026-10-08')).toBe(1);
    expect(fileNumber('2026-10-03', '2026-10-22')).toBe(3);
    expect(includedIn('2026-10-08', '2026-10-08')).toBe(true);
    expect(includedIn('2026-10-09', '2026-10-08')).toBe(false);
    expect(includedIn(undefined, '2026-10-08')).toBe(false);
  });
});

describe('friday prefill', () => {
  it('builds the draft from the week of the log', () => {
    const p = prefill({
      weekEnd: '2026-10-08', property: { approvalLimit: 100 },
      entries: [
        entry({ type: 'turnover', date: '2026-10-04', text: 'clean' }),
        entry({ type: 'turnover', date: '2026-09-20', text: 'old' }),
        entry({ type: 'repair', date: '2026-10-05', text: 'AC', amount: 95 }),
        entry({ type: 'expense', date: '2026-10-06', text: 'Sofa', amount: 400, receipt: 'x.jpg' }),
        entry({ type: 'request', date: '2026-10-07', text: 'Block Nov 21' }),
      ],
    });
    expect(p.tables.turnovers).toHaveLength(1);
    expect(p.tables.repairs.map((r) => r[1])).toEqual(['AC', 'Sofa']);
    expect(p.tables.repairs[1][3]).toBe('Vinclo');
    expect(p.tables.repairs[1][5]).toBe('Attached');
    expect(p.tables.requests).toHaveLength(1);
    expect(p.noDecision).toBe(false);
    expect(p.decisions).toContain('Sofa');
  });
});

describe('friday parse', () => {
  it('cleans values and drops empty rows', () => {
    const r = parseFriday({ summary: '  a   b ', tables: { repairs: [['2026-10-05', 'AC', '', 'HVAC', '95.5', 'Attached'], ['', '', '', '', '', '']] }, booked: { n30: '19', of30: 'x' } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.summary).toBe('a b');
      expect(r.value.tables.repairs).toHaveLength(1);
      expect(r.value.booked.of30).toBe('');
      expect(r.value.booked.n30).toBe('19');
    }
  });
  it('rejects too many rows, and a missing decision', () => {
    expect(parseFriday({ tables: { reviews: [[], [], [], []].map(() => ['2026-10-05', '5', 'x', 'y']) } })).toEqual({ ok: false, error: 'rows:reviews' });
    expect(parseFriday({ noDecision: false, decisions: '' })).toEqual({ ok: false, error: 'decisions' });
    expect(parseFriday(null).ok).toBe(false);
  });
  it('never carries vendor names into the who column', () => {
    const r = parseFriday({ tables: { repairs: [['2026-10-05', 'AC', '', 'HVAC', '1', 'None']] } });
    expect(r.ok && r.value.tables.repairs[0][3]).toBe('HVAC');
  });
});

describe('friday status and tiles', () => {
  it('goes draft, ready, sent and then stays', () => {
    const f = newFriday('p', '2026-10-08', emptyFriday(), 'me');
    expect(() => applyFridayStatus(f, 'sent')).toThrow('not_ready');
    const r = applyFridayStatus(f, 'ready');
    expect(r.readyAt).toBeTruthy();
    expect(applyFridayStatus(r, 'draft').readyAt).toBeUndefined();
    const s = applyFridayStatus(r, 'sent');
    expect(s.sentAt).toBeTruthy();
    expect(() => applyFridayStatus(s, 'draft')).toThrow('already_sent');
  });
  it('counts the band from the tables', () => {
    const d = emptyFriday();
    d.tables.stays = [['A', '2026-10-02', '2026-10-04', '2', '4', ''], ['B', '2026-10-04', '2026-10-07', '3', '2', '']];
    d.tables.turnovers = [['2026-10-04', '', '', 'Passed', ''], ['2026-10-07', '', '', 'Hold', '']];
    expect(tiles(d).map((t) => t.value).slice(0, 3)).toEqual(['2', '5', '1 / 2']);
  });
  it('shortens owner names', () => { expect(ownerShort({ firstName: 'Laura', lastName: 'Mendoza' })).toBe('Laura M.'); });
});
