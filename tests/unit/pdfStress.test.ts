import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyFriday, parseFriday } from '@/lib/admin/friday';
import { buildFridayPdf } from '@/lib/admin/friday/pdf';
import { emptyMonthly, parseMonthly } from '@/lib/admin/monthly';
import { buildMonthlyPdf } from '@/lib/admin/monthly/pdf';

const OUT = process.env.QA_OUT;
const weird = ['Ñandú ñ á é í ó ú ü ¿¡ “quotes” – dash', '😀 emoji 🏠', '日本語のテスト', 'العربية', 'tab\there\nnewline', '<script>alert(1)</script>', 'A'.repeat(400), '   ', 'ﬁ ligature ™ € £ ½'];

describe('pdf survives odd text', () => {
  for (const [i, w] of weird.entries()) {
    it(`friday: ${JSON.stringify(w).slice(0, 24)}`, async () => {
      const raw = { ...emptyFriday(), summary: w, noDecision: false, decisions: w.trim() || 'x', preparedBy: w, weekAhead: [w], datesToKnow: [w], messages: '12',
        tables: { ...emptyFriday().tables, stays: [[w, '2026-12-01', '2026-12-03', '2', '2', w]], repairs: [['2026-12-02', w, w, w, '12', 'Attached']], issues: [[w, w, w]], reviews: [['2026-12-02', '5', w, w]], requests: [[w, '2026-12-02', w]] } };
      const p = parseFriday(raw);
      expect(p.ok).toBe(true);
      if (!p.ok) return;
      const bytes = await buildFridayPdf(p.value, { owner: w.slice(0, 20), property: w.slice(0, 60), week: w.slice(0, 40), fileNo: '001', approvalLimit: 100 });
      expect(bytes.length).toBeGreaterThan(50_000);
      if (OUT && i < 4) writeFileSync(`${OUT}/friday-weird-${i}.pdf`, bytes);
    });
    for (const lang of ['en', 'es'] as const) {
      it(`monthly ${lang}: ${JSON.stringify(w).slice(0, 24)}`, async () => {
        const raw = { ...emptyMonthly('2026-11'), summary: w, ownBlocked: w, permits: w, work: w,
          stays: [['2026-11-02', '2026-11-05', '3', '300', '40', '0', '0', '9']], costs: [['2026-11-03', w, w, '12.5', 'Attached']] };
        const p = parseMonthly(raw, '2026-11');
        expect(p.ok).toBe(true);
        if (!p.ok) return;
        const bytes = await buildMonthlyPdf(p.value, { lang, owner: w.slice(0, 40), property: w.slice(0, 80), month: 'noviembre 2026' });
        if (OUT && i < 4) writeFileSync(`${OUT}/monthly-weird-${lang}-${i}.pdf`, bytes);
        expect(bytes.length).toBeGreaterThan(30_000);
      });
    }
  }
});

import fontkit from '@pdf-lib/fontkit';
import { PDFDocument } from 'pdf-lib';
import { printable } from '@/lib/admin/pdfText';
import { DM_SANS_REGULAR } from '@/lib/admin/friday/assets';
import { calcMonthly, MAX_COSTS, MAX_STAYS } from '@/lib/admin/monthly';

describe('printable text', () => {
  it('keeps Latin text and drops what the font cannot draw', async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const f = await pdf.embedFont(Buffer.from(DM_SANS_REGULAR, 'base64'), { subset: true });
    expect(printable(f, 'Ñandú está aquí – $1,200.50')).toBe('Ñandú está aquí – $1,200.50');
    expect(printable(f, '😀 hola 🏠\nmundo\t日本語')).toBe('hola mundo');
    expect(printable(f, '   ')).toBe('');
  });
});

describe('monthly extremes', () => {
  it('fits the most rows the editor allows, and huge or negative money', async () => {
    const stays = Array.from({ length: MAX_STAYS }, (_, i) => [`2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, `2026-11-${String(2 + (i % 28)).padStart(2, '0')}`, '1', '123456.78', '999.99', '10', '-5000', '4567.89']);
    const costs = Array.from({ length: MAX_COSTS }, (_, i) => [`2026-11-${String(1 + i).padStart(2, '0')}`, 'Repairs and maintenance of the building', 'A really long description of what happened and what it cost the owner', '99999.99', i % 2 ? 'None' : 'Attached']);
    const p = parseMonthly({ ...emptyMonthly('2026-11'), summary: 'x '.repeat(160), availableNights: '30', stays, costs, settings: { referralCredits: 3, serviceMissed: true, launchMissed: true, hostEarnings30: '99999', cleaningInFeeBase: false } }, '2026-11');
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const c = calcMonthly(p.value);
    expect(c.creditLines).toHaveLength(3);
    for (const lang of ['en', 'es'] as const) {
      const bytes = await buildMonthlyPdf(p.value, { lang, owner: 'Alejandro José Fernández-Villaverde', property: '1010 Washington Avenue, Unit 5C, South Beach', month: lang === 'es' ? 'noviembre 2026' : 'November 2026' });
      if (OUT) writeFileSync(`${OUT}/monthly-max-${lang}.pdf`, bytes);
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
    }
  });
});
