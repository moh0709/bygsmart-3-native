// The customer's quote as a vector PDF, in the look of 2.1's Statusrapport. It follows the
// order in which a customer decides: is this my job, what does it cost, until when, what do
// I get for it, and how do I say yes. The price is stated before it is explained, and the
// document ends on the signature. No countdowns or other pressure: a quote has to be true.
//
// 3.0 quotes have no sections, discounts, appendices or stored signatures yet, so those
// parts of 2.1's document are not here. Pure: the caller hands in jsPDF, because each
// platform loads it differently (see deliver.ts / deliver.web.ts).
import type { jsPDF } from 'jspdf';
import type { Row } from '../../db';
import { formatKr, formatQuantity, quoteStatus, quoteTotals, roundOere, vatRateOf, type QuoteStatus, type QuoteTotals } from '../quotes';
import {
  ACCENT,
  ATTENTION,
  BOTTOM_LIMIT,
  CONTENT_W,
  FOOTER_RULE_Y,
  FOOTER_TEXT_Y,
  HEADER_RULE_Y,
  MARGIN,
  NEXT_PAGE_Y,
  PAGE_W,
  TEXT_DARK,
  TEXT_MUTED,
  drawParagraph,
  drawText,
  ensureSpace,
  hairline,
  wrapText,
  type Cursor,
  type TextStyle,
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
  sender: {
    name: string;
    cvr: string | null;
    address: string | null;
    contactName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
  };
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
    sender: {
      name: String(org.name),
      cvr: text(org.cvr),
      address: text(org.address),
      contactName: text(org.contact_name),
      contactPhone: text(org.contact_phone),
      contactEmail: text(org.contact_email),
    },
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

const RIGHT = PAGE_W - MARGIN;
const SMALL = { size: 8.5, color: TEXT_MUTED };
const LABEL = { size: 7.5, style: 'bold' as const, color: TEXT_MUTED };
const VALUE = { size: 9.5 };

/** Still waiting for the customer's answer, so the document asks for it. */
const isOpen = (q: QuotePdfInput): boolean => q.status === 'DRAFT' || q.status === 'SENT';

function sectionHeading(doc: jsPDF, cursor: Cursor, title: string, note?: string): void {
  drawText(doc, title, MARGIN, cursor.y + 10, { size: 12.5, style: 'bold' });
  if (note) drawText(doc, note, RIGHT, cursor.y + 10, SMALL, 'right');
  cursor.y += 17;
  hairline(doc, cursor.y);
  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(1);
  doc.line(MARGIN, cursor.y, MARGIN + 28, cursor.y);
}

// ─── Page 1: who, what, how much, until when, and how to say yes ────────────────
function drawLetterhead(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  const half = CONTENT_W / 2 - 10;
  let left = MARGIN + 10;
  for (const line of wrapText(doc, q.sender.name, half, { size: 13, style: 'bold' }).slice(0, 2)) {
    drawText(doc, line, MARGIN, left, { size: 13, style: 'bold' });
    left += 15;
  }
  const contact = [
    ...(q.sender.address ? wrapText(doc, q.sender.address, half, SMALL).slice(0, 4) : []),
    ...(q.sender.cvr ? [`CVR ${q.sender.cvr}`] : []),
    ...[q.sender.contactName, q.sender.contactPhone, q.sender.contactEmail].flatMap((v) => (v ? wrapText(doc, v, half, SMALL).slice(0, 2) : [])),
  ];
  for (const line of contact) {
    drawText(doc, line, MARGIN, left, SMALL);
    left += 11;
  }

  let right = MARGIN + 10;
  drawText(doc, isOrder(q) ? 'Ordrebekræftelse' : 'Tilbud', RIGHT, right, { size: 13, style: 'bold' }, 'right');
  right += 15;
  const facts = [
    documentNumber(q),
    ...(isOrder(q) ? [`Tilbud: ${q.number}`] : []),
    ...(q.createdAt ? [isOrder(q) ? `Tilbudsdato: ${daDate(q.createdAt)}` : `Dato: ${daDate(q.createdAt)}`] : []),
  ];
  for (const line of facts) {
    drawText(doc, line, RIGHT, right, SMALL, 'right');
    right += 11;
  }
  // "Sendt" is the sender's bookkeeping and says nothing to the customer; these two do.
  const mark = q.status === 'DRAFT' ? 'Kladde' : q.status === 'REJECTED' ? 'Afvist' : null;
  if (mark) {
    drawText(doc, mark, RIGHT, right + 2, { size: 9.5, style: 'bold', color: ATTENTION }, 'right');
    right += 13;
  }

  cursor.y = Math.max(left, right) + 2;
  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(1.5);
  doc.line(MARGIN, cursor.y, RIGHT, cursor.y);
}

/** The customer's own project is the headline, not the word "tilbud". */
function drawTitle(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  const title = { size: 22, style: 'bold' as const };
  cursor.y += 32;
  for (const line of wrapText(doc, q.title, CONTENT_W, title).slice(0, 4)) {
    drawText(doc, line, MARGIN, cursor.y, title);
    cursor.y += 26;
  }
  cursor.y -= 8;
  if (q.client) {
    drawText(doc, `Til ${q.client}`, MARGIN, cursor.y, { size: 11, color: TEXT_MUTED });
    cursor.y += 18;
  }
}

/** The largest size, from `size` down, at which `value` fits on one line. */
function fitSize(doc: jsPDF, value: string, width: number, size: number): number {
  let s = size;
  while (s > 10 && wrapText(doc, value, width, { size: s, style: 'bold' }).length > 1) s -= 1;
  return s;
}

const STRIP = [MARGIN, MARGIN + CONTENT_W * 0.5, MARGIN + CONTENT_W * 0.74];

/** What it costs, how long that holds, and what to do. Returns where the last answer goes. */
function drawDecision(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): number {
  const top = cursor.y;
  const vat = q.vatRate > 0;
  const height = vat ? 64 : 50;
  hairline(doc, top, MARGIN, CONTENT_W, TEXT_DARK);
  hairline(doc, top + height, MARGIN, CONTENT_W, TEXT_DARK);

  const total = formatKr(q.totals.total);
  drawText(doc, vat ? 'Samlet pris inkl. moms' : 'Samlet pris', STRIP[0]!, top + 16, LABEL);
  const size = fitSize(doc, total, STRIP[1]! - STRIP[0]! - 12, 23);
  drawText(doc, total, STRIP[0]!, top + 39, { size, style: 'bold' });
  if (vat) drawText(doc, `${formatKr(q.totals.subtotal)} ekskl. moms`, STRIP[0]!, top + 54, SMALL);

  if (isOpen(q)) {
    drawText(doc, q.validUntil ? 'Gælder til og med' : 'Gyldighed', STRIP[1]!, top + 16, LABEL);
    drawText(doc, q.validUntil ? daDate(q.validUntil) : 'Efter aftale', STRIP[1]!, top + 32, { ...VALUE, style: 'bold' });
    drawText(doc, 'Sådan godkender du', STRIP[2]!, top + 16, LABEL);
  }
  cursor.y = top + height;
  return top + 32;
}

/** Where and which job. Only what is known; an empty field would only raise a question. */
function drawFacts(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  const facts = (
    [
      ['Udføres på', q.project.address],
      ['Projekt', q.project.name],
      ['Projektnr.', q.project.number],
    ] as const
  ).filter((f): f is readonly [(typeof f)[0], string] => f[1] !== null);
  if (facts.length === 0) return;
  let deepest = 0;
  facts.forEach(([label, value], i) => {
    // Lined up with the columns above, so the eye runs straight down.
    const x = STRIP[i]!;
    const width = (STRIP[i + 1] ?? RIGHT + 12) - x - 12;
    drawText(doc, label, x, cursor.y + 16, LABEL);
    const lines = wrapText(doc, value, width, VALUE).slice(0, 3);
    lines.forEach((line, n) => drawText(doc, line, x, cursor.y + 29 + n * 12, VALUE));
    deepest = Math.max(deepest, lines.length);
  });
  cursor.y += 29 + deepest * 12;
}

// ─── What the price covers ──────────────────────────────────────────────────────
const FONT = 9;
const LINE_H = FONT * 1.3;
const PAD_Y = 5;
const GAP = 10;
const HEADER_H = 16;
const TOTALS_W = CONTENT_W * 0.5;
const TOTALS_LINE = 15;
const SPLIT_W = CONTENT_W * 0.4;

const COLUMNS = (
  [
    ['Beskrivelse', 50, 'left'],
    ['Antal', 15, 'right'],
    ['Pris pr. enhed', 17, 'right'],
    ['Pris', 18, 'right'],
  ] as const
).map(([header, share, align]) => ({ header, align, width: (share / 100) * CONTENT_W }));

/** Draws one row's cells, each a list of wrapped lines. The outer edges align with the page. */
function drawCells(doc: jsPDF, baseline: number, cells: string[][], style: (col: number) => TextStyle): void {
  let x = MARGIN;
  COLUMNS.forEach((col, i) => {
    cells[i]!.forEach((line, n) => drawText(doc, line, col.align === 'right' ? x + col.width : x, baseline + n * LINE_H, style(i), col.align));
    x += col.width;
  });
}

/** How the price splits between labour and materials. Never what the company itself pays. */
function priceSplit(q: QuotePdfInput): [string, number][] {
  const sum = (match: (kind: string) => boolean): number => roundOere(q.lines.filter((l) => match(l.kind)).reduce((n, l) => n + l.total, 0));
  const split: [string, number][] = [
    ['Heraf arbejde', sum((k) => k === 'LABOR')],
    ['Heraf materialer', sum((k) => k === 'MATERIAL')],
    ['Heraf andet', sum((k) => k !== 'LABOR' && k !== 'MATERIAL')],
  ];
  const used = split.filter(([, amount]) => amount !== 0);
  return used.length > 1 ? used : []; // one kind only: it would repeat the total
}

const TOTALS_H = 10 + TOTALS_LINE * 3 + 19;

function drawLines(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  // The headline price includes moms and these do not, so say so.
  sectionHeading(doc, cursor, 'Det dækker prisen', q.vatRate > 0 ? 'Priser i tabellen er ekskl. moms' : undefined);
  cursor.y += 6;
  if (q.lines.length === 0) {
    cursor.y += 12;
    drawParagraph(doc, cursor, 'Ingen linjer tilføjet.', { size: 9, style: 'italic', color: TEXT_MUTED });
    return;
  }

  const header = (): void => {
    drawCells(doc, cursor.y + 10, COLUMNS.map((c) => [c.header]), () => LABEL);
    cursor.y += HEADER_H;
    hairline(doc, cursor.y, MARGIN, CONTENT_W, TEXT_DARK);
  };
  header();
  q.lines.forEach((line, index) => {
    const style = (i: number): TextStyle => ({ size: FONT, color: i === 1 || i === 2 ? TEXT_MUTED : TEXT_DARK });
    const cells = [
      line.description,
      [formatQuantity(line.quantity), line.unit].filter(Boolean).join(' '),
      formatKr(line.unitPrice),
      formatKr(line.total),
    ].map((cell, i) => wrapText(doc, cell, COLUMNS[i]!.width - (i === 0 ? GAP * 2 : GAP), style(i)));
    const height = Math.max(...cells.map((c) => c.length)) * LINE_H + PAD_Y * 2;
    // A row moves whole to the next page, where the header is repeated. The last one
    // stays with the totals, so no page ends up with sums and nothing to add up.
    const needed = index === q.lines.length - 1 ? height + TOTALS_H : height;
    if (cursor.y + needed > BOTTOM_LIMIT && cursor.y > NEXT_PAGE_Y + HEADER_H) {
      doc.addPage();
      cursor.y = NEXT_PAGE_Y;
      header();
    }
    drawCells(doc, cursor.y + PAD_Y + FONT - 1, cells, style);
    cursor.y += height;
    hairline(doc, cursor.y);
  });
}

function drawTotals(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): void {
  ensureSpace(doc, cursor, TOTALS_H);
  const x = RIGHT - TOTALS_W;
  const row = (label: string, amount: number, style: TextStyle): void => {
    drawText(doc, label, x, cursor.y + 10, style);
    drawText(doc, formatKr(amount), RIGHT, cursor.y + 10, style, 'right');
    cursor.y += TOTALS_LINE;
  };
  cursor.y += 10;
  // Beside the totals rather than above them: it explains the price, it is not another sum.
  priceSplit(q).forEach(([label, amount], i) => {
    const y = cursor.y + 10 + i * TOTALS_LINE;
    drawText(doc, label, MARGIN, y, { size: 9, color: TEXT_MUTED });
    drawText(doc, formatKr(amount), MARGIN + SPLIT_W, y, { size: 9, color: TEXT_MUTED }, 'right');
  });
  row('I alt ekskl. moms', q.totals.subtotal, { size: 9 });
  row(`Moms (${formatQuantity(q.vatRate)} %)`, q.totals.vat_total, { size: 9 });
  cursor.y += 4;
  hairline(doc, cursor.y, x, TOTALS_W, TEXT_DARK);
  cursor.y += 6;
  row(q.vatRate > 0 ? 'I alt inkl. moms' : 'I alt', q.totals.total, { size: 11.5, style: 'bold' });
  cursor.y += 9;
}

function drawNotes(doc: jsPDF, cursor: Cursor, notes: string): void {
  cursor.y += 12;
  ensureSpace(doc, cursor, 56);
  sectionHeading(doc, cursor, 'Bemærkninger');
  cursor.y += 17;
  drawParagraph(doc, cursor, notes, { size: 9.5, lineHeight: 13.5 });
}

/** "Jens Murer på 12 34 56 78 eller jens@…", or as much of that as is known. */
function contactText({ contactName, contactPhone, contactEmail }: QuotePdfInput['sender']): string {
  const ways = [contactPhone, contactEmail].filter(Boolean).join(' eller ');
  return `${contactName ?? 'os'}${ways ? ` på ${ways}` : ''}`;
}

/** The document ends on the answer it asks for. Returns the page it landed on. */
function drawApproval(doc: jsPDF, cursor: Cursor, q: QuotePdfInput): number {
  // Says what is being agreed to, because the signature can land on a page of its own.
  const lines = [
    `Med din underskrift siger du ja til tilbud ${q.number} på ${formatKr(q.totals.total)}${q.vatRate > 0 ? ' inkl. moms.' : ''}`,
    `Send det underskrevne tilbud til ${q.sender.name}${q.validUntil ? ` senest ${daDate(q.validUntil)}` : ''}.`,
    `Skal noget ændres, så kontakt ${contactText(q.sender)}, før du skriver under.`,
  ].flatMap((line) => wrapText(doc, line, CONTENT_W, { size: 9.5 }));
  const height = 34 + lines.length * 13.5 + 54;
  cursor.y += 12;
  ensureSpace(doc, cursor, height); // the text and the line to sign on stay together
  sectionHeading(doc, cursor, 'Godkend tilbuddet');
  cursor.y += 17;
  for (const line of lines) {
    drawText(doc, line, MARGIN, cursor.y, { size: 9.5 });
    cursor.y += 13.5;
  }
  const width = (CONTENT_W - 32) / 2;
  [q.client ?? 'Kunden', q.sender.name].forEach((party, i) => {
    const x = MARGIN + i * (width + 32);
    hairline(doc, cursor.y + 30, x, width, TEXT_DARK);
    drawText(doc, wrapText(doc, party, width, { size: 9, style: 'bold' })[0]!, x, cursor.y + 42, { size: 9, style: 'bold' });
    drawText(doc, 'Dato og underskrift', x, cursor.y + 53, SMALL);
  });
  cursor.y += 54;
  return doc.getCurrentPageInfo().pageNumber;
}

/** Header and footer. Runs last, because "Side 1 af 3" needs the finished page count. */
function drawChrome(doc: jsPDF, q: QuotePdfInput): void {
  const company = q.sender.cvr ? `${q.sender.name}, CVR ${q.sender.cvr}` : q.sender.name;
  const label = `${isOrder(q) ? 'Ordre' : 'Tilbud'} ${documentNumber(q)}`;
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    // Page 1 already carries the full letterhead.
    if (page > 1) {
      drawText(doc, company, MARGIN, HEADER_RULE_Y - 6, { size: 8, style: 'bold', color: TEXT_MUTED });
      drawText(doc, `${label}, ${wrapText(doc, q.title, 200, { size: 8 })[0]}`, RIGHT, HEADER_RULE_Y - 6, { size: 8, color: TEXT_MUTED }, 'right');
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
  drawLetterhead(doc, cursor, q);
  drawTitle(doc, cursor, q);
  const answerY = drawDecision(doc, cursor, q);
  drawFacts(doc, cursor, q);
  cursor.y += 18;
  drawLines(doc, cursor, q);
  drawTotals(doc, cursor, q);
  if (q.notes) drawNotes(doc, cursor, q.notes);
  if (isOpen(q)) {
    const page = drawApproval(doc, cursor, q);
    doc.setPage(1);
    drawText(doc, page === 1 ? 'Underskriv nederst' : `Underskriv på side ${page}`, STRIP[2]!, answerY, { ...VALUE, style: 'bold' });
  }
  drawChrome(doc, q);
  return doc;
}
