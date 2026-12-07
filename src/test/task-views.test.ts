import { describe, expect, it } from 'vitest';
import { monthGrid, sortTasks, tasksByDueDay } from '../shared/task-views';
import { blankTask, type Task } from '../shared/tasks';

const t = (title: string, over: Partial<Task> = {}): Task => blankTask({ id: title, scope: 'project', file: `${title}.md`, title, ...over });
const titles = (list: Task[]) => list.map((x) => x.title);

describe('sortTasks', () => {
  const tasks = [t('Bravo', { due: '2026-12-10', status: 'doing', assignee: 'Zed', priority: 'low' }), t('alpha', { due: '2026-12-08', status: 'blocked', assignee: 'Ana', priority: 'high' }), t('Charlie', { status: 'todo' })];
  it('by due date puts the soonest first and tasks with no date last, either direction', () => {
    expect(titles(sortTasks(tasks, 'due', 'asc'))).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(titles(sortTasks(tasks, 'due', 'desc'))).toEqual(['Bravo', 'alpha', 'Charlie']);
  });
  it('by title ignores case', () => {
    expect(titles(sortTasks(tasks, 'title', 'asc'))).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(titles(sortTasks(tasks, 'title', 'desc'))).toEqual(['Charlie', 'Bravo', 'alpha']);
  });
  it('by status follows the workflow order', () => {
    expect(titles(sortTasks(tasks, 'status', 'asc'))).toEqual(['Charlie', 'Bravo', 'alpha']);
  });
  it('by priority puts high first and unprioritised last', () => {
    expect(titles(sortTasks(tasks, 'priority', 'asc'))).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(titles(sortTasks(tasks, 'priority', 'desc'))).toEqual(['Bravo', 'alpha', 'Charlie']);
  });
  it('by assignee leaves the unassigned last', () => {
    expect(titles(sortTasks(tasks, 'assignee', 'asc'))).toEqual(['alpha', 'Bravo', 'Charlie']);
  });
  it('does not change the list it is given, and keeps ties in title order', () => {
    const same = [t('b', { due: '2026-01-01' }), t('a', { due: '2026-01-01' })];
    expect(titles(sortTasks(same, 'due', 'asc'))).toEqual(['a', 'b']);
    expect(titles(same)).toEqual(['b', 'a']);
  });
});

describe('monthGrid', () => {
  it('covers whole Monday-first weeks', () => {
    const g = monthGrid(2026, 12); // 1 Dec 2026 is a Tuesday
    expect(g.every((row) => row.length === 7)).toBe(true);
    expect(g[0][0]).toEqual({ date: '2026-11-30', inMonth: false });
    expect(g[0][1]).toEqual({ date: '2026-12-01', inMonth: true });
    expect(g.at(-1)?.at(-1)?.date).toBe('2027-01-03');
    expect(g).toHaveLength(5);
  });
  it('uses six rows when a month needs them and handles February in a leap year', () => {
    expect(monthGrid(2026, 8)).toHaveLength(6); // 1 Aug 2026 is a Saturday
    const feb = monthGrid(2028, 2).flat().filter((d) => d.inMonth);
    expect(feb).toHaveLength(29);
  });
  it('starts a week on Monday when the month does', () => {
    expect(monthGrid(2026, 6)[0][0]).toEqual({ date: '2026-06-01', inMonth: true });
  });
});

describe('tasksByDueDay', () => {
  it('groups by the day of the due date and skips tasks without one', () => {
    const map = tasksByDueDay([t('b', { due: '2026-12-08' }), t('a', { due: '2026-12-08T10:00' }), t('c', { due: '2026-12-09' }), t('none')]);
    expect(titles(map.get('2026-12-08') ?? [])).toEqual(['a', 'b']);
    expect(titles(map.get('2026-12-09') ?? [])).toEqual(['c']);
    expect(map.size).toBe(2);
  });
});
