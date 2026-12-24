import { describe, it, expect } from 'vitest';
import type { Row } from '../db';
import {
  canEditQuotes,
  daysUntil,
  formatKr,
  formatLongDate,
  isQuoteEditable,
  lineTotal,
  linesByQuote,
  nextQuoteNumber,
  quoteStatusLine,
  quoteTotals,
  roundOere,
  sortQuotes,
  toInput,
  vatRateOf,
} from './quotes';

const row = (id: string, extra: Record<string, unknown> = {}): Row => ({ id, updated_at: 'v', ...extra });

describe('money', () => {
  it('rounds to øre half up, without binary drift', () => {
    expect(roundOere(1.005)).toBe(1.01);
    expect(roundOere(2.675)).toBe(2.68);
    expect(lineTotal(12.5, 449.95)).toBe(5624.38);
    expect(lineTotal(3, 0)).toBe(0);
  });

  it('sums the lines and adds moms', () => {
    const lines = [row('a', { line_total: 1000 }), row('b', { line_total: 250.5 })];
    expect(quoteTotals(lines, 25)).toEqual({ subtotal: 1250.5, vat_total: 312.63, total: 1563.13 });
    expect(quoteTotals([], 25)).toEqual({ subtotal: 0, vat_total: 0, total: 0 });
  });

  it('rounds moms per line before summing, as 2.1 does', () => {
    const lines = [row('a', { line_total: 0.1 }), row('b', { line_total: 0.1 })];
    expect(quoteTotals(lines, 25).vat_total).toBe(0.06); // 0.03 + 0.03, not round(0.05)
  });

  it('treats a 0 % rate as momsfri and a missing rate as 25', () => {
    expect(vatRateOf(row('q', { vat_rate: 0 }))).toBe(0);
    expect(vatRateOf(row('q', { vat_rate: null }))).toBe(25);
    expect(quoteTotals([row('a', { line_total: 100 })], 0).total).toBe(100);
  });

  it('formats and round-trips Danish amounts', () => {
    expect(formatKr(12345.5)).toBe('12.345,50 kr.');
    expect(toInput(1250.5)).toBe('1250,5');
    expect(toInput(null)).toBe('');
  });
});

describe('who may edit', () => {
  const project = row('p1', { owner_id: 'owner' });
  const staff = (extra: Record<string, unknown> = {}): Row =>
    row('r1', { project_id: 'p1', user_id: 'u', kind: 'staff', visibility: 'all', status: 'active', ...extra });

  it('lets the owner and managers write, matching the database rule', () => {
    expect(canEditQuotes(project, [], 'owner')).toBe(true);
    expect(canEditQuotes(project, [staff()], 'u')).toBe(true);
    expect(canEditQuotes(project, [], null)).toBe(true); // offline demo
  });

  it('refuses employees, partners, other projects and strangers', () => {
    expect(canEditQuotes(project, [staff({ visibility: 'standard' })], 'u')).toBe(false);
    expect(canEditQuotes(project, [staff({ kind: 'partner' })], 'u')).toBe(false);
    expect(canEditQuotes(project, [staff({ project_id: 'p2' })], 'u')).toBe(false);
    expect(canEditQuotes(project, [staff({ status: 'declined' })], 'u')).toBe(false);
    expect(canEditQuotes(project, [], 'u')).toBe(false);
    expect(canEditQuotes(undefined, [], 'owner')).toBe(false);
  });

  it('locks a quote once it has left draft', () => {
    expect(isQuoteEditable(row('q', { status: 'DRAFT' }))).toBe(true);
    for (const status of ['SENT', 'ACCEPTED', 'REJECTED']) expect(isQuoteEditable(row('q', { status }))).toBe(false);
  });
});

describe('numbering and order', () => {
  it('continues after the highest number of the year', () => {
    expect(nextQuoteNumber([], 2026)).toBe('TIL-2026-001');
    const quotes = ['TIL-2026-002', 'TIL-2026-009', 'TIL-2025-044', 'ANDET-1'].map((number) => row(number, { number }));
    expect(nextQuoteNumber(quotes, 2026)).toBe('TIL-2026-010');
    expect(sortQuotes(quotes.slice(0, 3)).map((q) => q.number)).toEqual(['TIL-2026-009', 'TIL-2026-002', 'TIL-2025-044']);
  });

  it('groups lines per quote in the order they were added', () => {
    const map = linesByQuote([
      row('b', { quotation_id: 'q1', created_at: '2026-01-02' }),
      row('x', { quotation_id: 'q2', created_at: '2026-01-01' }),
      row('a', { quotation_id: 'q1', created_at: '2026-01-01' }),
    ]);
    expect(map.get('q1')?.map((l) => l.id)).toEqual(['a', 'b']);
    expect(map.get('q2')).toHaveLength(1);
  });
});

describe('validity', () => {
  const now = new Date(2026, 11, 24, 15);
  const sent = (valid_until: string | null): string => quoteStatusLine(row('q', { status: 'SENT', valid_until }), now).text;

  it('counts whole days', () => {
    expect(daysUntil('2026-12-24', now)).toBe(0);
    expect(daysUntil('2026-12-31', now)).toBe(7);
    expect(daysUntil('2026-12-23', now)).toBe(-1);
    expect(daysUntil(null, now)).toBeNull();
    expect(formatLongDate('2027-01-24')).toBe('24. januar 2027');
  });

  it('warns when a sent quote is about to run out', () => {
    expect(sent(null)).toBe('Afventer svar');
    expect(sent('2026-12-20')).toBe('Udløbet uden svar');
    expect(sent('2026-12-24')).toBe('Udløber i dag');
    expect(sent('2026-12-25')).toBe('Udløber om 1 dag');
    expect(sent('2026-12-29')).toBe('Udløber om 5 dage');
    expect(sent('2027-01-24')).toBe('Gyldig til 24. januar 2027');
    expect(quoteStatusLine(row('q', { status: 'DRAFT', valid_until: '2026-12-20' }), now).text).toBe('Ikke sendt endnu');
  });
});
