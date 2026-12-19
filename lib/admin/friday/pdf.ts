// Writes a Friday File onto the real template ("D20 · Friday File template.pdf"). The logo, rules, colors and
// DM Sans fonts are the template's own, so the result looks exactly like the document Rafael and Luis designed.
// All coordinates are in PDF points (letter, origin bottom-left) measured from the template itself.
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { printable } from '../pdfText';
import { dayLabel, tiles, TABLE, type FridayData, type FridayTableKey } from '../friday';
import { DM_SANS_MEDIUM, DM_SANS_REGULAR, DM_SANS_SEMIBOLD, TEMPLATE_PDF } from './assets';

export interface FridayHeader {
  owner: string; // "Laura M."
  property: string; // "Brickell 2BR, Unit 3104"
  week: string; // "Fri, Oct 2 to Thu, Oct 8"
  fileNo: string; // "014"
  approvalLimit?: number; // USD
}

const NAVY = rgb(20 / 255, 50 / 255, 79 / 255);
const WHITE = rgb(1, 1, 1);
const ROW = 16.6; // row pitch of every table in the template
const FIRST = 17.5; // first row's baseline is this far under the header's baseline

interface Fonts { regular: PDFFont; medium: PDFFont; semi: PDFFont }

/** Shrinks a line to fit its width, then cuts it with an ellipsis. */
function fit(font: PDFFont, text: string, size: number, width: number, min: number): { text: string; size: number } {
  text = printable(font, text);
  let s = size;
  while (s > min && font.widthOfTextAtSize(text, s) > width) s -= 0.2;
  if (font.widthOfTextAtSize(text, s) <= width) return { text, size: s };
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, s) > width) t = t.slice(0, -1);
  return { text: `${t.trimEnd()}…`, size: s };
}

/** Breaks text into at most `lines` lines of the given width; the last one gets the ellipsis. */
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

type Align = 'left' | 'center' | 'right';

function put(page: PDFPage, font: PDFFont, text: string, x: number, y: number, o: { size?: number; w?: number; min?: number; color?: ReturnType<typeof rgb>; align?: Align } = {}) {
  text = printable(font, text);
  if (!text) return;
  const size = o.size ?? 7.8;
  const f = o.w ? fit(font, text, size, o.w, o.min ?? size - 1.2) : { text, size };
  const width = font.widthOfTextAtSize(f.text, f.size);
  const at = o.align === 'center' ? x - width / 2 : o.align === 'right' ? x - width : x;
  page.drawText(f.text, { x: at, y, size: f.size, font, color: o.color ?? NAVY });
}

/** A table cell: one line when it fits (shrinking a little), otherwise two small lines inside the row. */
function tableCell(page: PDFPage, font: PDFFont, text: string, x: number, base: number, w: number, align: Align = 'left') {
  if (!text) return;
  const ax = align === 'center' ? x : align === 'right' ? x : x;
  const size = w < 50 ? 7.2 : 7.8; // narrow columns (dates in Reviews) use one size for every row
  if (font.widthOfTextAtSize(text, size) <= w || w < 40) { put(page, font, text, ax, base, { size, w, min: 6.4, align }); return; }
  const lines = wrap(font, text, 6.4, w, 2);
  if (lines.length < 2) { put(page, font, lines[0], ax, base, { size: 6.4, w, align }); return; }
  put(page, font, lines[0], ax, base + 3.4, { size: 6.4, w, align });
  put(page, font, lines[1], ax, base - 3.6, { size: 6.4, w, align });
}

interface ColLayout { x: number; w: number; align?: Align }
const PAGE1: Record<string, { header: number; cols: ColLayout[] }> = {
  stays: { header: 409.6, cols: [{ x: 47.2, w: 84 }, { x: 137.4, w: 64 }, { x: 206.6, w: 64 }, { x: 287.4, w: 20, align: 'center' }, { x: 324.7, w: 20, align: 'center' }, { x: 350.3, w: 218 }] },
  turnovers: { header: 292.3, cols: [{ x: 47.2, w: 74 }, { x: 126.7, w: 112 }, { x: 243.8, w: 91 }, { x: 339.6, w: 128 }, { x: 472.7, w: 95 }] },
  repairs: { header: 161.0, cols: [{ x: 47.2, w: 58 }, { x: 110.8, w: 112 }, { x: 227.8, w: 134 }, { x: 366.2, w: 92 }, { x: 490.6, w: 30, align: 'right' }, { x: 504.6, w: 64 }] },
};
const PAGE2: Record<string, { header: number; cols: ColLayout[] }> = {
  pricing: { header: 685.8, cols: [{ x: 47.2, w: 154 }, { x: 206.6, w: 112 }, { x: 323.6, w: 244 }] },
  issues: { header: 528.6, cols: [{ x: 47.2, w: 160 }, { x: 211.9, w: 198 }, { x: 414.1, w: 154 }] },
  reviews: { header: 296.7, cols: [{ x: 47.2, w: 44 }, { x: 100.7, w: 14, align: 'center' }, { x: 124.5, w: 107 }, { x: 235.8, w: 60 }] },
  requests: { header: 296.7, cols: [{ x: 320.6, w: 125 }, { x: 449.7, w: 54 }, { x: 506.6, w: 62 }] },
};

function cellText(key: FridayTableKey, col: number, v: string): string {
  const kind = TABLE[key].cols[col].kind;
  if (!v) return '';
  if (kind === 'date') return dayLabel(v);
  if (kind === 'money') return `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return v;
}

function table(page: PDFPage, font: PDFFont, key: FridayTableKey, layout: { header: number; cols: ColLayout[] }, rows: string[][]) {
  rows.slice(0, TABLE[key].rows).forEach((row, r) => {
    const base = layout.header - FIRST - r * ROW;
    layout.cols.forEach((c, i) => tableCell(page, font, cellText(key, i, row[i] ?? ''), c.x, base, c.w, c.align));
  });
}

/** Builds the PDF for one property and week. */
export async function buildFridayPdf(data: FridayData, head: FridayHeader): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(Buffer.from(TEMPLATE_PDF, 'base64'));
  pdf.registerFontkit(fontkit);
  const embed = (b64: string) => pdf.embedFont(Buffer.from(b64, 'base64'), { subset: true });
  const f: Fonts = { regular: await embed(DM_SANS_REGULAR), medium: await embed(DM_SANS_MEDIUM), semi: await embed(DM_SANS_SEMIBOLD) };
  const [p1, p2] = pdf.getPages();

  // ---- Page 1: header fields
  put(p1, f.medium, head.owner, 39.6, 625.4, { size: 8.4, w: 100, min: 6.4 });
  put(p1, f.medium, head.property, 147.1, 625.4, { size: 8.4, w: 156, min: 6.4 });
  put(p1, f.medium, head.week, 312.0, 625.4, { size: 8.4, w: 156, min: 6.4 });
  put(p1, f.medium, head.fileNo, 476.9, 625.4, { size: 8.4, w: 94 });

  // ---- This week in one line (two ruled lines)
  wrap(f.regular, data.summary, 8.2, 236, 2).forEach((line, i) => put(p1, f.regular, line, 51.2, 574.7 - i * 15, { size: 8.2 }));

  // ---- Needs your decision
  if (data.noDecision) {
    p1.drawLine({ start: { x: 326.6, y: 576.6 }, end: { x: 328.6, y: 574.3 }, thickness: 1, color: NAVY });
    p1.drawLine({ start: { x: 328.6, y: 574.3 }, end: { x: 331.4, y: 579.2 }, thickness: 1, color: NAVY });
  } else {
    wrap(f.regular, data.decisions, 7.2, 236, 2).forEach((line, i) => put(p1, f.regular, line, 324.5, 561.2 - i * 8.8, { size: 7.2 }));
  }
  put(p1, f.regular, dayLabel(data.replyBy), 368.6, 541.2, { size: 8.2, w: 190 });

  // ---- The navy band: six numbers, white on navy
  tiles(data).forEach((t, i) => put(p1, f.semi, t.value, 48.6 + i * 88.9, 485.5, { size: 15, color: WHITE, w: 70, min: 10 }));

  for (const key of ['stays', 'turnovers', 'repairs'] as const) table(p1, f.regular, key, PAGE1[key], data.tables[key]);
  put(p1, f.semi, head.approvalLimit !== undefined ? `$${head.approvalLimit.toLocaleString('en-US')}` : '', 128.5, 76.5, { size: 7.1, align: 'center' });

  // ---- Page 2: running header
  put(p2, f.medium, head.fileNo, 399.4, 740.0, { size: 7.2 });
  put(p2, f.medium, head.property, 464.2, 740.0, { size: 7.2, w: 106, min: 5.6 });

  for (const key of ['pricing', 'issues', 'reviews', 'requests'] as const) table(p2, f.regular, key, PAGE2[key], data.tables[key]);

  // booked / blocked nights
  const b = data.booked;
  const num = (v: string, cx: number) => put(p2, f.semi, v, cx, 582.5, { size: 10, align: 'center' });
  num(b.n30, 61.2); num(b.of30, 98.9); num(b.n60, 241.5); num(b.of60, 279.2); num(b.blocked, 421.7);

  // response times: this week and month to date, centered under their headings
  [[394.2, data.response.guestsDay], [377.5, data.response.guestsNight], [360.9, data.response.owner]].forEach(([y, row]) => {
    const [week, month] = row as [string, string];
    put(p2, f.regular, week, 449.6, y as number, { size: 7.8, align: 'center' });
    put(p2, f.regular, month, 529.2, y as number, { size: 7.8, align: 'center' });
  });

  // coming up
  data.weekAhead.slice(0, 3).forEach((l, i) => put(p2, f.regular, l, 39.6, 163.9 - i * 15, { size: 8.2, w: 262 }));
  data.datesToKnow.slice(0, 3).forEach((l, i) => put(p2, f.regular, l, 313.0, 163.9 - i * 15, { size: 8.2, w: 255 }));
  put(p2, f.medium, data.preparedBy, 374.6, 85.0, { size: 8.4, w: 190 });

  return pdf.save();
}
