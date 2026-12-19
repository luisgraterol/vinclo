// The template fonts are Latin only. Anything else (emoji, other alphabets) would print as empty boxes, so it is dropped.
import type { PDFFont } from 'pdf-lib';

const sets = new WeakMap<PDFFont, Set<number>>();

/** The text with line breaks turned into spaces and every character the font cannot draw removed. */
export function printable(font: PDFFont, text: string): string {
  let set = sets.get(font);
  if (!set) { set = new Set(font.getCharacterSet()); sets.set(font, set); }
  const have = set;
  return [...text.replace(/[\r\n\t]+/g, ' ')].filter((ch) => have.has(ch.codePointAt(0) as number)).join('').replace(/\s+/g, ' ').trim();
}
