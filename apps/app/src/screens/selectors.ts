// Pure view-model selectors for the screens. Keeping the interesting logic here (not in
// JSX) means it is unit-tested in node without a render harness; screens just map the
// result to primitives.
import type { Row } from '../db';

export interface ProjectSummary {
  project: Row;
  /** Tasks not yet done. */
  open: number;
  /** All tasks for the project. */
  total: number;
}

/** Roll up each project's task counts. A task belongs to a project via `project_id`. */
export function projectSummaries(projects: Row[], tasks: Row[]): ProjectSummary[] {
  const agg = new Map<string, { open: number; total: number }>();
  for (const t of tasks) {
    const pid = String(t.project_id ?? '');
    const cur = agg.get(pid) ?? { open: 0, total: 0 };
    cur.total += 1;
    if (t.status !== 'done') cur.open += 1;
    agg.set(pid, cur);
  }
  return projects.map((project) => {
    const cur = agg.get(String(project.id)) ?? { open: 0, total: 0 };
    return { project, open: cur.open, total: cur.total };
  });
}

export interface TaskGroup {
  projectId: string;
  /** Project display name, or null when the task's project isn't in the list. */
  projectName: string | null;
  tasks: Row[];
}

/**
 * Group tasks under their project, ordered by the projects list (so the grouping is
 * stable and matches the Projects screen). Tasks whose project is unknown are collected
 * into trailing groups with a null name.
 */
export function groupTasksByProject(tasks: Row[], projects: Row[]): TaskGroup[] {
  const byProject = new Map<string, Row[]>();
  for (const t of tasks) {
    const pid = String(t.project_id ?? '');
    const list = byProject.get(pid);
    if (list) list.push(t);
    else byProject.set(pid, [t]);
  }

  const groups: TaskGroup[] = [];
  const seen = new Set<string>();
  for (const p of projects) {
    const pid = String(p.id);
    const list = byProject.get(pid);
    if (list) {
      groups.push({ projectId: pid, projectName: String(p.name), tasks: list });
      seen.add(pid);
    }
  }
  for (const [pid, list] of byProject) {
    if (!seen.has(pid)) groups.push({ projectId: pid, projectName: null, tasks: list });
  }
  return groups;
}

/** All tasks belonging to one project, in list order. */
export function tasksForProject(tasks: Row[], projectId: string): Row[] {
  return tasks.filter((t) => String(t.project_id ?? '') === projectId);
}

export interface OpenTask {
  task: Row;
  /** Project display name, or null when the project isn't in the list. */
  projectName: string | null;
}

/**
 * The Min Dag worklist: every not-done task across projects, each tagged with its
 * project name. Preserves task order.
 */
export function openTasksWithProject(tasks: Row[], projects: Row[]): OpenTask[] {
  const nameById = new Map(projects.map((p) => [String(p.id), String(p.name)]));
  return tasks
    .filter((t) => t.status !== 'done')
    .map((task) => ({ task, projectName: nameById.get(String(task.project_id ?? '')) ?? null }));
}

// ─── Home header (Min Dag) — the 2.1 greeting + date line, da-DK ────────────────
// The app is single-locale (D-02), so the Danish weekday/month names live here as
// locale data rather than i18n copy. Pure (date in → string out) so they unit-test.

const DA_WEEKDAYS = ['Søndag', 'Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag'] as const;
export const DA_MONTHS = [
  'januar', 'februar', 'marts', 'april', 'maj', 'juni',
  'juli', 'august', 'september', 'oktober', 'november', 'december',
] as const;

/** Time-of-day greeting, matching the 2.1 home (morgen < 12 <= eftermiddag < 18 <= aften). */
export function danishGreeting(date: Date): string {
  const h = date.getHours();
  if (h < 12) return 'God morgen';
  if (h < 18) return 'God eftermiddag';
  return 'God aften';
}

/** e.g. "Fredag 7. august" — capitalised weekday, day, lowercase month. */
export function formatDanishDate(date: Date): string {
  return `${DA_WEEKDAYS[date.getDay()]} ${date.getDate()}. ${DA_MONTHS[date.getMonth()]}`;
}

/** First name from a full name (or undefined). Used for the greeting. */
export function firstNameOf(fullName: string | null | undefined): string | undefined {
  const first = (fullName ?? '').trim().split(/\s+/)[0];
  return first || undefined;
}

// ─── Tidsregistrering (time entries) ────────────────────────────────────────────
// A time entry: { id, date (YYYY-MM-DD), hours (number), project_id?, task_id?, description? }.

/** Danish decimal hours, e.g. 7.5 → "7,5 t", 8 → "8 t". */
export function formatHours(hours: number): string {
  const n = Math.round(hours * 100) / 100;
  const s = Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  return `${s} t`;
}

/** Sum the `hours` of a set of entries (non-numeric hours count as 0). */
export function sumHours(entries: Row[]): number {
  return entries.reduce((acc, e) => acc + (typeof e.hours === 'number' ? e.hours : Number(e.hours) || 0), 0);
}

/** "Torsdag 24. december" from a YYYY-MM-DD date string (local midnight). */
export function formatDanishDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  return `${DA_WEEKDAYS[date.getDay()]} ${d}. ${DA_MONTHS[m - 1]}`;
}

export interface TimeDayGroup {
  /** The YYYY-MM-DD key. */
  date: string;
  /** Danish day label for the header. */
  label: string;
  entries: Row[];
  /** Total hours logged that day. */
  hours: number;
}

/**
 * Group time entries by their `date`, newest day first, entries within a day in input
 * order. Each group carries the day's total hours. Entries without a date are dropped.
 */
export function groupTimeByDate(entries: Row[]): TimeDayGroup[] {
  const byDate = new Map<string, Row[]>();
  for (const e of entries) {
    const date = typeof e.date === 'string' ? e.date : '';
    if (!date) continue;
    const list = byDate.get(date);
    if (list) list.push(e);
    else byDate.set(date, [e]);
  }
  return [...byDate.keys()]
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .map((date) => {
      const list = byDate.get(date)!;
      return { date, label: formatDanishDay(date), entries: list, hours: sumHours(list) };
    });
}

// ─── Form input ─────────────────────────────────────────────────────────────────
/**
 * A number as a Danish user types it, or null when it isn't one. "1.250,50" → 1250.5 and
 * "1.250" → 1250 (dot groups thousands); "7.5" → 7.5, since that can't be grouping.
 */
export function parseDanishNumber(input: string): number | null {
  const s = input.replace(/\s/g, '');
  const grouped = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s);
  const normalised = grouped ? s.replace(/\./g, '').replace(',', '.') : s.replace(',', '.');
  return /^\d+(\.\d+)?$/.test(normalised) ? Number(normalised) : null;
}

/** True for a real calendar date written YYYY-MM-DD (2026-02-30 is not one). */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// ─── Due-date chip ──────────────────────────────────────────────────────────────
export type DueTone = 'danger' | 'warning' | 'neutral';
export interface DueChip {
  label: string;
  tone: DueTone;
}

/** Short Danish deadline chip + tone: overdue=danger, today=warning, else neutral. */
export function formatDueChip(dueISO: string | null | undefined, now: Date): DueChip | null {
  if (!dueISO) return null;
  const d = new Date(dueISO);
  if (Number.isNaN(d.getTime())) return null;
  const startOf = (x: Date): number => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((startOf(d) - startOf(now)) / 86400000);
  if (days < 0) return { label: days === -1 ? 'I går' : `${-days} dage siden`, tone: 'danger' };
  if (days === 0) return { label: 'I dag', tone: 'warning' };
  if (days === 1) return { label: 'I morgen', tone: 'neutral' };
  if (days <= 7) return { label: `om ${days} dage`, tone: 'neutral' };
  return { label: `${d.getDate()}. ${DA_MONTHS[d.getMonth()]}`, tone: 'neutral' };
}
