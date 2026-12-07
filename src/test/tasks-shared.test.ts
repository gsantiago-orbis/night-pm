import { describe, it, expect } from 'vitest';
import { UNASSIGNED, compareTasks, filterTasks, groupByAssignee, groupByStatus, initials, isOverdue, linkLabel, blankTask, type Task } from '../shared/tasks';

const task = (over: Partial<Task>): Task => blankTask({
  id: over.title ?? 'x', title: 'T', status: 'todo', assignee: '', due: '', priority: '', tags: [], links: [], created: '', updated: '', body: '',
  file: 'f.md', scope: 'project', extra: {}, hash: '', ...over,
});

describe('groupByAssignee', () => {
  const tasks = [
    task({ title: 'a1', assignee: 'Ana', status: 'todo' }), task({ title: 'a2', assignee: 'ana ', status: 'blocked' }), task({ title: 'a3', assignee: 'Ana', status: 'done' }),
    task({ title: 'b1', assignee: 'bo', status: 'doing' }), task({ title: 'u1', assignee: '' }), task({ title: 'c1', assignee: 'Cy', status: 'done' }),
  ];
  it('puts each person in one column (case and spacing ignored), alphabetical, Unassigned last', () => {
    expect(groupByAssignee(tasks).map((c) => [c.assignee, c.tasks.map((t) => t.title)])).toEqual([['Ana', ['a2', 'a1']], ['bo', ['b1']], [UNASSIGNED, ['u1']]]);
  });
  it('shows the most common spelling, whatever order the files are read in', () => {
    const mixed = [task({ title: 'x1', assignee: 'ana' }), task({ title: 'x2', assignee: 'Ana' }), task({ title: 'x3', assignee: 'Ana' }), task({ title: 'x4', assignee: 'ANA' })];
    expect(groupByAssignee(mixed).map((c) => c.assignee)).toEqual(['Ana']);
    expect(groupByAssignee([...mixed].reverse()).map((c) => c.assignee)).toEqual(['Ana']);
  });
  it('on a tie prefers the capitalised spelling', () => {
    expect(groupByAssignee([task({ title: 'y1', assignee: 'bo' }), task({ title: 'y2', assignee: 'Bo' })]).map((c) => c.assignee)).toEqual(['Bo']);
  });
  it('leaves out people who only have finished work, unless asked', () => {
    expect(groupByAssignee(tasks).some((c) => c.assignee === 'Cy')).toBe(false);
    expect(groupByAssignee(tasks, { includeDone: true }).map((c) => c.assignee)).toEqual(['Ana', 'bo', 'Cy', UNASSIGNED]);
  });
  it('is empty with no tasks', () => expect(groupByAssignee([])).toEqual([]));
});

describe('ordering', () => {
  it('blocked first, then by due date (none last), then priority, then title', () => {
    const sorted = [
      task({ title: 'late', due: '2026-05-01' }), task({ title: 'nodue' }), task({ title: 'soon', due: '2026-03-01' }),
      task({ title: 'blk', status: 'blocked' }), task({ title: 'high', due: '2026-03-01', priority: 'high' }), task({ title: 'doing', status: 'doing' }),
    ].sort(compareTasks).map((t) => t.title);
    expect(sorted).toEqual(['blk', 'doing', 'high', 'soon', 'late', 'nodue']);
  });
  it('groupByStatus has every column even when empty', () => {
    const g = groupByStatus([task({ title: 'a', status: 'doing' })]);
    expect(Object.keys(g)).toEqual(['todo', 'doing', 'blocked', 'done']);
    expect(g.doing).toHaveLength(1);
    expect(g.todo).toEqual([]);
  });
});

describe('isOverdue', () => {
  it('is only for open tasks whose due date is before today', () => {
    expect(isOverdue(task({ due: '2026-03-01' }), '2026-03-02')).toBe(true);
    expect(isOverdue(task({ due: '2026-03-02' }), '2026-03-02')).toBe(false);
    expect(isOverdue(task({ due: '2026-03-01T10:00:00Z' }), '2026-03-02')).toBe(true);
    expect(isOverdue(task({ due: '2026-03-01', status: 'done' }), '2026-03-02')).toBe(false);
    expect(isOverdue(task({ due: '' }), '2026-03-02')).toBe(false);
  });
});

describe('filterTasks', () => {
  const tasks = [
    task({ title: 'Write spec', assignee: 'Ana', tags: ['q1'], scope: 'project', body: 'cover the API', links: [{ url: 'https://sp.test/x', title: 'Contoso doc' }] }),
    task({ title: 'Review', assignee: 'Bo', scope: 'team' }), task({ title: 'Old', assignee: 'Ana', status: 'done' }), task({ title: 'Loose' }),
  ];
  const titles = (f: Parameters<typeof filterTasks>[1]) => filterTasks(tasks, f).map((t) => t.title);
  it('hides done by default and shows them on request', () => {
    expect(titles({})).toEqual(['Write spec', 'Review', 'Loose']);
    expect(titles({ showDone: true })).toContain('Old');
  });
  it('filters by scope, member and unassigned', () => {
    expect(titles({ scope: 'team' })).toEqual(['Review']);
    expect(titles({ scope: 'all' })).toHaveLength(3);
    expect(titles({ assignee: 'ana' })).toEqual(['Write spec']);
    expect(titles({ assignee: UNASSIGNED })).toEqual(['Loose']);
  });
  it('searches title, notes, tags, assignee and link text, case-insensitively', () => {
    for (const q of ['SPEC', 'api', 'q1', 'bo', 'contoso', 'sp.test']) expect(titles({ query: q }).length).toBeGreaterThan(0);
    expect(titles({ query: 'api' })).toEqual(['Write spec']);
    expect(titles({ query: 'nothing matches' })).toEqual([]);
  });
});

describe('labels', () => {
  it.each([['Ana Lopez', 'AL'], ['ana', 'A'], ['ana.lopez@x.test', 'AL'], ['  ', '?'], ['Jean-Luc Picard', 'JP'], ['bo', 'B']])('initials(%j) = %s', (n, e) => expect(initials(n)).toBe(e));
  it('linkLabel prefers the title, then the host, and handles mailto and junk', () => {
    expect(linkLabel({ url: 'https://x.test', title: ' Spec ' })).toBe('Spec');
    expect(linkLabel({ url: 'https://www.contoso.sharepoint.com/sites/a' })).toBe('contoso.sharepoint.com');
    expect(linkLabel({ url: 'mailto:ana@x.test' })).toBe('ana@x.test');
    expect(linkLabel({ url: 'not a url' })).toBe('not a url');
  });
});
