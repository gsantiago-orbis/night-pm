import { describe, expect, it } from 'vitest';
import { buildStandupSections } from '../shared/standup';
import { blankTask, type Task } from '../shared/tasks';

const task = (over: Partial<Task> & { title: string }): Task => blankTask({ id: over.title, scope: 'project', file: `${over.title}.md`, ...over });
const build = (todos: object[], tasks: Task[]) => buildStandupSections(todos, tasks, '2026-12-06', '2026-12-07', '2026-12-07');

describe('buildStandupSections', () => {
  it('lists quick to-dos by title only', () => {
    const s = build([
      { id: 'a', title: 'Call Sam', status: 'done', updatedOn: '2026-12-07T09:00:00.000Z' },
      { id: 'b', title: 'Buy cable', status: 'created', dueDate: '2026-12-10' },
      { id: 'c', title: 'Waiting on IT', status: 'blocked' },
    ], []);
    expect(s).toEqual({ done: ['Call Sam'], inProgress: ['Buy cable (due: 2026-12-10)'], blocked: ['Waiting on IT'], comingUp: [] });
  });
  it('gives tasks their detail: who, when, priority', () => {
    const s = build([], [task({ title: 'Write spec', status: 'doing', assignee: 'Ana', due: '2026-12-12', priority: 'high' })]);
    expect(s.inProgress).toEqual(['**Write spec** (Ana · due 2026-12-12 · high priority)']);
  });
  it('shows subtask progress on the parent and flags overdue work', () => {
    const s = build([], [
      task({ title: 'Launch', status: 'doing', due: '2026-12-01' }),
      task({ title: 'K1', status: 'done', parent: 'Launch', completed: '2026-11-30T00:00:00.000Z' }),
      task({ title: 'K2', status: 'todo', parent: 'Launch' }),
    ]);
    expect(s.inProgress[0]).toContain('1 of 2 subtasks done');
    expect(s.inProgress[0]).toContain('overdue');
  });
  it('counts a task as done only when it was finished in the range', () => {
    const s = build([], [
      task({ title: 'Recent', status: 'done', completed: '2026-12-07T10:00:00.000Z' }),
      task({ title: 'Old', status: 'done', completed: '2026-11-01T10:00:00.000Z' }),
    ]);
    expect(s.done).toEqual(['**Recent**']);
  });
  it('puts tasks due within a week, and late ones, under Coming up, soonest first', () => {
    const s = build([], [
      task({ title: 'Later', status: 'todo', due: '2026-12-13' }),
      task({ title: 'Tomorrow', status: 'todo', due: '2026-12-08', assignee: 'Bo' }),
      task({ title: 'Far', status: 'todo', due: '2027-02-01' }),
      task({ title: 'NoDate', status: 'todo' }),
    ]);
    expect(s.comingUp).toEqual(['**Tomorrow** (Bo · due 2026-12-08)', '**Later** (due 2026-12-13)']);
  });
  it('counts a to-do that was imported as a task once, as the task', () => {
    const s = build([{ id: 'L1', title: 'Old todo', status: 'created' }], [task({ id: 'L1', title: 'Old todo', status: 'doing' })]);
    expect(s.inProgress).toEqual(['**Old todo**']);
  });
  it('mixes both sources in one section', () => {
    const s = build([{ id: 'x', title: 'Quick thought', status: 'blocked' }], [task({ title: 'Big thing', status: 'blocked', assignee: 'Ana' })]);
    expect(s.blocked).toEqual(['**Big thing** (Ana)', 'Quick thought']);
  });
});

describe('standup_generate reads both to-dos and task files', () => {
  it('compiles a standup from todos.json and the tasks folder, and saves it', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const { createMcpContext, standupGenerate } = await import('../main/tool-handlers');
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'standup-')));
    await fs.mkdir(path.join(root, 'tasks'));
    await fs.writeFile(path.join(root, 'todos.json'), JSON.stringify([{ id: 't1', title: 'Quick todo', status: 'created', dueDate: '', createdOn: '', updatedOn: '' }]));
    const soon = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await fs.writeFile(path.join(root, 'tasks', 'a-1.md'), `---\nid: A1\ntitle: Real task\nstatus: todo\nassignee: Ana\ndue: ${soon}\n---\n`);
    const ctx = createMcpContext({ projectPath: root, scanRoots: [root], setActiveProject: () => undefined, scanProjectTree: async () => [] });
    const result = await standupGenerate(ctx, {});
    const text = result.content[0].text;
    expect(text).toContain('Quick todo');
    expect(text).toContain(`**Real task** (Ana · due ${soon})`);
    expect(text).toMatch(/### Coming up/);
    const saved = JSON.parse(await fs.readFile(path.join(root, 'standup.json'), 'utf-8'));
    expect(saved[0].comingUp).toHaveLength(1);
    expect(saved[0].inProgress).toEqual(['Quick todo']);
  });
});
