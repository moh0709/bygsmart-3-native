// Page geometry, palette and drawing helpers for the quote PDF. Ported from 2.1
// (modules/reporting/services/quotationPdf/layout.ts and pdfReport/{theme,primitives}.ts)
// so a customer gets the same document from either app. A4 portrait, points.
import type { jsPDF } from 'jspdf';

export type Rgb = [number, number, number];

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const MARGIN = 48;
export const CONTENT_W = PAGE_W - MARGIN * 2;
/** Content stops here; the footer lives below it. */
export const BOTTOM_LIMIT = PAGE_H - MARGIN - 40;
/** The header of page 2 onwards sits entirely above MARGIN. */
export const HEADER_RULE_Y = 36;
export const FOOTER_RULE_Y = PAGE_H - 40;
export const FOOTER_TEXT_Y = PAGE_H - 28;

export const ACCENT: Rgb = [30, 95, 255]; // #1E5FFF, 2.1's default when an org has no colour
export const TEXT_DARK: Rgb = [17, 24, 39];
export const TEXT_MUTED: Rgb = [107, 114, 128];
export const ZEBRA: Rgb = [243, 244, 246];
export const LINE: Rgb = [229, 231, 235];
export const PANEL_BG: Rgb = [249, 250, 251];
export const WHITE: Rgb = [255, 255, 255];
/** The accent blended towards white: the wash behind a total. */
export const ACCENT_WASH: Rgb = [233, 239, 255];

/** Where the next block goes. */
export interface Cursor {
  y: number;
}

/**
 * Text the PDF's standard fonts can print. They cover WinAnsi only; anything else would
 * print as garbage, so common building signs are spelled out and the rest becomes "?".
 */
const SUBSTITUTES: Record<string, string> = {
  '✓': 'OK', '✔': 'OK', '✗': 'X', '≥': '>=', '≤': '<=', '≈': '~', '≠': '!=', '→': '->', '←': '<-',
  '−': '-', '⁻': '-', '⁰': '^0', '⁴': '^4', '⁵': '^5', '⁶': '^6', '⁷': '^7', '⁸': '^8', '⁹': '^9',
  'ρ': 'rho', 'φ': 'phi', 'λ': 'lambda', 'Δ': 'delta', 'σ': 'sigma', 'γ': 'gamma', 'ψ': 'psi', '∅': 'Ø',
  '\u202f': ' ', '\u2009': ' ',
};
const WIN_ANSI_EXTRA = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);

export const printable = (text: string): string =>
  [...text.normalize('NFC')]
    .map((ch) => (ch.codePointAt(0)! <= 0xff || WIN_ANSI_EXTRA.has(ch) ? ch : (SUBSTITUTES[ch] ?? '?')))
    .join('');

export interface TextStyle {
  size?: number;
  style?: 'normal' | 'bold' | 'italic';
  color?: Rgb;
}

const applyStyle = (doc: jsPDF, { size = 10, style = 'normal', color = TEXT_DARK }: TextStyle): void => {
  doc.setFont('helvetica', style);
  doc.setFontSize(size);
  doc.setTextColor(...color);
};

/** One line of text at an explicit position. */
export const drawText = (
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  style: TextStyle = {},
  align: 'left' | 'right' | 'center' = 'left',
): void => {
  applyStyle(doc, style);
  doc.text(printable(text), x, y, { align });
};

/** Text broken into the lines that fit `width` at this style. */
export const wrapText = (doc: jsPDF, text: string, width: number, style: TextStyle = {}): string[] => {
  applyStyle(doc, style);
  return doc.splitTextToSize(printable(text), width) as string[];
};

/** The small caption above a field. */
export const drawFieldLabel = (doc: jsPDF, text: string, x: number, y: number): void =>
  drawText(doc, text.toUpperCase(), x, y, { size: 7.5, style: 'bold', color: TEXT_MUTED });

export const hairline = (doc: jsPDF, y: number, x = MARGIN, width = CONTENT_W, color: Rgb = LINE): void => {
  doc.setDrawColor(...color);
  doc.setLineWidth(0.5);
  doc.line(x, y, x + width, y);
};

export const fillRect = (doc: jsPDF, x: number, y: number, w: number, h: number, color: Rgb): void => {
  doc.setFillColor(...color);
  doc.rect(x, y, w, h, 'F');
};

/** Start a new page when `needed` points do not fit on this one. */
export const ensureSpace = (doc: jsPDF, cursor: Cursor, needed: number): void => {
  if (cursor.y + needed > BOTTOM_LIMIT) {
    doc.addPage();
    cursor.y = MARGIN;
  }
};

/** Wrapped text that runs on to the next page when it has to. */
export const drawParagraph = (
  doc: jsPDF,
  cursor: Cursor,
  text: string,
  { x = MARGIN, width = CONTENT_W, lineHeight = 12, ...style }: TextStyle & { x?: number; width?: number; lineHeight?: number },
): void => {
  for (const line of wrapText(doc, text, width, style)) {
    ensureSpace(doc, cursor, lineHeight);
    drawText(doc, line, x, cursor.y, style);
    cursor.y += lineHeight;
  }
};
