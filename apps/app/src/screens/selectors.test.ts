import { describe, it, expect } from 'vitest';
import {
  projectSummaries,
  groupTasksByProject,
  openTasksWithProject,
  tasksForProject,
  danishGreeting,
  formatDanishDate,
  firstNameOf,
  formatDueChip,
  formatHours,
  sumHours,
  formatDanishDay,
  groupTimeByDate,
  isCalendarDate,
  parseDanishNumber,
} from './selectors';
import type { Row } from '../db';

const te = (id: string, date: string, hours: number, project_id = 'p1'): Row => ({
  id,
  updated_at: '2026-08-01T00:00:00Z',
  date,
  hours,
  project_id,
});

describe('time selectors', () => {
  it('formatHours renders Danish decimal comma', () => {
    expect(formatHours(8)).toBe('8 t');
    expect(formatHours(7.5)).toBe('7,5 t');
    expect(formatHours(0.25)).toBe('0,25 t');
  });

  it('sumHours totals numeric and string hours', () => {
    expect(sumHours([te('e1', '2026-12-24', 3), te('e2', '2026-12-24', 4.5)])).toBe(7.5);
    expect(sumHours([{ id: 'x', updated_at: '', date: '2026-12-24', hours: '2' } as Row])).toBe(2);
  });

  it('formatDanishDay labels a YYYY-MM-DD string', () => {
    expect(formatDanishDay('2026-12-24')).toBe('Torsdag 24. december');
  });

  it('groupTimeByDate groups newest-first with per-day totals', () => {
    const out = groupTimeByDate([
      te('e1', '2026-12-22', 4),
      te('e2', '2026-12-24', 3),
      te('e3', '2026-12-24', 5),
    ]);
    expect(out.map((g) => g.date)).toEqual(['2026-12-24', '2026-12-22']);
    expect(out[0]).toMatchObject({ hours: 8, label: 'Torsdag 24. december' });
    expect(out[0].entries).toHaveLength(2);
    expect(out[1]).toMatchObject({ hours: 4 });
  });

  it('groupTimeByDate drops entries without a date', () => {
    const out = groupTimeByDate([{ id: 'e1', updated_at: '', hours: 2 } as Row]);
    expect(out).toEqual([]);
  });
});

const p = (id: string, name: string): Row => ({ id, updated_at: '2026-08-01T00:00:00Z', name });
const t = (id: string, project_id: string, status: string): Row => ({ id, updated_at: '2026-08-01T00:00:00Z', project_id, status });

describe('projectSummaries', () => {
  it('rolls up open vs total task counts per project', () => {
    const projects = [p('p1', 'Villa Nord'), p('p2', 'Villa Syd')];
    const tasks = [t('t1', 'p1', 'open'), t('t2', 'p1', 'done'), t('t3', 'p2', 'open')];
    const out = projectSummaries(projects, tasks);
    expect(out).toEqual([
      { project: projects[0], open: 1, total: 2 },
      { project: projects[1], open: 1, total: 1 },
    ]);
  });

  it('reports zero counts for a project with no tasks', () => {
    const out = projectSummaries([p('p1', 'Tom')], []);
    expect(out[0]).toMatchObject({ open: 0, total: 0 });
  });

  it('ignores tasks whose project is not in the list', () => {
    const out = projectSummaries([p('p1', 'A')], [t('t1', 'ghost', 'open')]);
    expect(out[0]).toMatchObject({ open: 0, total: 0 });
    expect(out).toHaveLength(1);
  });

  it('preserves project order', () => {
    const projects = [p('p3', 'C'), p('p1', 'A'), p('p2', 'B')];
    expect(projectSummaries(projects, []).map((s) => s.project.id)).toEqual(['p3', 'p1', 'p2']);
  });
});

describe('groupTasksByProject', () => {
  it('groups tasks under their project in the projects list order', () => {
    const projects = [p('p1', 'Villa Nord'), p('p2', 'Villa Syd')];
    const tasks = [t('t1', 'p2', 'open'), t('t2', 'p1', 'open'), t('t3', 'p1', 'done')];
    const groups = groupTasksByProject(tasks, projects);
    expect(groups.map((g) => g.projectId)).toEqual(['p1', 'p2']); // list order, not task order
    expect(groups[0]).toMatchObject({ projectName: 'Villa Nord' });
    expect(groups[0]!.tasks.map((x) => x.id)).toEqual(['t2', 't3']);
    expect(groups[1]!.tasks.map((x) => x.id)).toEqual(['t1']);
  });

  it('omits projects that have no tasks', () => {
    const groups = groupTasksByProject([t('t1', 'p1', 'open')], [p('p1', 'A'), p('p2', 'B')]);
    expect(groups.map((g) => g.projectId)).toEqual(['p1']);
  });

  it('collects orphan tasks (unknown project) into a trailing null-name group', () => {
    const groups = groupTasksByProject([t('t1', 'ghost', 'open')], [p('p1', 'A')]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ projectId: 'ghost', projectName: null });
  });
});

describe('openTasksWithProject', () => {
  const projects = [p('p1', 'Villa Nord'), p('p2', 'Villa Syd')];

  it('returns only not-done tasks, tagged with their project name', () => {
    const tasks = [t('t1', 'p1', 'open'), t('t2', 'p1', 'done'), t('t3', 'p2', 'open')];
    const out = openTasksWithProject(tasks, projects);
    expect(out.map((o) => o.task.id)).toEqual(['t1', 't3']); // t2 (done) excluded
    expect(out[0]).toMatchObject({ projectName: 'Villa Nord' });
    expect(out[1]).toMatchObject({ projectName: 'Villa Syd' });
  });

  it('tags an unknown project as null', () => {
    const out = openTasksWithProject([t('t1', 'ghost', 'open')], projects);
    expect(out[0]).toMatchObject({ projectName: null });
  });

  it('is empty when everything is done', () => {
    expect(openTasksWithProject([t('t1', 'p1', 'done')], projects)).toEqual([]);
  });
});

describe('tasksForProject', () => {
  it('returns only the given project\'s tasks, in order', () => {
    const tasks = [t('t1', 'p1', 'open'), t('t2', 'p2', 'open'), t('t3', 'p1', 'done')];
    expect(tasksForProject(tasks, 'p1').map((x) => x.id)).toEqual(['t1', 't3']);
  });

  it('is empty for a project with no tasks', () => {
    expect(tasksForProject([t('t1', 'p1', 'open')], 'p2')).toEqual([]);
  });
});

describe('home header helpers', () => {
  it('greets by time of day', () => {
    expect(danishGreeting(new Date(2026, 7, 7, 8))).toBe('God morgen');
    expect(danishGreeting(new Date(2026, 7, 7, 12))).toBe('God eftermiddag');
    expect(danishGreeting(new Date(2026, 7, 7, 18))).toBe('God aften');
    expect(danishGreeting(new Date(2026, 7, 7, 23))).toBe('God aften');
  });

  it('formats a Danish date line', () => {
    // 2026-08-07 is a Friday.
    expect(formatDanishDate(new Date(2026, 7, 7))).toBe('Fredag 7. august');
    expect(formatDanishDate(new Date(2026, 0, 1))).toBe('Torsdag 1. januar');
  });

  it('extracts the first name (or undefined)', () => {
    expect(firstNameOf('Mikkel Overgaard')).toBe('Mikkel');
    expect(firstNameOf('Bo')).toBe('Bo');
    expect(firstNameOf('  ')).toBeUndefined();
    expect(firstNameOf(null)).toBeUndefined();
  });
});

describe('form input', () => {
  it('reads numbers the way Danish users type them', () => {
    expect(parseDanishNumber('7,5')).toBe(7.5);
    expect(parseDanishNumber('7.5')).toBe(7.5);
    expect(parseDanishNumber('1.250')).toBe(1250);
    expect(parseDanishNumber('1.250,50')).toBe(1250.5);
    expect(parseDanishNumber('12 500')).toBe(12500);
    expect(parseDanishNumber('0')).toBe(0);
  });
  it('rejects anything else', () => {
    for (const bad of ['', 'abc', '7 timer', '-3', '1,2,3', '1.25,5']) expect(parseDanishNumber(bad)).toBeNull();
  });
  it('accepts only real calendar dates', () => {
    expect(isCalendarDate('2026-12-24')).toBe(true);
    for (const bad of ['', '24-12-2026', '2026-02-30', '2026-13-01', '2026-1-1']) expect(isCalendarDate(bad)).toBe(false);
  });
});

describe('formatDueChip', () => {
  const now = new Date(2026, 7, 10, 12); // 10 Aug 2026
  const at = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m, d, 8)).toISOString();
  it('flags overdue as danger', () => {
    expect(formatDueChip(at(2026, 7, 8), now)).toEqual({ label: '2 dage siden', tone: 'danger' });
    expect(formatDueChip(at(2026, 7, 9), now)).toEqual({ label: 'I går', tone: 'danger' });
  });
  it('flags today/tomorrow', () => {
    expect(formatDueChip(at(2026, 7, 10), now)).toEqual({ label: 'I dag', tone: 'warning' });
    expect(formatDueChip(at(2026, 7, 11), now)).toEqual({ label: 'I morgen', tone: 'neutral' });
  });
  it('shows near days and a date for far', () => {
    expect(formatDueChip(at(2026, 7, 14), now)).toEqual({ label: 'om 4 dage', tone: 'neutral' });
    expect(formatDueChip(at(2026, 8, 2), now)).toEqual({ label: '2. september', tone: 'neutral' });
  });
  it('returns null for empty/invalid', () => {
    expect(formatDueChip(null, now)).toBeNull();
    expect(formatDueChip('nope', now)).toBeNull();
  });
});
