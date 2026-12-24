// A dev seed served through the SAME PullSource contract the real GET /api/sync/:entity
// uses, so screens hydrate from a realistic dataset until the app is pointed at the
// live backend. Swapping this for the HTTP pull source (api-client) changes nothing
// above it. Projects + tasks only for now — the first screens.
import type { Row } from '../contract';
import type { PullPage, PullSource } from '../puller';

const iso = (d: number): string => `2026-08-0${d}T08:00:00.000Z`;
// Due dates relative to today so the overdue/today chips are always meaningful in the demo.
const DAY = 86400000;
const due = (n: number): string => new Date(Date.now() + n * DAY).toISOString();

// The company the demo projects belong to: the sender on a quote PDF.
const ORG = 'org1';
const ORGANIZATIONS: Row[] = [
  { id: ORG, updated_at: iso(1), name: 'Demo Byg ApS', cvr: '12345678', address: 'Demovej 1, 8000 Aarhus C' },
];

const PROJECTS: Row[] = [
  { id: 'p1', updated_at: iso(1), org_id: ORG, name: 'Villa Nord', address: 'Nordvej 12, 8200 Aarhus', status: 'active', health: 72, milestone: 'Rejsegilde', team: ['Anders Bang', 'Bo Clausen', 'Casper Dahl'] },
  { id: 'p2', updated_at: iso(1), org_id: ORG, name: 'Villa Syd', address: 'Søndergade 4, 8000 Aarhus', status: 'active', health: 58, milestone: 'Tagdækning', team: ['Anders Bang', 'Bo Clausen'] },
  { id: 'p3', updated_at: iso(2), org_id: ORG, name: 'Tilbygning Vest', address: 'Vestparken 8, 8210 Aarhus', status: 'planning', health: 90, milestone: 'Opstart', team: ['Casper Dahl'] },
];

const TASKS: Row[] = [
  { id: 't1', updated_at: iso(3), title: 'Støbe fundament', project_id: 'p1', status: 'open', due_date: due(-2), assignee: 'Anders Bang' },
  { id: 't2', updated_at: iso(3), title: 'Rejse spær', project_id: 'p1', status: 'open', due_date: due(0), assignee: 'Bo Clausen' },
  { id: 't3', updated_at: iso(3), title: 'Montér vinduer', project_id: 'p1', status: 'done', due_date: due(-6), assignee: 'Casper Dahl' },
  { id: 't4', updated_at: iso(4), title: 'Grave ud til terrasse', project_id: 'p2', status: 'open', due_date: due(4), assignee: 'Anders Bang' },
  { id: 't5', updated_at: iso(4), title: 'Støbe sokkel', project_id: 'p2', status: 'done', due_date: due(-1), assignee: 'Bo Clausen' },
];

// Time entries (Tidsregistrering) — dated to the last few days so the day-grouped list
// always has a "today" header in the demo. Offline seed uses a stable demo user id/name.
const ymd = (n: number): string => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const SEED_USER = 'demo-user';
const SEED_USER_NAME = 'Demo Bruger';

const TIME_ENTRIES: Row[] = [
  { id: 'te1', updated_at: iso(5), date: ymd(0), hours: 4.5, project_id: 'p1', task_id: 't1', user_id: SEED_USER, user_name: SEED_USER_NAME, description: 'Fundament, forskalling' },
  { id: 'te2', updated_at: iso(5), date: ymd(0), hours: 3, project_id: 'p2', task_id: 't4', user_id: SEED_USER, user_name: SEED_USER_NAME, description: 'Udgravning terrasse' },
  { id: 'te3', updated_at: iso(5), date: ymd(-1), hours: 7.5, project_id: 'p1', task_id: 't2', user_id: SEED_USER, user_name: SEED_USER_NAME, description: 'Rejse spær' },
  { id: 'te4', updated_at: iso(5), date: ymd(-2), hours: 8, project_id: 'p2', user_id: SEED_USER, user_name: SEED_USER_NAME, description: 'Sokkel' },
];

// Quotes (Tilbud) — one draft, one sent that is about to expire, one that became an order.
const YEAR = new Date().getFullYear();
const quote = (n: number, project_id: string, title: string, client_name: string, status: string, valid_until: string | null): Row => ({
  id: `q${n}`, updated_at: iso(6), project_id, number: `TIL-${YEAR}-00${n}`, title, client_name, status, currency: 'DKK', vat_rate: 25, valid_until,
});
const QUOTATIONS: Row[] = [
  quote(1, 'p2', 'Nyt tegltag', 'Karen Holm', 'ACCEPTED', null),
  quote(2, 'p1', 'Terrasse i lærk', 'Familien Nord', 'SENT', ymd(5)),
  quote(3, 'p3', 'Tilbygning 24 m²', 'Peter Vest', 'DRAFT', null),
];
const line = (n: number, quotation_id: string, kind: string, description: string, quantity: number, unit: string, unit_price: number): Row => ({
  id: `ql${n}`, updated_at: iso(6), created_at: `2026-08-06T08:0${n}:00.000Z`, quotation_id, kind, description, quantity, unit, unit_price, line_total: quantity * unit_price,
});
const QUOTATION_LINES: Row[] = [
  line(1, 'q1', 'MATERIAL', 'Tegl og lægter', 140, 'm²', 385),
  line(2, 'q1', 'LABOR', 'Nedrivning og lægning', 96, 'timer', 495),
  line(3, 'q2', 'MATERIAL', 'Lærkebrædder 28 × 120 mm', 32, 'm²', 420),
  line(4, 'q2', 'LABOR', 'Opbygning af terrasse', 24, 'timer', 495),
  line(5, 'q3', 'MATERIAL', 'Fundament og terrændæk', 24, 'm²', 1850),
  line(6, 'q3', 'OTHER', 'Container og bortskaffelse', 1, 'stk.', 4200),
];

const DATA: Record<string, Row[]> = {
  organizations: ORGANIZATIONS,
  projects: PROJECTS,
  tasks: TASKS,
  time_entries: TIME_ENTRIES,
  quotations: QUOTATIONS,
  quotation_line_items: QUOTATION_LINES,
};

/** Entities the seed (and the first screens) hydrate. */
export const SEED_ENTITIES = ['organizations', 'projects', 'tasks', 'time_entries', 'quotations', 'quotation_line_items'];

/** One page per entity, then done — mirrors the server's PullPage shape. */
export function makeSeedSource(): PullSource {
  const served: Record<string, boolean> = {};
  return {
    async fetch(entity): Promise<PullPage> {
      if (served[entity]) return { rows: [], deletes: [], nextCursor: `seed-${entity}`, hasMore: false };
      served[entity] = true;
      await new Promise((r) => setTimeout(r, 300));
      return { rows: DATA[entity] ?? [], deletes: [], nextCursor: `seed-${entity}`, hasMore: false };
    },
  };
}
