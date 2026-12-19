import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyMonthly, type MonthlyData } from '@/lib/admin/monthly';
import { buildMonthlyPdf } from '@/lib/admin/monthly/pdf';
import { SLOTS_EN, SLOTS_ES } from '@/lib/admin/monthly/slots';

const stays = (n: number) => Array.from({ length: n }, (_, i) => [`2026-11-${String(2 + i * 2).padStart(2, '0')}`, `2026-11-${String(4 + i * 2).padStart(2, '0')}`, '2', String(300 + i * 20), '80', '10', i === 1 ? '-25' : '', '14.5']);
const data = (n: number, costs = 2): MonthlyData => ({
  ...emptyMonthly('2026-11'),
  summary: 'A strong month: three stays at full price, one AC fix before it became a complaint, and the weekend rates held up well.',
  availableNights: '30', ownBlocked: 'Nov 21 to Nov 24', permits: 'City STR renewal, Nov 15', work: 'Pest control, Dec 1. Beach chairs, Dec 4.',
  settings: { cleaningInFeeBase: false, referralCredits: 1, serviceMissed: true, launchMissed: false, hostEarnings30: '' },
  stays: stays(n),
  costs: Array.from({ length: costs }, (_, i) => [`2026-11-${String(3 + i).padStart(2, '0')}`, i % 2 ? 'Operating expense' : 'Repairs and maintenance', i % 2 ? 'Coffee pods, soap, trash bags' : 'Bedroom AC filter and coil cleaning', String(40 + i * 11.5), i === 1 ? 'None' : 'Attached']),
});

describe('monthly pdf', () => {
  it('lists the same 72 sample values in both templates', () => {
    expect(SLOTS_EN).toHaveLength(72);
    expect(SLOTS_ES).toHaveLength(72);
    SLOTS_EN.forEach((s, i) => expect(s.p).toBe(SLOTS_ES[i].p));
  });
  for (const lang of ['en', 'es'] as const) {
    it(`builds the ${lang} report on 2 pages and on 3 when it overflows`, async () => {
      const head = { lang, owner: 'Laura Mendoza', property: 'Brickell 2BR, Unit 3104', month: lang === 'es' ? 'noviembre 2026' : 'November 2026' };
      const out = process.env.MONTHLY_OUT;
      const two = await buildMonthlyPdf(data(3), head);
      const three = await buildMonthlyPdf(data(9, 7), head);
      expect(Buffer.from(two.slice(0, 5)).toString()).toBe('%PDF-');
      expect(three.length).toBeGreaterThan(two.length);
      if (out) { writeFileSync(`${out}-${lang}-2.pdf`, two); writeFileSync(`${out}-${lang}-3.pdf`, three); }
      const { PDFDocument } = await import('pdf-lib');
      expect((await PDFDocument.load(two)).getPageCount()).toBe(2);
      expect((await PDFDocument.load(three)).getPageCount()).toBe(3);
    });
  }
});
