// Reads what actually reached the page: every string is recorded with its page and height.
import { describe, it, expect } from 'vitest';
import { jsPDF } from 'jspdf';
import type { Row } from '../../db';
import { formatKr } from '../quotes';
import { BOTTOM_LIMIT, HEADER_RULE_Y, MARGIN, FOOTER_RULE_Y, printable } from './layout';
import { buildQuotePdf, orderNumberFor, quotePdfFilename, quotePdfInput, type JsPdfConstructor } from './quotePdf';

const quote: Row = {
  id: 'q1', updated_at: '', number: 'TIL-2026-042', title: 'Nyt tegltag', status: 'SENT', vat_rate: 25,
  client_name: 'Karen Sørensen', valid_until: '2027-01-31', created_at: '2026-12-24T23:30:00.000Z', notes: 'Stillads er med i prisen.',
};
const project: Row = { id: 'p1', updated_at: '', name: 'Villa Nord', project_number: 'P-7', address: 'Nordvej 12, 8200 Aarhus', org_id: 'o1' };
const org: Row = { id: 'o1', updated_at: '', name: 'Demo Byg ApS', cvr: '12345678', address: 'Demovej 1, 8000 Aarhus C' };
const line = (n: number, over: Partial<Row> = {}): Row => ({
  id: `l${n}`, updated_at: '', kind: 'MATERIAL', description: `Linje ${n}`, quantity: 2, unit: 'm²', unit_price: 100, line_total: 200, ...over,
});

interface Drawn { page: number; text: string; y: number }

function render(q: Row, lines: Row[], p: Row = project, o: Row = org): { drawn: Drawn[]; pages: number; has: (s: string) => boolean } {
  const drawn: Drawn[] = [];
  const Recorder = function (options: object) {
    const doc = new jsPDF(options);
    const draw = doc.text.bind(doc) as (...a: unknown[]) => jsPDF;
    doc.text = ((text: string, x: number, y: number, ...rest: unknown[]) => {
      drawn.push({ page: doc.getCurrentPageInfo().pageNumber, text, y });
      return draw(text, x, y, ...rest);
    }) as typeof doc.text;
    return doc;
  } as unknown as JsPdfConstructor;
  const doc = buildQuotePdf(Recorder, quotePdfInput(q, lines, p, o));
  return { drawn, pages: doc.getNumberOfPages(), has: (s) => drawn.some((d) => d.text.includes(s)) };
}

describe('the quote PDF', () => {
  it('carries the sender, the customer, the project and the lines', () => {
    const { has } = render(quote, [line(1, { description: 'Tegl og lægter', kind: 'LABOR' })]);
    for (const s of ['Demo Byg ApS', 'CVR 12345678', 'Demovej 1', 'Karen Sørensen', 'Villa Nord', 'Nordvej 12', 'P-7', 'TIL-2026-042', 'Tegl og lægter', 'm²', 'Stillads er med i prisen.']) {
      expect(has(s), s).toBe(true);
    }
  });

  it('tells the customer who to contact, at the top and before they sign', () => {
    const contact = { contact_name: 'Jens Murer', contact_phone: '12 34 56 78', contact_email: 'jens@murer.example' };
    const lastWords = (over: Partial<Row>): string => {
      const { drawn } = render(quote, [line(1)], project, { ...org, ...over });
      const all = drawn.map((d) => d.text).join(' ');
      return /Skal noget ændres.*?skriver under\./.exec(all)![0];
    };
    const top = render(quote, [line(1)], project, { ...org, ...contact }).drawn.filter((d) => d.page === 1 && d.y < 130).map((d) => d.text);
    expect(top).toEqual(expect.arrayContaining(['Jens Murer', '12 34 56 78', 'jens@murer.example']));
    expect(lastWords(contact)).toBe('Skal noget ændres, så kontakt Jens Murer på 12 34 56 78 eller jens@murer.example, før du skriver under.');
    expect(lastWords({ contact_phone: '12 34 56 78' })).toBe('Skal noget ændres, så kontakt os på 12 34 56 78, før du skriver under.');
    expect(lastWords({ contact_name: 'Jens Murer' })).toBe('Skal noget ændres, så kontakt Jens Murer, før du skriver under.');
    expect(lastWords({})).toBe('Skal noget ændres, så kontakt os, før du skriver under.');
  });

  it('charges the same total as the screen: up front, in the totals and where they sign', () => {
    const { drawn, has } = render(quote, [line(1), line(2)]);
    const total = printable(formatKr(500));
    expect(drawn.filter((d) => d.text === total)).toHaveLength(2);
    expect(has(`ja til tilbud TIL-2026-042 på ${total} inkl. moms.`)).toBe(true);
    expect(has(printable(formatKr(100)))).toBe(true); // moms
    expect(has('Priser i tabellen er ekskl. moms')).toBe(true); // the price up front is not
  });

  it('answers what the customer decides on in order: the job, the price, the content, the signature', () => {
    const { drawn, pages } = render(quote, [line(1), line(2)]);
    expect(pages).toBe(1);
    const at = (s: string): number => drawn.find((d) => d.text.startsWith(s))!.y;
    const order = ['Nyt tegltag', 'Samlet pris', 'Det dækker prisen', 'I alt inkl. moms', 'Bemærkninger', 'Godkend tilbuddet', 'Dato og underskrift'].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('splits the price between labour and materials, and the parts add up to it', () => {
    const { drawn } = render(quote, [line(1, { kind: 'LABOR', line_total: 120.1 }), line(2, { line_total: 79.9 }), line(3, { kind: 'OTHER', line_total: 50 })]);
    const after = (label: string): string => drawn[drawn.findIndex((d) => d.text === label) + 1]!.text;
    expect(['Heraf arbejde', 'Heraf materialer', 'Heraf andet', 'I alt ekskl. moms'].map(after)).toEqual([120.1, 79.9, 50, 250].map((n) => printable(formatKr(n))));
    expect(render(quote, [line(1)]).has('Heraf')).toBe(false); // one kind only would repeat the total
  });

  it('points to the page where they sign', () => {
    expect(render(quote, [line(1)]).has('Underskriv nederst')).toBe(true);
    const { drawn, pages } = render(quote, Array.from({ length: 40 }, (_, i) => line(i)));
    expect(drawn.find((d) => d.text === 'Godkend tilbuddet')!.page).toBe(pages);
    expect(drawn.some((d) => d.page === 1 && d.text === `Underskriv på side ${pages}`)).toBe(true);
  });

  it('dates the quote in Danish time and states the validity', () => {
    const { has } = render(quote, [line(1)]);
    expect(has('Dato: 25. december 2026')).toBe(true); // 23:30 UTC is the 25th in Denmark
    expect(has('Gælder til og med')).toBe(true);
    expect(has('senest 31. januar 2027')).toBe(true);
  });

  it('says nothing it does not know: no CVR, address, date, notes or validity', () => {
    const bare: Row = { ...quote, valid_until: null, created_at: null, notes: null };
    const { has } = render(bare, [line(1)], { ...project, address: null, project_number: null }, { ...org, cvr: null, address: null });
    for (const s of ['CVR', 'Dato:', 'Bemærkninger', 'Udføres på', 'Gælder til', 'senest', 'Projektnr', 'null', 'undefined']) expect(has(s), s).toBe(false);
    expect(has('Efter aftale')).toBe(true);
  });

  it('prints no internal fields', () => {
    const { has } = render(quote, [line(1, { source: 'calc:tegltag', cost_price: 61 })]);
    expect(has('calc:')).toBe(false);
    expect(has('61')).toBe(false);
  });

  it('marks a draft as a draft, and a sent quote not as "Sendt"', () => {
    expect(render({ ...quote, status: 'DRAFT' }, [line(1)]).has('Kladde')).toBe(true);
    const sent = render(quote, [line(1)]);
    expect(sent.has('Kladde') || sent.has('Sendt')).toBe(false);
  });

  it('does not ask for a signature on a rejected quote', () => {
    const { has } = render({ ...quote, status: 'REJECTED' }, [line(1)]);
    expect(has('Afvist')).toBe(true);
    expect(has('nderskri')).toBe(false);
  });

  it('keeps a momsfri quote momsfri', () => {
    const { has } = render({ ...quote, vat_rate: 0 }, [line(1)]);
    expect(has('Moms (0 %)')).toBe(true);
    expect(has(printable(formatKr(250)))).toBe(false);
    expect(has('inkl. moms')).toBe(false);
    expect(has('kr..')).toBe(false);
  });

  it('turns an accepted quote into an order, without a validity or empty signature lines', () => {
    const { has } = render({ ...quote, status: 'ACCEPTED' }, [line(1)]);
    expect(has('Ordrebekræftelse')).toBe(true);
    expect(has('ORDRE-2026-042')).toBe(true);
    expect(has('Tilbud: TIL-2026-042')).toBe(true);
    expect(has('Gælder til')).toBe(false);
    expect(has('nderskri')).toBe(false);
  });

  it('repeats the table header on every page of a long quote and never runs into the footer', () => {
    const long = 'Nedrivning af eksisterende tag inklusive lægter, undertag og bortskaffelse til godkendt modtager';
    const lines = Array.from({ length: 70 }, (_, i) => line(i, { description: `${i}. ${long}` }));
    const { drawn, pages } = render(quote, lines);
    expect(pages).toBeGreaterThan(3);
    const pagesWithLines = new Set(drawn.filter((d) => /^\d+\. Nedrivning/.test(d.text)).map((d) => d.page));
    const pagesWithHeader = new Set(drawn.filter((d) => d.text === 'Beskrivelse').map((d) => d.page));
    expect(pagesWithHeader).toEqual(pagesWithLines);
    expect(drawn.filter((d) => /^\d+\. Nedrivning/.test(d.text))).toHaveLength(70);
    const chrome = (d: Drawn): boolean => d.y > FOOTER_RULE_Y || (d.page > 1 && d.y < HEADER_RULE_Y);
    for (const d of drawn.filter((x) => !chrome(x))) {
      expect(d.y, d.text).toBeLessThanOrEqual(BOTTOM_LIMIT + 1);
      expect(d.y, d.text).toBeGreaterThanOrEqual(MARGIN);
    }
    expect(drawn.some((d) => d.text === `Side ${pages} af ${pages}`)).toBe(true);
  });
});

describe('names and characters', () => {
  it('numbers the order after its quote', () => {
    expect(orderNumberFor('TIL-2026-042')).toBe('ORDRE-2026-042');
    expect(orderNumberFor('17')).toBe('ORDRE-17');
  });

  it('makes a file name that cannot leave its folder', () => {
    const name = (number: string): string => quotePdfFilename(quotePdfInput({ ...quote, number }, [], project, org));
    expect(name('TIL-2026-042')).toBe('Tilbud_TIL-2026-042.pdf');
    expect(name('../a b/c')).not.toMatch(/[/\\ ]/);
  });

  it('keeps Danish text and spells out what the PDF fonts lack', () => {
    expect(printable('Lærkebrædder 28 × 120 mm, 24 m² – 1.250,50 €')).toBe('Lærkebrædder 28 × 120 mm, 24 m² – 1.250,50 €');
    expect(printable('a\u030a')).toBe('å'); // decomposed, as some keyboards send it
    expect(printable('U ≤ 0,15 🏠')).toBe('U <= 0,15 ?');
  });
});
