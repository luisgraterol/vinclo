import { describe, expect, it } from 'vitest';
import type { Entry } from '@/lib/admin/entries';
import { applyFridayStatus, emptyFriday, newFriday, routineMonday } from '@/lib/admin/friday';
import { applyMonthlyStatus, emptyMonthly, newMonthly } from '@/lib/admin/monthly';
import { newOnboarding } from '@/lib/admin/onboarding';
import { dueReports, groupTimeline, reportHref, timelineEvents } from '@/lib/admin/timeline';

const entry = (id: string, date: string, createdAt: string): Entry => ({ id, propertyId: 'p', type: 'note', date, text: id, status: 'done', createdAt, by: 'x' }) as Entry;

describe('timeline', () => {
  it('groups entries and report events by month, newest first', () => {
    const sentF = applyFridayStatus(applyFridayStatus(newFriday('p', '2026-12-10', emptyFriday(), 'me', new Date('2026-12-11T12:00:00Z')), 'ready'), 'sent', new Date('2026-12-11T15:00:00Z'));
    const readyM = applyMonthlyStatus(newMonthly('p', '2026-11', 'en', emptyMonthly('2026-11'), 'me'), 'ready', new Date('2026-12-05T12:00:00Z'));
    const draftF = newFriday('p', '2026-12-17', emptyFriday(), 'me');
    const ev = timelineEvents({ onboarding: null, fridays: [sentF, draftF], monthlies: [readyM] });
    expect(ev.map((e) => e.id).sort()).toEqual(['ff-2026-12-10', 'mo-2026-11']); // drafts are not events
    const g = groupTimeline([entry('a', '2026-12-08', '2026-12-08T10:00:00Z'), entry('b', '2026-11-20', '2026-11-20T10:00:00Z')], ev);
    expect(g.map((x) => x.month)).toEqual(['2026-12', '2026-11']);
    expect(g[0].rows.map((r) => r.key)).toEqual(['ff-2026-12-10', 'e-a', 'mo-2026-11']); // Dec 11, Dec 8, Dec 5
    expect(g[0].label).toBe('December 2026');
  });
  it('lists the go-live milestone', () => {
    const o = newOnboarding('p', false, 'me');
    o.milestones.live = '2026-11-28';
    expect(timelineEvents({ onboarding: o, fridays: [], monthlies: [] })).toEqual([expect.objectContaining({ title: 'Went live', date: '2026-11-28' })]);
  });
});

describe('due reports and routine links', () => {
  it('asks for last week and last month until they are sent', () => {
    const base = { today: '2026-12-19', live: '2026-11-28', fridays: [], monthlies: [] };
    expect(dueReports(base).map((d) => `${d.tab}:${d.period}:${d.status}`)).toEqual(['friday:2026-12-17:none', 'monthly:2026-11:none']);
    const sent = applyFridayStatus(applyFridayStatus(newFriday('p', '2026-12-17', emptyFriday(), 'me'), 'ready'), 'sent');
    expect(dueReports({ ...base, fridays: [sent] }).map((d) => d.tab)).toEqual(['monthly']);
    expect(dueReports({ ...base, live: '2026-12-01' }).map((d) => d.tab)).toEqual(['friday']); // live after November: no November report
    expect(dueReports({ ...base, live: undefined })).toEqual([]);
  });
  it('sends each routine to the right week or month', () => {
    // "Send the Friday File" for the week of Monday Dec 14 covers Dec 11 to Dec 17
    expect(routineMonday('2026-12-17')).toBe('2026-12-14');
    expect(reportHref({ key: 'sendFriday', period: '2026-12-14', propertyId: 'x' })).toBe('/admin/properties/x?tab=friday&week=2026-12-17');
    expect(reportHref({ key: 'prepFriday', period: '2026-12-14', propertyId: 'x' })).toBe('/admin/properties/x?tab=friday&week=2026-12-17');
    expect(reportHref({ key: 'monthlyReport', period: '2026-12', propertyId: 'x' })).toBe('/admin/properties/x?tab=monthly&month=2026-11');
    expect(reportHref({ key: 'pricing', period: '2026-12-14', propertyId: 'x' })).toBeUndefined();
    expect(reportHref({ key: 'monthlyReport', period: '2026-12' })).toBeUndefined();
  });
});
