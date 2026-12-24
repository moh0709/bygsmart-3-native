// Tilbud (quotations) — the rules the quote screens share, kept out of JSX so they are
// unit-tested. Ported from 2.1 modules/quotations (quoteFormat, quotationTotals,
// QuotationList). The 3.0 schema has no totals trigger, so the client computes them.
import type { Row } from '../db';
import { DA_MONTHS } from './selectors';

export type QuoteStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED';
export type LineKind = 'MATERIAL' | 'LABOR' | 'OTHER';

export const LINE_KINDS: readonly LineKind[] = ['MATERIAL', 'LABOR', 'OTHER'];

export function quoteStatus(quote: Row): QuoteStatus {
  const s = quote.status;
  return s === 'SENT' || s === 'ACCEPTED' || s === 'REJECTED' ? s : 'DRAFT';
}

/** Only a draft may change: a sent quote is a document the customer is already holding. */
export const isQuoteEditable = (quote: Row): boolean => quoteStatus(quote) === 'DRAFT';

/**
 * Whether this user may write quotes on the project — the same rule the database
 * enforces (owner, or staff with full visibility), so the UI never offers a write the
 * server will refuse. Without a signed-in user the app is on the offline demo data.
 */
export function canEditQuotes(project: Row | undefined, resources: Row[], userId: string | null): boolean {
  if (!project) return false;
  if (!userId || project.owner_id === userId) return true;
  return resources.some(
    (r) =>
      r.project_id === project.id &&
      r.user_id === userId &&
      r.kind === 'staff' &&
      r.visibility === 'all' &&
      (r.status === 'active' || r.status === 'pending'),
  );
}

// ─── Money ──────────────────────────────────────────────────────────────────────
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Round to øre, half up, without binary drift (1.005 → 1.01, as Postgres numeric does). */
export const roundOere = (n: number): number => Math.round(Number((n * 100).toPrecision(14))) / 100;

export const lineTotal = (quantity: number, unitPrice: number): number => roundOere(quantity * unitPrice);

export interface QuoteTotals {
  subtotal: number;
  vat_total: number;
  total: number;
}

/** Totals from the lines. Moms is rounded per line and then summed, as in 2.1. */
export function quoteTotals(lines: Row[], vatRate: number): QuoteTotals {
  const subtotal = roundOere(lines.reduce((sum, l) => sum + num(l.line_total), 0));
  const vat = roundOere(lines.reduce((sum, l) => sum + roundOere((num(l.line_total) * vatRate) / 100), 0));
  return { subtotal, vat_total: vat, total: roundOere(subtotal + vat) };
}

/** The quote's moms rate. 0 is a real rate (momsfri); only a missing value means 25. */
export const vatRateOf = (quote: Row): number => (quote.vat_rate == null ? 25 : num(quote.vat_rate));

const money = new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat('da-DK', { maximumFractionDigits: 4 });

export const formatKr = (n: unknown): string => `${money.format(num(n))} kr.`;
export const formatQuantity = (n: unknown): string => quantity.format(num(n));

/** A stored number as editable text, in Danish notation and without grouping: 1250.5 → "1250,5". */
export const toInput = (n: unknown): string => (n == null ? '' : String(num(n)).replace('.', ','));

// ─── Lists ──────────────────────────────────────────────────────────────────────
/** Lines of each quote in the order they were added. */
export function linesByQuote(lines: Row[]): Map<string, Row[]> {
  const map = new Map<string, Row[]>();
  for (const l of lines) {
    const id = String(l.quotation_id);
    const list = map.get(id);
    if (list) list.push(l);
    else map.set(id, [l]);
  }
  for (const list of map.values()) {
    list.sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
  }
  return map;
}

/** Highest quote number first, so a new quote is on top and rows stay put when edited. */
export const sortQuotes = (quotes: Row[]): Row[] =>
  [...quotes].sort((a, b) => String(b.number).localeCompare(String(a.number)));

/** Next number in the 2.1 series, TIL-<year>-NNN, after the highest one this user can see. */
export function nextQuoteNumber(quotes: Row[], year: number): string {
  const prefix = `TIL-${year}-`;
  const highest = quotes.reduce((max, q) => {
    const n = String(q.number ?? '');
    return n.startsWith(prefix) ? Math.max(max, parseInt(n.slice(prefix.length), 10) || 0) : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(3, '0')}`;
}

// ─── Validity ───────────────────────────────────────────────────────────────────
/** "24. januar 2027" from a YYYY-MM-DD date. */
export function formatLongDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return y && m && d ? `${d}. ${DA_MONTHS[m - 1]} ${y}` : ymd;
}

/** Whole days until a YYYY-MM-DD date (0 = today, negative = past), or null without one. */
export function daysUntil(ymd: unknown, now: Date): number | null {
  if (typeof ymd !== 'string') return null;
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return null;
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

export interface QuoteStatusLine {
  text: string;
  tone: 'textSecondary' | 'warningStrong' | 'successStrong';
}

/** The one line that says where the quote is. A validity date only matters once it is sent. */
export function quoteStatusLine(quote: Row, now: Date): QuoteStatusLine {
  switch (quoteStatus(quote)) {
    case 'DRAFT':
      return { text: 'Ikke sendt endnu', tone: 'textSecondary' };
    case 'ACCEPTED':
      return { text: 'Accepteret af kunden', tone: 'successStrong' };
    case 'REJECTED':
      return { text: 'Afvist af kunden', tone: 'textSecondary' };
    case 'SENT': {
      const left = daysUntil(quote.valid_until, now);
      if (left === null) return { text: 'Afventer svar', tone: 'textSecondary' };
      if (left < 0) return { text: 'Udløbet uden svar', tone: 'warningStrong' };
      if (left === 0) return { text: 'Udløber i dag', tone: 'warningStrong' };
      if (left <= 7) return { text: `Udløber om ${left} ${left === 1 ? 'dag' : 'dage'}`, tone: 'warningStrong' };
      return { text: `Gyldig til ${formatLongDate(String(quote.valid_until))}`, tone: 'textSecondary' };
    }
  }
}
