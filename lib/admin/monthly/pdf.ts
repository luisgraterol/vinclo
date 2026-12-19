// Writes a Monthly Owner Report onto the real template ("D21 · Monthly Owner Report", EN or ES). The template prints grey
// sample values ("$0,000.00", "[Owner name]"); each one is covered with its own background color and the real value is
// written in its place, with the template's own DM Sans fonts. So the PDF looks exactly like the designed document.
// More than 4 stays or costs: page 1 and 2 show the first three plus a "+ N more" row, and a third page lists them all.
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { printable } from '../pdfText';
import { DM_SANS_MEDIUM, DM_SANS_REGULAR, DM_SANS_SEMIBOLD } from '../friday/assets';
import { calcMonthly, CREDIT_LABEL, dateLong, dateShort, usd, usdParens, type MonthlyData } from '../monthly';
import type { Lang } from '../model';
import { DM_SANS_BOLD, TEMPLATE_EN, TEMPLATE_ES } from './assets';
import { SLOTS_EN, SLOTS_ES, type Slot } from './slots';

export interface MonthlyHeader {
  lang: Lang;
  owner: string; // "Laura Mendoza"
  property: string; // "Brickell 2BR, Unit 3104"
  month: string; // "November 2026"
  manager?: string;
}

const NAVY = rgb(20 / 255, 50 / 255, 79 / 255);
const WHITE = rgb(1, 1, 1);
const HAIR = rgb(231 / 255, 229 / 255, 224 / 255);
const CREAM = rgb(249 / 255, 248 / 255, 244 / 255);
const GOLD = rgb(202 / 255, 154 / 255, 70 / 255);
const col = (c: [number, number, number]) => rgb(c[0] / 255, c[1] / 255, c[2] / 255);

interface Fonts { regular: PDFFont; medium: PDFFont; semi: PDFFont; bold: PDFFont }

const TEXT = {
  en: {
    availSub: (n: string) => `Out of ${n} available`,
    due: (d: string) => `Due within 10 days, by ${d}. If the balance is negative, we pay it to you`,
    page: (n: number, t: number) => `Page ${n} of ${t}`,
    moreStays: (n: number) => `+ ${n} more stays, full list on page 3`,
    moreCosts: (n: number) => `+ ${n} more costs, full list on page 3`,
    none: 'None',
    contTitle: 'Statement detail',
    staysTitle: 'All stays this month', costsTitle: 'All operating costs we covered',
    staysHead: ['CHECK-IN', 'CHECK-OUT', 'NIGHTS', 'PAYOUT'], costsHead: ['DATE', 'CATEGORY', 'WHAT IT WAS', 'RECEIPT', 'AMOUNT'],
    total: 'Total', totalCosts: 'Total operating costs',
  },
  es: {
    availSub: (n: string) => `De ${n} disponibles`,
    due: (d: string) => `Vence en 10 días, el ${d}. Si el saldo es negativo, se lo pagamos en esa`,
    page: (n: number, t: number) => `Página ${n} de ${t}`,
    moreStays: (n: number) => `+ ${n} estadías más, lista completa en la página 3`,
    moreCosts: (n: number) => `+ ${n} costos más, lista completa en la página 3`,
    none: 'Ninguno',
    contTitle: 'Detalle del estado de cuenta',
    staysTitle: 'Todas las estadías del mes', costsTitle: 'Todos los costos operativos cubiertos',
    staysHead: ['ENTRADA', 'SALIDA', 'NOCHES', 'PAGO'], costsHead: ['FECHA', 'CATEGORÍA', 'QUÉ FUE', 'RECIBO', 'MONTO'],
    total: 'Total', totalCosts: 'Total de costos operativos',
  },
} as const;

/** Shrinks a line to fit, then cuts it with an ellipsis. */
function fit(font: PDFFont, text: string, size: number, width: number, min: number) {
  text = printable(font, text);
  let s = size;
  while (s > min && font.widthOfTextAtSize(text, s) > width) s -= 0.2;
  if (font.widthOfTextAtSize(text, s) <= width) return { text, size: s };
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, s) > width) t = t.slice(0, -1);
  return { text: `${t.trimEnd()}…`, size: s };
}

/** Breaks text into at most `lines` lines; the last one is cut with an ellipsis if it still does not fit. */
function wrap(font: PDFFont, text: string, size: number, width: number, lines: number): string[] {
  const words = printable(font, text).split(' ').filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      out.push(line);
      line = words[i];
      if (out.length === lines - 1) { line = words.slice(i).join(' '); break; }
    }
  }
  if (line) out.push(line);
  return out.slice(0, lines).map((l, i, a) => (i === a.length - 1 ? fit(font, l, size, width, size).text : l));
}

type Align = 'left' | 'right' | 'center';
function put(page: PDFPage, font: PDFFont, text: string, x: number, y: number, o: { size: number; color?: ReturnType<typeof rgb>; align?: Align; w?: number; min?: number }) {
  text = printable(font, text);
  if (!text) return;
  const f = o.w ? fit(font, text, o.size, o.w, o.min ?? o.size - 1.5) : { text, size: o.size };
  const width = font.widthOfTextAtSize(f.text, f.size);
  const at = o.align === 'right' ? x - width : o.align === 'center' ? x - width / 2 : x;
  page.drawText(f.text, { x: at, y, size: f.size, font, color: o.color ?? NAVY });
}

/** Letter-spaced capitals, like the template's small labels. */
function spaced(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size: number, spacing: number, color: ReturnType<typeof rgb>, rightEdge?: number) {
  text = printable(font, text);
  const width = [...text].reduce((t, c) => t + font.widthOfTextAtSize(c, size) + spacing, -spacing);
  let cx = rightEdge !== undefined ? rightEdge - width : x;
  for (const c of text) {
    page.drawText(c, { x: cx, y, size, font, color });
    cx += font.widthOfTextAtSize(c, size) + spacing;
  }
}

const cover = (page: PDFPage, s: Slot, padX = 1.6) => page.drawRectangle({ x: s.x - padX, y: s.y - s.sz * 0.28, width: s.w + padX * 2, height: s.sz * 1.18, color: col(s.bg) });

// ---- Slot roles. Both languages list the template's 72 sample values in this order.
const R = {
  head1: 0, owner: 1, property: 2, month: 3, net: 4, revenue: 5, nights: 6, availSub: 7, occupancy: 8, adr: 9, brief: 10,
  stay: (r: number) => 11 + r * 4, // check-in, check-out, nights, payout
  totNights: 27, totPayout: 28, ownBlocked: 29, permits: 30, work: 31, foot1: 32,
  head2: 33, sub: [34, 35, 36, 37], acc: 38, clean: 39, other: 40, adj: 41, hostFee: 42, totalPay: 43, toVinclo: 44, toYou: 45,
  cr1: 46, cr1a: 47, cr2: 48, cr2a: 49, totCredits: 50, costs: 51, lessCredits: 52, balance: 53, due: 54, airbnbPaid: 55, lessBalance: 56, net2: 57,
  cost: (r: number) => 58 + r * 3, // date, receipt, amount
  totCosts: 70, foot2: 71,
};
const BOLD_SLOTS = new Set([4, 5, 6, 8, 9, 27, 28, 43, 50, 53, 57, 70]);

interface Prepared { fonts: Fonts; slots: Slot[]; t: (typeof TEXT)[Lang]; lang: Lang }

const stayPayout = (r: string[]) => {
  const c = (v: string) => Math.round((Number(v) || 0) * 100);
  return c(r[3]) + c(r[4]) + c(r[5]) + c(r[6]) - c(r[7]);
};

/** Builds the PDF: the two template pages, plus a third when stays or costs do not fit. */
export async function buildMonthlyPdf(data: MonthlyData, head: MonthlyHeader): Promise<Uint8Array> {
  const lang = head.lang;
  const bytes = Buffer.from(lang === 'es' ? TEMPLATE_ES : TEMPLATE_EN, 'base64');
  const pdf = await PDFDocument.load(bytes);
  pdf.registerFontkit(fontkit);
  const embed = (b64: string) => pdf.embedFont(Buffer.from(b64, 'base64'), { subset: true });
  const fonts: Fonts = { regular: await embed(DM_SANS_REGULAR), medium: await embed(DM_SANS_MEDIUM), semi: await embed(DM_SANS_SEMIBOLD), bold: await embed(DM_SANS_BOLD) };
  const slots = lang === 'es' ? SLOTS_ES : SLOTS_EN;
  const t = TEXT[lang];
  const prep: Prepared = { fonts, slots, t, lang };
  const [p1, p2] = pdf.getPages();
  const c = calcMonthly(data);
  const manyStays = data.stays.length > 4, manyCosts = data.costs.length > 4;
  const total = manyStays || manyCosts ? 3 : 2;

  const S = (i: number) => slots[i];
  /** Covers slot i and writes `text` in its place. */
  const fill = (page: PDFPage, i: number, text: string, o: { align?: Align; white?: boolean; w?: number; font?: PDFFont } = {}) => {
    const s = S(i);
    cover(page, s);
    const font = o.font ?? (BOLD_SLOTS.has(i) ? fonts.bold : fonts.regular);
    const right = o.align === 'right';
    put(page, font, text, right ? s.x + s.w : s.x, s.y, { size: s.sz, color: o.white ? WHITE : NAVY, align: o.align, w: o.w, min: s.sz - 4 });
  };
  const money = (page: PDFPage, i: number, text: string, white = false) => fill(page, i, text, { align: 'right', white });

  // ---- Page 1
  const headerLine = `${head.property} · ${head.month}`;
  for (const [page, i] of [[p1, R.head1], [p2, R.head2]] as const) {
    const s = S(i);
    cover(page, s, 2);
    put(page, fonts.semi, headerLine, s.x + s.w, s.y, { size: s.sz, color: col(s.fg), align: 'right', w: 230, min: 6 });
  }
  fill(p1, R.owner, head.owner, { font: fonts.regular, w: 125 });
  fill(p1, R.property, head.property, { font: fonts.regular, w: 125 });
  fill(p1, R.month, head.month, { font: fonts.regular, w: 125 });
  fill(p1, R.net, usd(c.net), { white: true, w: 88 }); // left-aligned inside its tile, shrinks for big figures
  fill(p1, R.revenue, usd(c.totalPayout), { w: 88 });
  fill(p1, R.nights, String(c.nights));
  { // "Out of N available" is printed text with the number in it
    const s = S(R.availSub);
    cover(p1, s, 2);
    put(p1, fonts.regular, t.availSub(data.availableNights || '–'), s.x, s.y, { size: s.sz, color: col(s.fg) });
  }
  fill(p1, R.occupancy, c.occupancy === null ? '–' : `${(c.occupancy * 100).toFixed(1)}%`);
  fill(p1, R.adr, usd(c.adr), { w: 88 });
  { // the month in brief: up to three lines in the cream box
    const s = S(R.brief);
    cover(p1, s, 2);
    wrap(fonts.regular, data.summary, 9, 495, 3).forEach((l, k) => put(p1, fonts.regular, l, s.x, s.y - k * 12.5, { size: 9 }));
  }

  // stays: all of them when four or fewer, else the first three and a "+ N more" row
  const shown = manyStays ? data.stays.slice(0, 3) : data.stays;
  for (let r = 0; r < 4; r++) {
    const base = R.stay(r);
    for (let k = 0; k < 4; k++) cover(p1, S(base + k));
    const row = shown[r];
    if (row) {
      put(p1, fonts.regular, dateShort(row[0], lang), S(base).x, S(base).y, { size: 9 });
      put(p1, fonts.regular, dateShort(row[1], lang), S(base + 1).x, S(base + 1).y, { size: 9 });
      put(p1, fonts.regular, row[2], S(base + 2).x + S(base + 2).w, S(base + 2).y, { size: 9, align: 'right' });
      put(p1, fonts.regular, usd(stayPayout(row)), S(base + 3).x + S(base + 3).w, S(base + 3).y, { size: 9, align: 'right' });
    } else if (manyStays && r === 3) {
      const rest = data.stays.slice(3);
      put(p1, fonts.regular, t.moreStays(rest.length), S(base).x, S(base).y, { size: 8.5, color: col(S(R.availSub).fg) });
      put(p1, fonts.regular, String(rest.reduce((n, x) => n + (Number(x[2]) || 0), 0)), S(base + 2).x + S(base + 2).w, S(base + 2).y, { size: 9, align: 'right' });
      put(p1, fonts.regular, usd(rest.reduce((n, x) => n + stayPayout(x), 0)), S(base + 3).x + S(base + 3).w, S(base + 3).y, { size: 9, align: 'right' });
    }
  }
  fill(p1, R.totNights, String(c.nights), { align: 'right' });
  money(p1, R.totPayout, usd(c.totalPayout));

  for (const [i, text] of [[R.ownBlocked, data.ownBlocked], [R.permits, data.permits], [R.work, data.work]] as const) {
    const s = S(i);
    cover(p1, s, 2);
    wrap(fonts.regular, text, 8.5, 148, 3).forEach((l, k) => put(p1, fonts.regular, l, s.x, s.y - k * 11, { size: 8.5 }));
  }

  // ---- Page 2: the statement
  { // gold subtitle: "PROPERTY · MONTH"
    const subs = R.sub.map(S);
    const x0 = Math.min(...subs.map((s) => s.x)), x1 = Math.max(...subs.map((s) => s.x + s.w));
    p2.drawRectangle({ x: x0 - 2, y: subs[0].y - 2.5, width: x1 - x0 + 4, height: 11, color: col(subs[0].bg) });
    spaced(p2, fonts.semi, `${head.property} · ${head.month}`.toUpperCase(), x0, subs[0].y, 7, 1.4, GOLD);
  }
  money(p2, R.acc, usd(c.accommodation));
  money(p2, R.clean, usd(c.cleaning));
  money(p2, R.other, usd(c.other));
  money(p2, R.adj, usd(c.adjustments));
  money(p2, R.hostFee, usdParens(c.hostFee));
  money(p2, R.totalPay, usd(c.totalPayout));
  money(p2, R.toVinclo, usd(c.fee));
  money(p2, R.toYou, usd(c.paidToYou));

  // credits: two rows in the template; a third credit is folded into the second
  const lines = c.creditLines.map((l) => ({ label: CREDIT_LABEL[lang][l.key], amount: l.amount }));
  if (lines.length > 2) {
    const rest = lines.slice(1);
    lines.splice(1, 2, { label: rest.map((l) => l.label).join(' + '), amount: rest.reduce((n, l) => n + l.amount, 0) });
  }
  for (const [lab, amt, line] of [[R.cr1, R.cr1a, lines[0]], [R.cr2, R.cr2a, lines[1]]] as const) {
    cover(p2, S(lab), 2);
    cover(p2, S(amt));
    if (line) {
      put(p2, fonts.regular, line.label, S(lab).x, S(lab).y, { size: 9, w: 185, min: 6.5 });
      put(p2, fonts.regular, usd(line.amount), S(amt).x + S(amt).w, S(amt).y, { size: 9, align: 'right' });
    }
  }
  money(p2, R.totCredits, usd(c.credits));
  money(p2, R.costs, usd(c.costs));
  money(p2, R.lessCredits, usdParens(c.credits));
  money(p2, R.balance, usd(c.balance));
  { // "Due within 10 days, by [date]..." is printed text with the date in it
    const s = S(R.due);
    cover(p2, s, 2);
    put(p2, fonts.regular, t.due(dateLong(data.dueBy, lang)), s.x, s.y, { size: s.sz, color: col(s.fg) });
  }
  money(p2, R.airbnbPaid, usd(c.paidToYou));
  money(p2, R.lessBalance, usdParens(c.balance));
  money(p2, R.net2, usd(c.net), true);

  // operating costs
  const costsShown = manyCosts ? data.costs.slice(0, 3) : data.costs;
  const receipt = (n: number, r: string[]) => (r[4] === 'Attached' ? `R-${String(n).padStart(2, '0')}` : t.none);
  for (let r = 0; r < 4; r++) {
    const base = R.cost(r);
    for (let k = 0; k < 3; k++) cover(p2, S(base + k));
    const row = costsShown[r];
    const y = S(base).y;
    if (row) {
      put(p2, fonts.regular, dateShort(row[0], lang), S(base).x, y, { size: 9 });
      put(p2, fonts.regular, row[1], 113.3, y, { size: 9, w: 120, min: 6.5 });
      put(p2, fonts.regular, row[2], 239.4, y, { size: 9, w: 185, min: 6.5 });
      put(p2, fonts.regular, receipt(r + 1, row), S(base + 1).x, y, { size: 9 });
      put(p2, fonts.regular, usd(Math.round((Number(row[3]) || 0) * 100)), S(base + 2).x + S(base + 2).w, y, { size: 9, align: 'right' });
    } else if (manyCosts && r === 3) {
      const rest = data.costs.slice(3);
      put(p2, fonts.regular, t.moreCosts(rest.length), 239.4, y, { size: 8.5, color: col(S(R.due).fg) });
      put(p2, fonts.regular, usd(rest.reduce((n, x) => n + Math.round((Number(x[3]) || 0) * 100), 0)), S(base + 2).x + S(base + 2).w, y, { size: 9, align: 'right' });
    }
  }
  money(p2, R.totCosts, usd(c.costs));

  // ---- Page 3: everything that did not fit
  if (total === 3) {
    const src = await PDFDocument.load(bytes);
    const [copy] = await pdf.copyPages(src, [1]);
    const p3 = pdf.addPage(copy);
    p3.drawRectangle({ x: 0, y: 36, width: 612, height: 672, color: WHITE });
    const hs = S(R.head2);
    cover(p3, hs, 2);
    put(p3, fonts.semi, headerLine, hs.x + hs.w, hs.y, { size: hs.sz, color: col(hs.fg), align: 'right', w: 230, min: 6 });
    spaced(p3, fonts.semi, `${head.property} · ${head.month}`.toUpperCase(), 43.2, 691.6, 7, 1.4, GOLD);
    put(p3, fonts.bold, t.contTitle, 43.2, 667.4, { size: 18 });
    let y = 640;
    if (manyStays) y = continuation(p3, prep, t.staysTitle, y, 'stays', data);
    if (manyCosts) y = continuation(p3, prep, t.costsTitle, y - 14, 'costs', data);
  }

  // ---- Footers: page numbers
  [[pdf.getPage(0), R.foot1], [pdf.getPage(1), R.foot2], ...(total === 3 ? [[pdf.getPage(2), R.foot2] as const] : [])].forEach(([page, i], k) => {
    const s = S(i as number);
    cover(page as PDFPage, s, 2);
    put(page as PDFPage, fonts.regular, t.page(k + 1, total), s.x + s.w, s.y, { size: s.sz, color: col(s.fg), align: 'right' });
  });

  return pdf.save();
}

/** A full list of stays or costs on the continuation page, drawn in the template's own table style. Returns the next free y. */
function continuation(page: PDFPage, p: Prepared, title: string, top: number, kind: 'stays' | 'costs', data: MonthlyData): number {
  const { fonts, t, lang } = p;
  // Both lists share the page, so the row height shrinks when there are many rows (16 stays + 10 costs still fit above the footer).
  const sections = (data.stays.length > 4 ? 1 : 0) + (data.costs.length > 4 ? 1 : 0);
  const rowsTotal = (data.stays.length > 4 ? data.stays.length + 1 : 0) + (data.costs.length > 4 ? data.costs.length + 1 : 0);
  const PITCH = Math.max(13, Math.min(18.5, (600 - sections * 52) / Math.max(1, rowsTotal)));
  const X0 = 43.2, X1 = 568.8;
  put(page, fonts.bold, title, X0, top - 12, { size: 11 });
  let y = top - 24;
  page.drawRectangle({ x: X0, y: y - 20, width: X1 - X0, height: 20, color: NAVY });
  const head = kind === 'stays' ? t.staysHead : t.costsHead;
  const xs = kind === 'stays' ? [50.2, 181.6, 402.8, 560.5] : [50.2, 113.3, 239.4, 433.9, 560.5];
  head.forEach((h, i) => spaced(page, fonts.semi, h, xs[i], y - 13, 6.5, 1.1, WHITE, (kind === 'stays' && i >= 2) || (kind === 'costs' && i === 4) ? xs[i] : undefined));
  y -= 20;
  const rows = kind === 'stays' ? data.stays : data.costs;
  rows.forEach((r, n) => {
    const base = y - 12.5;
    if (kind === 'stays') {
      put(page, fonts.regular, dateShort(r[0], lang), 50.2, base, { size: 9 });
      put(page, fonts.regular, dateShort(r[1], lang), 181.6, base, { size: 9 });
      put(page, fonts.regular, r[2], 404.2, base, { size: 9, align: 'right' });
      put(page, fonts.regular, usd(stayPayout(r)), 561.8, base, { size: 9, align: 'right' });
    } else {
      put(page, fonts.regular, dateShort(r[0], lang), 50.2, base, { size: 9 });
      put(page, fonts.regular, r[1], 113.3, base, { size: 9, w: 120, min: 6.5 });
      put(page, fonts.regular, r[2], 239.4, base, { size: 9, w: 185, min: 6.5 });
      put(page, fonts.regular, r[4] === 'Attached' ? `R-${String(n + 1).padStart(2, '0')}` : t.none, 433.9, base, { size: 9 });
      put(page, fonts.regular, usd(Math.round((Number(r[3]) || 0) * 100)), 561.8, base, { size: 9, align: 'right' });
    }
    y -= PITCH;
    page.drawRectangle({ x: X0, y: y, width: X1 - X0, height: 0.6, color: HAIR });
  });
  const c = calcMonthly(data);
  page.drawRectangle({ x: X0, y: y - PITCH, width: X1 - X0, height: PITCH, color: CREAM });
  page.drawRectangle({ x: X0, y: y - 0.4, width: X1 - X0, height: 1, color: NAVY });
  put(page, fonts.bold, kind === 'stays' ? t.total : t.totalCosts, 50.2, y - 12.5, { size: 9 });
  if (kind === 'stays') {
    put(page, fonts.bold, String(c.nights), 404.2, y - 12.5, { size: 9, align: 'right' });
    put(page, fonts.bold, usd(c.totalPayout), 561.8, y - 12.5, { size: 9, align: 'right' });
  } else put(page, fonts.bold, usd(c.costs), 561.8, y - 12.5, { size: 9, align: 'right' });
  return y - PITCH;
}
