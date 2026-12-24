// The customer's quote as a vector PDF. Ported from 2.1's generator
// (modules/reporting/services/quotationPdf): a cover with the sender, the customer and the
// price, then the lines, the totals, the notes, the validity and where to sign.
//
// 3.0 quotes have no sections, discounts, appendices or stored signatures yet, so those
// parts of 2.1's document are not here. Pure: the caller hands in jsPDF, because each
// platform loads it differently (see deliver.ts / deliver.web.ts).
import type { jsPDF } from 'jspdf';
import type { Row } from '../../db';
import { formatKr, formatQuantity, quoteStatus, quoteTotals, vatRateOf, type QuoteStatus, type QuoteTotals } from '../quotes';
import {
  ACCENT,
  ACCENT_WASH,
  BOTTOM_LIMIT,
  CONTENT_W,
  FOOTER_RULE_Y,
  FOOTER_TEXT_Y,
  HEADER_RULE_Y,
  LINE,
  MARGIN,
  PAGE_W,
  PANEL_BG,
  TEXT_DARK,
  TEXT_MUTED,
  WHITE,
  ZEBRA,
  drawFieldLabel,
  drawParagraph,
  drawText,
  ensureSpace,
  fillRect,
  hairline,
  wrapText,
  type Cursor,
} from './layout';

export type JsPdfConstructor = new (options: { orientation: 'portrait'; unit: 'pt'; format: 'a4' }) => jsPDF;

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Everything the document prints, and nothing else about the quote. */
export interface QuotePdfInput {
  number: string;
  title: string;
  status: QuoteStatus;
  createdAt: string | null;
  validUntil: string | null;
  notes: string | null;
  vatRate: number;
  totals: QuoteTotals;
  client: string | null;
  project: { name: string | null; number: string | null; address: string | null };
  sender: { name: string; cvr: string | null; address: string | null };
  lines: { kind: string; description: string; quantity: number; unit: string | null; unitPrice: number; total: number }[];
}

/**
 * Picks the printed fields off the stored rows. The sender is the company that OWNS THE
 * PROJECT (2.1's rule), so a user in two companies never sends the other one's letterhead.
 */
export function quotePdfInput(quote: Row, lines: Row[], project: Row, org: Row): QuotePdfInput {
  const vatRate = vatRateOf(quote);
  return {
    number: String(quote.number),
    title: String(quote.title),
    status: quoteStatus(quote),
    createdAt: text(quote.created_at),
    validUntil: text(quote.valid_until),
    notes: text(quote.notes),
    vatRate,
    totals: quoteTotals(lines, vatRate),
    client: text(quote.client_name) ?? text(project.client_name),
    project: { name: text(project.name), number: text(project.project_number), address: text(project.address) },
    sender: { name: String(org.name), cvr: text(org.cvr), address: text(org.address) },
    lines: lines.map((l) => ({
      kind: String(l.kind),
      description: String(l.description),
      quantity: Number(l.quantity),
      unit: text(l.unit),
      unitPrice: Number(l.unit_price),
      total: Number(l.line_total),
    })),
  };
}

const isOrder = (q: QuotePdfInput): boolean => q.status === 'ACCEPTED';

/** An accepted quote is an order on the same running number: TIL-2026-042 → ORDRE-2026-042. */
export const orderNumberFor = (quoteNumber: string): string =>
  `ORDRE-${/(\d{4}-\d+)$/.exec(quoteNumber.trim())?.[1] ?? quoteNumber.trim()}`;

const documentNumber = (q: QuotePdfInput): string => (isOrder(q) ? orderNumberFor(q.number) : q.number);

export const quotePdfFilename = (q: QuotePdfInput): string =>
  `${isOrder(q) ? 'Ordre' : 'Tilbud'}_${documentNumber(q)}`.replace(/[^\wæøåÆØÅ.-]+/g, '-') + '.pdf';

// Danish time whatever clock the phone is on, as in 2.1.
const dateFormat = new Intl.DateTimeFormat('da-DK', { timeZone: 'Europe/Copenhagen', day: 'numeric', month: 'long', year: 'numeric' });
const daDate = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : dateFormat.format(d);
};

const STATUS_LABEL: Record<QuoteStatus, string> = { DRAFT: 'Kladde', SENT: 'Sendt', ACCEPTED: 'Accepteret', REJECTED: 'Afvist' };
const KIND_LABEL: Record<string, string> = { MATERIAL: 'Materiale', LABOR: 'Arbejde' };

const COL_GAP = 20;
const COL_W = (CONTENT_W - COL_GAP) / 2;
const RIGHT = PAGE_W - MARGIN;

/** Two soft panels side by side, equally tall. The first row of each is its headline. */
function drawPanels(doc: jsPDF, cursor: Cursor, panels: { heading: string; rows: string[] }[]): void {
  const PAD = 10;
  const ROW_H = 13;
  const styles = [{ size: 10.5, style: 'bold' as const, color: TEXT_DARK }, { size: 9, color: TEXT_MUTED }];
  const measured = panels.map(({ heading, rows }) => ({
    heading,
    lines: rows.flatMap((row, i) => {
      const style = styles[Math.min(i, 1)]!;
      // Capped, so a pasted essay cannot push the cover apart.
      return wrapText(doc, row, COL_W - PAD * 2, style).slice(0, 4).map((line) => ({ line, style }));
    }),
  }));
  const height = PAD * 2 + 12 + ROW_H * Math.max(...measured.map((p) => p.lines.length));
  measured.forEach(({ heading, lines }, i) => {
    const x = MARGIN + i * (COL_W + COL_GAP);
    doc.setFillColor(...PANEL_BG);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.5);
    doc.rect(x, cursor.y, COL_W, height, 'FD');
    drawFieldLabel(doc, heading, x + PAD, cursor.y + PAD + 6);
    lines.forEach(({ line, style }, n) => drawText(doc, line, x + PAD, cursor.y + PAD + 20 + n * ROW_H, style));
  });
  cursor.y += height + 16;
}

const validitySentence = (q: QuotePdfInput): string | null =>
  q.validUntil && !isOrder(q) ? `Tilbuddet er gældende til og med ${daDate(q.validUntil)}, med mindre andet er aftalt.` : null;

function drawCover(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  const order = isOrder(q);

  // Letterhead: the company on the left, how to reach it on the right.
  const top = 56;
  const name = { size: 18, style: 'bold' as const };
  const nameLines = wrapText(doc, q.sender.name, COL_W + 20, name).slice(0, 2);
  fillRect(doc, MARGIN, top, 4, 14 + nameLines.length * 20, ACCENT);
  nameLines.forEach((line, i) => drawText(doc, line, MARGIN + 14, top + 24 + i * 20, name));
  const contact = [
    ...(q.sender.address ? wrapText(doc, q.sender.address, COL_W - 40, { size: 8.5 }).slice(0, 4) : []),
    ...(q.sender.cvr ? [`CVR ${q.sender.cvr}`] : []),
  ];
  contact.forEach((line, i) => drawText(doc, line, RIGHT, top + 8 + i * 11, { size: 8.5, color: TEXT_MUTED }, 'right'));

  cursor.y = top + 62;
  fillRect(doc, MARGIN, cursor.y, CONTENT_W, 3, ACCENT);
  cursor.y += 52;
  drawText(doc, order ? 'ORDREBEKRÆFTELSE' : 'TILBUD', MARGIN, cursor.y, { size: order ? 26 : 30, style: 'bold', color: ACCENT });
  drawText(doc, documentNumber(q), RIGHT, cursor.y, { size: 13, style: 'bold' }, 'right');
  cursor.y += 22;

  const created = q.createdAt ? daDate(q.createdAt) : null;
  const facts = order
    ? [`Tilbud: ${q.number}${created ? ` af ${created}` : ''}`]
    : [...(created ? [`Dato: ${created}`] : []), q.validUntil ? `Gyldig til: ${daDate(q.validUntil)}` : 'Gyldighed: efter aftale'];
  drawPanels(doc, cursor, [
    { heading: 'Køber / Bygherre', rows: [q.client ?? '—'] },
    { heading: order ? 'Ordreoplysninger' : 'Tilbudsoplysninger', rows: [q.title, ...facts, `Status: ${STATUS_LABEL[q.status]}`] },
  ]);
  drawPanels(doc, cursor, [
    { heading: 'Projekt', rows: [q.project.name ?? '—', ...(q.project.number ? [`Projektnr.: ${q.project.number}`] : [])] },
    { heading: 'Adresse', rows: [q.project.address ?? '—'] },
  ]);

  // The number they are being asked to say yes to.
  cursor.y += 4;
  fillRect(doc, MARGIN, cursor.y, CONTENT_W, 46, ACCENT_WASH);
  fillRect(doc, MARGIN, cursor.y, 4, 46, ACCENT);
  drawFieldLabel(doc, order ? 'Ordresum inkl. moms' : 'Tilbudssum inkl. moms', MARGIN + 16, cursor.y + 26);
  drawText(doc, formatKr(q.totals.total), RIGHT - 16, cursor.y + 30, { size: 20, style: 'bold', color: ACCENT }, 'right');
  cursor.y += 64;

  const validity = validitySentence(q);
  if (validity) drawText(doc, validity, MARGIN, cursor.y, { size: 8.5, color: TEXT_MUTED });
}

// ─── The lines ──────────────────────────────────────────────────────────────────
const FONT = 9;
const LINE_H = FONT * 1.25;
const PAD_X = 6;
const PAD_Y = 5;
const HEADER_H = LINE_H + PAD_Y * 2;

const COLUMNS = (
  [
    ['Type', 11, 'left'],
    ['Beskrivelse', 38, 'left'],
    ['Antal', 9, 'right'],
    ['Enhed', 9, 'left'],
    ['Enhedspris', 16, 'right'],
    ['Linjetotal', 17, 'right'],
  ] as const
).map(([header, share, align]) => ({ header, align, width: (share / 100) * CONTENT_W }));

/** Draws one row's cells, each a list of wrapped lines, across the columns. */
function drawCells(doc: jsPDF, y: number, cells: string[][], style: (col: number) => Parameters<typeof drawText>[4]): void {
  let x = MARGIN;
  COLUMNS.forEach((col, i) => {
    const tx = col.align === 'right' ? x + col.width - PAD_X : x + PAD_X;
    cells[i]!.forEach((line, n) => drawText(doc, line, tx, y + PAD_Y + FONT + n * LINE_H, style(i), col.align));
    x += col.width;
  });
}

function drawLines(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  drawText(doc, isOrder(q) ? 'ORDRELINJER' : 'TILBUDSLINJER', MARGIN, cursor.y + 12, { size: 12, style: 'bold', color: ACCENT });
  cursor.y += 18;
  hairline(doc, cursor.y);
  cursor.y += 12;
  if (q.lines.length === 0) {
    drawParagraph(doc, cursor, 'Ingen linjer tilføjet.', { size: 9, style: 'italic', color: TEXT_MUTED });
    return;
  }

  const header = (): void => {
    fillRect(doc, MARGIN, cursor.y, CONTENT_W, HEADER_H, ACCENT);
    drawCells(doc, cursor.y, COLUMNS.map((c) => [c.header]), () => ({ size: FONT, style: 'bold', color: WHITE }));
    cursor.y += HEADER_H;
  };
  header();
  q.lines.forEach((line, index) => {
    const cells = [
      KIND_LABEL[line.kind] ?? 'Andet',
      line.description,
      formatQuantity(line.quantity),
      line.unit ?? '—',
      formatKr(line.unitPrice),
      formatKr(line.total),
    ].map((cell, i) => wrapText(doc, cell, COLUMNS[i]!.width - PAD_X * 2, { size: FONT, style: i === 1 ? 'bold' : 'normal' }));
    const height = Math.max(...cells.map((c) => c.length)) * LINE_H + PAD_Y * 2;
    // A row moves whole to the next page, and the header is repeated there.
    if (cursor.y + height > BOTTOM_LIMIT) {
      doc.addPage();
      cursor.y = MARGIN;
      header();
    }
    if (index % 2 === 1) fillRect(doc, MARGIN, cursor.y, CONTENT_W, height, ZEBRA);
    drawCells(doc, cursor.y, cells, (i) => ({ size: FONT, style: i === 1 ? 'bold' : 'normal' }));
    cursor.y += height;
    hairline(doc, cursor.y);
  });
}

function drawSummary(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  const width = 250;
  const x = RIGHT - width;
  // The block travels together: a total is never split from its subtotal.
  ensureSpace(doc, cursor, 90);
  cursor.y += 12;
  const rows: [string, number][] = [
    ['Subtotal', q.totals.subtotal],
    [`Moms (${formatQuantity(q.vatRate)} %)`, q.totals.vat_total],
  ];
  for (const [label, amount] of rows) {
    drawText(doc, label, x, cursor.y + 10, { size: 9, color: TEXT_MUTED });
    drawText(doc, formatKr(amount), RIGHT, cursor.y + 10, { size: 9, style: 'bold' }, 'right');
    cursor.y += 18;
    hairline(doc, cursor.y - 2, x, width);
  }
  fillRect(doc, x, cursor.y, width, 26, ACCENT_WASH);
  drawText(doc, 'Total inkl. moms', x + 10, cursor.y + 17, { size: 10, style: 'bold', color: ACCENT });
  drawText(doc, formatKr(q.totals.total), RIGHT - 10, cursor.y + 17, { size: 11, style: 'bold', color: ACCENT }, 'right');
  cursor.y += 46;
}

function drawBlock(doc: jsPDF, cursor: Cursor, heading: string, body: string): void {
  ensureSpace(doc, cursor, 44);
  drawFieldLabel(doc, heading, MARGIN, cursor.y + 8);
  cursor.y += 22;
  drawParagraph(doc, cursor, body, { size: 9 });
  cursor.y += 12;
}

/** Where the two parties sign. An accepted quote already has its answer. */
function drawSignatures(doc: jsPDF, cursor: Cursor): void {
  ensureSpace(doc, cursor, 74);
  const width = (CONTENT_W - 40) / 2;
  ['Dato og underskrift, entreprenør', 'Dato og underskrift, bygherre'].forEach((label, i) => {
    const x = MARGIN + i * (width + 40);
    hairline(doc, cursor.y + 44, x, width, [156, 163, 175]);
    drawText(doc, label, x, cursor.y + 58, { size: 8, style: 'bold', color: TEXT_MUTED });
  });
  cursor.y += 74;
}

/** Header and footer. Runs last, because "Side 1 af 3" needs the finished page count. */
function drawChrome(doc: jsPDF, q: QuotePdfInput): void {
  const company = q.sender.cvr ? `${q.sender.name} · CVR ${q.sender.cvr}` : q.sender.name;
  const label = `${isOrder(q) ? 'Ordre' : 'Tilbud'} ${documentNumber(q)}`;
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    // The cover already carries the full letterhead.
    if (page > 1) {
      drawText(doc, company, MARGIN, HEADER_RULE_Y - 6, { size: 8, style: 'bold', color: TEXT_MUTED });
      drawText(doc, label, RIGHT, HEADER_RULE_Y - 6, { size: 8, color: TEXT_MUTED }, 'right');
      hairline(doc, HEADER_RULE_Y, MARGIN, CONTENT_W, ACCENT);
    }
    const small = { size: 7.5, color: TEXT_MUTED };
    hairline(doc, FOOTER_RULE_Y);
    drawText(doc, company, MARGIN, FOOTER_TEXT_Y, small);
    drawText(doc, `Side ${page} af ${pages}`, PAGE_W / 2, FOOTER_TEXT_Y, small, 'center');
    drawText(doc, label, RIGHT, FOOTER_TEXT_Y, small, 'right');
  }
}

export function buildQuotePdf(JsPdf: JsPdfConstructor, q: QuotePdfInput): jsPDF {
  const doc = new JsPdf({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const cursor: Cursor = { y: MARGIN };
  drawCover(doc, cursor, q);
  doc.addPage();
  cursor.y = MARGIN;
  drawLines(doc, cursor, q);
  drawSummary(doc, cursor, q);
  if (q.notes) drawBlock(doc, cursor, 'Bemærkninger', q.notes);
  const validity = validitySentence(q);
  if (validity) drawBlock(doc, cursor, 'Gyldighed', validity);
  if (!isOrder(q)) drawSignatures(doc, cursor);
  drawChrome(doc, q);
  return doc;
}
