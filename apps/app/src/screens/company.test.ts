import { describe, it, expect } from 'vitest';
import type { Row } from '../db';
import { companyGap, companyInput, myCompanies, normalizeCvr, parseCompany } from './company';

const row = (id: string, extra: Record<string, unknown> = {}): Row => ({ id, updated_at: 'v', ...extra });
const member = (id: string, org_id: string, extra: Record<string, unknown> = {}): Row =>
  row(id, { org_id, user_id: 'me', role: 'owner', status: 'active', created_at: '2026-01-01', ...extra });

describe('whose company, and who may edit it', () => {
  const orgs = [row('a', { name: 'A' }), row('b', { name: 'B' }), row('c', { name: 'C' })];
  const ids = (members: Row[], userId: string | null = 'me'): string[] =>
    myCompanies(orgs, members, userId).map((c) => String(c.company.id));

  it('lists only companies the user is an active member of, first joined first', () => {
    const members = [
      member('1', 'b', { created_at: '2026-03-01' }),
      member('2', 'a', { created_at: '2026-01-01' }),
      member('3', 'c', { user_id: 'someone-else' }),
    ];
    expect(ids(members)).toEqual(['a', 'b']);
    expect(ids([member('1', 'a', { status: 'pending' }), member('2', 'b', { status: 'removed' })])).toEqual([]);
  });

  it('skips a membership whose company has not arrived yet', () => {
    expect(ids([member('1', 'not-synced')])).toEqual([]);
  });

  it('lets owners and admins edit, but not ordinary members', () => {
    const canEdit = (role: string): boolean => myCompanies(orgs, [member('1', 'a', { role })], 'me')[0]!.canEdit;
    expect(canEdit('owner')).toBe(true);
    expect(canEdit('admin')).toBe(true);
    expect(canEdit('member')).toBe(false);
  });

  it('opens the demo data for editing without a sign-in', () => {
    expect(myCompanies([orgs[0]!], [], null)).toEqual([{ company: orgs[0], canEdit: true }]);
  });
});

describe('what may be saved', () => {
  const input = {
    name: 'Demo Byg ApS', cvr: '12345678', address: 'Demovej 1, 8000 Aarhus C',
    contact_name: 'Jens Murer', contact_phone: '+45 12 34 56 78', contact_email: 'jens@murer.example',
  };

  it('accepts a CVR number as it is printed on an invoice', () => {
    for (const cvr of ['12345678', '12 34 56 78', 'DK12345678', 'dk-12 34 56 78']) expect(normalizeCvr(cvr), cvr).toBe('12345678');
    expect(parseCompany({ ...input, name: ' Demo Byg ApS ', cvr: 'DK 12 34 56 78' })).toEqual({ fields: input });
  });

  it('stores empty fields as nothing, not as blank text', () => {
    const blank = { cvr: '', address: '  ', contact_name: ' ', contact_phone: '', contact_email: ' ' };
    expect(parseCompany({ ...input, ...blank })).toEqual({
      fields: { name: input.name, cvr: null, address: null, contact_name: null, contact_phone: null, contact_email: null },
    });
  });

  it('points out a missing name, a CVR number that is not 8 digits and a broken e-mail', () => {
    const fine = { badName: false, badCvr: false, badEmail: false };
    expect(parseCompany({ ...input, name: ' x ' })).toEqual({ ...fine, badName: true });
    for (const cvr of ['1234567', '123456789', '1234567a']) expect(parseCompany({ ...input, cvr }), cvr).toEqual({ ...fine, badCvr: true });
    for (const contact_email of ['jens', 'jens@firma', 'jens @firma.example']) {
      expect(parseCompany({ ...input, contact_email }), contact_email).toEqual({ ...fine, badEmail: true });
    }
  });

  it('opens a stored company as the text it was saved from', () => {
    expect(companyInput(row('a', { ...input }))).toEqual(input);
    expect(companyInput(row('a', { name: 'A', cvr: null })).cvr).toBe('');
  });
});

describe('what the customer would miss', () => {
  it('names the gap', () => {
    expect(companyGap(row('a', { cvr: '12345678', address: 'Demovej 1' }))).toBe('none');
    expect(companyGap(row('a', { cvr: '12345678', address: ' ' }))).toBe('address');
    expect(companyGap(row('a', { cvr: null, address: 'Demovej 1' }))).toBe('cvr');
    expect(companyGap(row('a'))).toBe('both');
  });
});
