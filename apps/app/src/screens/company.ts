// Firmaoplysninger — the rules behind the company page, kept out of JSX so they are
// unit-tested. The company is the sender on every quote PDF.
import type { Row } from '../db';

export interface MyCompany {
  company: Row;
  /** Owners and admins only — the same rule the database enforces on the update. */
  canEdit: boolean;
}

/**
 * The companies this user belongs to, the first one joined first. Without a signed-in
 * user the app is on the offline demo data, where everything may be tried.
 */
export function myCompanies(organizations: Row[], members: Row[], userId: string | null): MyCompany[] {
  if (!userId) return organizations.map((company) => ({ company, canEdit: true }));
  const byId = new Map(organizations.map((o) => [o.id, o]));
  return members
    .filter((m) => m.user_id === userId && m.status === 'active')
    .sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))
    .flatMap((m) => {
      const company = byId.get(String(m.org_id));
      return company ? [{ company, canEdit: m.role === 'owner' || m.role === 'admin' }] : [];
    });
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** "DK 12 34 56 78" → "12345678": people paste a CVR number the way it is printed. */
export const normalizeCvr = (input: string): string => input.replace(/\s/g, '').replace(/^DK-?/i, '');

/** The form, under the column names it is stored in. */
export interface CompanyInput {
  name: string;
  cvr: string;
  address: string;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
}

export type CompanyFields = { name: string } & Record<Exclude<keyof CompanyInput, 'name'>, string | null>;

export interface CompanyErrors {
  badName: boolean;
  badCvr: boolean;
  badEmail: boolean;
}

export const companyInput = (company: Row): CompanyInput => ({
  name: text(company.name),
  cvr: text(company.cvr),
  address: text(company.address),
  contact_name: text(company.contact_name),
  contact_phone: text(company.contact_phone),
  contact_email: text(company.contact_email),
});

/** What to store, or which fields to fix. Everything but the name may be left empty. */
export function parseCompany(input: CompanyInput): { fields: CompanyFields } | CompanyErrors {
  const name = input.name.trim();
  const cvr = normalizeCvr(input.cvr);
  const email = input.contact_email.trim();
  const badName = name.length < 2;
  const badCvr = cvr !== '' && !/^\d{8}$/.test(cvr);
  const badEmail = email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (badName || badCvr || badEmail) return { badName, badCvr, badEmail };
  return {
    fields: {
      name,
      cvr: cvr || null,
      address: input.address.trim() || null,
      contact_name: input.contact_name.trim() || null,
      contact_phone: input.contact_phone.trim() || null,
      contact_email: email || null,
    },
  };
}

export type CompanyGap = 'none' | 'cvr' | 'address' | 'both';

/** What a customer would look for on the quote and not find. */
export function companyGap(company: Row): CompanyGap {
  const cvr = text(company.cvr) !== '';
  const address = text(company.address) !== '';
  if (cvr && address) return 'none';
  if (cvr) return 'address';
  return address ? 'cvr' : 'both';
}
