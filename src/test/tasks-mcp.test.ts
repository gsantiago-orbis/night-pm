import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createMcpContext, tools, type McpContext } from '../main/tool-handlers';
import { taskService } from '../main/tasks';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((d) => fs.rm(d, { recursive: true, force: true }))); });

let project: string;
let team: string;
let ctx: McpContext;
beforeEach(async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-')));
  roots.push(base);
  project = path.join(base, 'proj');
  team = path.join(base, 'team');
  await fs.mkdir(path.join(project, 'tasks'), { recursive: true });
  await fs.mkdir(team);
  ctx = createMcpContext({ projectPath: project, scanRoots: [base], scanProjectTree: async () => [], teamTasksDir: team, clientName: 'claude-code' });
  for (const p of taskService.listProposals()) taskService.reject(p.id);
});

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await tools[name].handler(ctx, args);
  return { text: result.content[0].text, isError: result.isError === true };
};
const tree = async () => ({ project: await fs.readdir(path.join(project, 'tasks')), team: await fs.readdir(team) });
const writeTask = (dir: string, name: string, front: string, body = '') => fs.writeFile(path.join(dir, name), `---\n${front}\n---\n${body ? `\n${body}\n` : ''}`);

describe('the tool list is the guardrail', () => {
  it('offers read tools and propose tools, and nothing that could write a task', () => {
    const names = Object.keys(tools).filter((n) => n.startsWith('task_'));
    expect(names.sort()).toEqual(['task_get', 'task_list', 'task_list_proposals', 'task_members', 'task_propose_create', 'task_propose_create_many', 'task_propose_delete', 'task_propose_update', 'task_propose_update_many', 'task_report']);
    for (const name of Object.keys(tools)) expect(name).not.toMatch(/apply|approve|confirm|commit|task_(create|update|delete|add|write|set)/);
  });
  it('every propose tool says plainly that nothing changes until the user applies it', () => {
    for (const name of ['task_propose_create', 'task_propose_update', 'task_propose_delete', 'task_propose_create_many', 'task_propose_update_many']) expect(tools[name].description).toMatch(/must (review|approve)|user must/i);
  });
});

describe('reading', () => {
  beforeEach(async () => {
    const dir = path.join(project, 'tasks');
    await writeTask(dir, 'a.md', 'id: A\ntitle: Spec\nstatus: doing\nassignee: Ana\ndue: 2026-03-10\ntags: [q1]\nlinks:\n  - https://sp.test/spec', 'Notes here');
    await writeTask(dir, 'b.md', 'id: B\ntitle: Review\nstatus: blocked\nassignee: ana');
    await writeTask(dir, 'c.md', 'id: C\ntitle: Ship\nstatus: todo');
    await writeTask(dir, 'd.md', 'id: D\ntitle: Old\nstatus: done\nassignee: Bo');
    await writeTask(team, 't.md', 'id: T\ntitle: Team item\nstatus: todo\nassignee: Bo');
  });
  it('lists open tasks from both folders and hides done ones by default', async () => {
    const out = JSON.parse((await call('task_list')).text);
    expect(out.tasks.map((t: { id: string }) => t.id).sort()).toEqual(['A', 'B', 'C', 'T']);
    expect(JSON.parse((await call('task_list', { includeDone: true })).text).count).toBe(5);
  });
  it('filters by member (case-insensitive, and "unassigned"), status, tag, scope and due date', async () => {
    const ids = async (args: Record<string, unknown>) => JSON.parse((await call('task_list', args)).text).tasks.map((t: { id: string }) => t.id).sort();
    expect(await ids({ assignee: 'ANA' })).toEqual(['A', 'B']);
    expect(await ids({ assignee: 'unassigned' })).toEqual(['C']);
    expect(await ids({ status: 'done' })).toEqual(['D']);
    expect(await ids({ tag: 'q1' })).toEqual(['A']);
    expect(await ids({ scope: 'team' })).toEqual(['T']);
    expect(await ids({ dueBefore: '2026-03-31' })).toEqual(['A']);
  });
  it('returns notes only from task_get, and links with the task', async () => {
    expect((await call('task_list')).text).not.toContain('Notes here');
    const got = JSON.parse((await call('task_get', { id: 'A' })).text);
    expect(got).toMatchObject({ title: 'Spec', notes: 'Notes here', links: [{ url: 'https://sp.test/spec' }] });
    expect((await call('task_get', { id: 'NOPE' })).isError).toBe(true);
  });
  it('lists members with their open work', async () => {
    const members = JSON.parse((await call('task_members')).text);
    expect(members).toEqual([
      { assignee: 'Ana', open: 2, blocked: 1, doing: 1 },
      { assignee: 'Bo', open: 1, blocked: 0, doing: 0 },
      { assignee: null, open: 1, blocked: 0, doing: 0 },
    ]);
  });
  it('lists files it cannot read instead of failing', async () => {
    await fs.writeFile(path.join(project, 'tasks', 'broken.md'), '---\ntitle: [oops\n---\n');
    const out = JSON.parse((await call('task_list')).text);
    expect(out.unreadableFiles).toEqual([expect.objectContaining({ file: 'broken.md' })]);
    expect(out.count).toBe(4);
  });
});

describe('proposing', () => {
  it('create/update/delete queue proposals and leave every file untouched', async () => {
    await writeTask(path.join(project, 'tasks'), 'a.md', 'id: A\ntitle: Spec\nstatus: todo');
    const before = await fs.readFile(path.join(project, 'tasks', 'a.md'), 'utf-8');
    const created = await call('task_propose_create', { title: 'New task', assignee: 'Ana', links: [{ url: 'https://x.test', title: 'Doc' }] });
    const updated = await call('task_propose_update', { id: 'A', status: 'done', addLinks: [{ url: 'https://y.test' }] });
    const deleted = await call('task_propose_delete', { id: 'A' });
    for (const r of [created, updated, deleted]) {
      expect(r.isError).toBe(false);
      expect(r.text).toMatch(/Nothing has been changed yet/);
    }
    expect(await fs.readFile(path.join(project, 'tasks', 'a.md'), 'utf-8')).toBe(before);
    expect(await tree()).toEqual({ project: ['a.md'], team: [] });
    const { pending, recent } = JSON.parse((await call('task_list_proposals')).text);
    expect(recent).toEqual([]);
    expect(pending.map((p: { kind: string }) => p.kind)).toEqual(['create', 'update', 'delete']);
    expect(pending[0].proposedBy).toBe('claude-code');
  });
  it('the proposal can then be applied only through the service the app calls, and writes exactly what was proposed', async () => {
    await call('task_propose_create', { title: 'Plan offsite', scope: 'team', assignee: 'Bo', due: '2026-05-01', links: [{ url: 'https://sp.test/plan', title: 'Plan' }] });
    const [p] = taskService.listProposals();
    expect((await taskService.apply(p.id)).ok).toBe(true);
    const { team: teamFiles, project: projectFiles } = await tree();
    expect(projectFiles).toEqual([]);
    expect(teamFiles).toHaveLength(1);
    const text = await fs.readFile(path.join(team, teamFiles[0]), 'utf-8');
    expect(text).toContain('title: Plan offsite');
    expect(text).toContain('url: https://sp.test/plan');
  });
  it('refuses unsafe links, bad dates and unknown tasks with a clear error', async () => {
    expect(await call('task_propose_create', { title: 'x', links: [{ url: 'file:///etc/passwd' }] })).toMatchObject({ isError: true, text: expect.stringMatching(/not allowed/) });
    expect(await call('task_propose_create', { title: 'x', due: 'next week' })).toMatchObject({ isError: true });
    expect(await call('task_propose_update', { id: 'NOPE', status: 'done' })).toMatchObject({ isError: true });
    expect(await call('task_propose_delete', { id: 'NOPE' })).toMatchObject({ isError: true });
    expect(taskService.listProposals()).toEqual([]);
  });
  it('works for the team folder even with no project open', async () => {
    ctx = createMcpContext({ projectPath: null, scanRoots: [], scanProjectTree: async () => [], teamTasksDir: team });
    expect((await call('task_propose_create', { title: 'Team only', scope: 'team' })).isError).toBe(false);
    expect((await call('task_propose_create', { title: 'No project', scope: 'project' })).isError).toBe(true);
  });
});

describe('legacy to-do tools go through the gate', () => {
  const todosFile = () => path.join(project, 'todos.json');
  const taskFiles = () => fs.readdir(path.join(project, 'tasks'));
  const apply = async () => { const [p] = taskService.listProposals(); return taskService.apply(p.id); };

  it('todo_add_task only proposes; applying writes a task with the links, dropping duplicates', async () => {
    const add = await call('todo_add_task', { title: 'Call vendor', description: 'Ask about renewal', dueDate: '2026-04-01', links: [{ url: 'https://sp.test/a', title: 'Contract' }, { url: 'mailto:v@x.test' }] });
    expect(add.isError).toBe(false);
    expect(add.text).toMatch(/Nothing has been changed yet/);
    expect(await taskFiles()).toEqual([]);
    await expect(fs.readFile(todosFile(), 'utf-8')).rejects.toThrow();
    expect((await apply()).ok).toBe(true);
    const text = await fs.readFile(path.join(project, 'tasks', (await taskFiles())[0]), 'utf-8');
    expect(text).toContain('title: Call vendor');
    expect(text).toContain('due: 2026-04-01');
    expect(text).toContain('Ask about renewal');
    expect(text).toContain('url: https://sp.test/a');
  });
  it('update and delete need an imported task, and then only propose', async () => {
    await fs.writeFile(todosFile(), JSON.stringify([{ id: 'T1', title: 'Old', description: '', dueDate: '', createdOn: 'a', updatedOn: 'b', status: 'created' }]));
    const missing = await call('todo_update_task', { id: 'T1', status: 'done' });
    expect(missing).toMatchObject({ isError: true, text: expect.stringMatching(/Import to-dos/) });
    expect((await call('todo_delete_task', { id: 'T1' })).isError).toBe(true);
    const imported = await taskService.importTodos({ project: path.join(project, 'tasks'), team: null }, JSON.parse(await fs.readFile(todosFile(), 'utf-8')));
    expect(imported).toMatchObject({ ok: true, imported: 1 });
    const before = await fs.readFile(path.join(project, 'tasks', (await taskFiles())[0]), 'utf-8');
    expect((await call('todo_update_task', { id: 'T1', status: 'done', links: [{ url: 'https://b.test' }] })).isError).toBe(false);
    expect((await call('todo_delete_task', { id: 'T1' })).isError).toBe(false);
    expect(await fs.readFile(path.join(project, 'tasks', (await taskFiles())[0]), 'utf-8')).toBe(before);
    expect(taskService.listProposals()).toHaveLength(2);
  });
  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'ftp://x.test'])('refuses %s', async (url) => {
    expect(await call('todo_add_task', { title: 'x', links: [{ url }] })).toMatchObject({ isError: true, text: expect.stringMatching(/not allowed/) });
    expect(taskService.listProposals()).toEqual([]);
  });
  it('todo_list_tasks shows tasks plus not-yet-imported to-dos, mapped to the old status words', async () => {
    await writeTask(path.join(project, 'tasks'), 'a.md', 'id: A\ntitle: New style\nstatus: doing\ndue: 2026-04-02');
    await fs.writeFile(todosFile(), JSON.stringify([{ id: 'Z', title: 'Legacy', dueDate: '2026-04-03', status: 'created' }, { id: 'A', title: 'dup', status: 'created' }]));
    const list = JSON.parse((await call('todo_list_tasks')).text) as Array<{ id: string; status: string; imported: boolean }>;
    expect(list.map((t) => [t.id, t.status, t.imported])).toEqual([['A', 'created', true], ['Z', 'created', false]]);
    const dated = JSON.parse((await call('todo_list_tasks', { endDate: '2026-04-02' })).text);
    expect(dated.map((t: { id: string }) => t.id)).toEqual(['A']);
  });
});

describe('importing to-dos into tasks', () => {
  const dirs = () => ({ project: path.join(project, 'tasks'), team: null });
  it('keeps ids, maps fields, skips existing ids and unusable rows, and is repeatable', async () => {
    const todos = [
      { id: 'a', title: 'First', description: 'notes', dueDate: '2026-05-01T00:00:00.000Z', createdOn: '2026-01-01T00:00:00.000Z', updatedOn: '2026-02-01T00:00:00.000Z', status: 'done', links: [{ url: 'https://ok.test', title: 'OK' }, { url: 'javascript:x' }] },
      { id: 'b', title: 'Second', status: 'blocked' },
      { id: 'c', title: '' }, { title: 'no id' }, null, 'junk',
    ];
    expect(await taskService.importTodos(dirs(), todos)).toEqual({ ok: true, imported: 2, skipped: 4 });
    const { tasks } = await taskService.list(dirs());
    const a = tasks.find((t) => t.id === 'a')!;
    expect(a).toMatchObject({ title: 'First', body: 'notes', due: '2026-05-01', status: 'done', created: '2026-01-01T00:00:00.000Z', completed: '2026-02-01T00:00:00.000Z', links: [{ url: 'https://ok.test', title: 'OK' }] });
    expect(tasks.find((t) => t.id === 'b')!.status).toBe('blocked');
    expect(await taskService.importTodos(dirs(), todos)).toEqual({ ok: true, imported: 0, skipped: 6 });
    expect((await taskFiles()).length).toBe(2);
  });
  it('never overwrites an existing task with the same id', async () => {
    await writeTask(path.join(project, 'tasks'), 'x.md', 'id: a\ntitle: Mine now\nstatus: doing');
    await taskService.importTodos(dirs(), [{ id: 'a', title: 'Old', status: 'created' }]);
    const { tasks } = await taskService.list(dirs());
    expect(tasks).toHaveLength(1);
    expect(tasks[0].title).toBe('Mine now');
  });
  it('fails clearly without a project or with bad input', async () => {
    expect((await taskService.importTodos({ project: null, team: null }, [])).ok).toBe(false);
    expect((await taskService.importTodos(dirs(), { not: 'a list' })).ok).toBe(false);
  });
  const taskFiles = () => fs.readdir(path.join(project, 'tasks'));
});

describe('task_report', () => {
  it('returns a markdown report from the board and changes nothing', async () => {
    await writeTask(path.join(project, 'tasks'), 'a.md', 'id: A\ntitle: Late thing\nstatus: doing\nassignee: Ana\ndue: 2000-01-01');
    const before = await tree();
    const r = await call('task_report', { days: 14 });
    expect(r.isError).toBe(false);
    expect(r.text).toContain('## Overdue (1 task)');
    expect(r.text).toContain('Late thing');
    expect(r.text).toContain('(14 days)');
    expect(await tree()).toEqual(before);
    expect(taskService.listProposals()).toEqual([]);
  });
});

describe('bulk proposals', () => {
  const dir = () => path.join(project, 'tasks');
  beforeEach(async () => {
    for (const n of ['A', 'B', 'C']) await writeTask(dir(), `${n.toLowerCase()}.md`, `id: ${n}\ntitle: Task ${n}\nstatus: todo`);
  });

  it('one call creates one proposal per task, with common fields, and writes nothing', async () => {
    const r = await call('task_propose_create_many', { common: { assignee: 'Hanat Samatar', tags: ['tb2'] }, tasks: [{ title: 'One' }, { title: 'Two', assignee: 'Chris McKinney' }, { title: 'Three', scope: 'team' }] });
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/^3 proposals created\./);
    const pending = taskService.listProposals();
    expect(pending.map((p) => [p.kind, p.title, p.scope])).toEqual([['create', 'One', 'project'], ['create', 'Two', 'project'], ['create', 'Three', 'team']]);
    expect(pending.map((p) => p.changes.find((c) => c.field === 'Assignee')?.to)).toEqual(['Hanat Samatar', 'Chris McKinney', 'Hanat Samatar']);
    expect(await tree()).toEqual({ project: ['a.md', 'b.md', 'c.md'], team: [] });
  });

  it('one call updates many tasks with a common change, each its own proposal', async () => {
    const r = await call('task_propose_update_many', { common: { createdBy: 'Gabriel S Santiago' }, updates: [{ id: 'A' }, { id: 'B', status: 'doing' }, { id: 'C' }] });
    expect(r.isError).toBe(false);
    const pending = taskService.listProposals();
    expect(pending).toHaveLength(3);
    expect(pending.every((p) => p.changes.some((c) => c.field === 'Created by' && c.to === 'Gabriel S Santiago'))).toBe(true);
    expect(pending.find((p) => p.taskId === 'B')?.changes.map((c) => c.field)).toEqual(['Status', 'Created by']);
    for (const p of pending) expect((await taskService.apply(p.id)).ok).toBe(true);
    expect(await fs.readFile(path.join(dir(), 'b.md'), 'utf-8')).toMatch(/status: doing[\s\S]*createdBy: Gabriel S Santiago/);
  });

  it('is all or nothing, and lists every problem with its position', async () => {
    const r = await call('task_propose_update_many', { updates: [{ id: 'A', status: 'doing' }, { id: 'NOPE', status: 'doing' }, { id: 'B', due: 'tomorrow' }, { id: 'A', priority: 'high' }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/3 of 4 entries have a problem\. Nothing was queued\./);
    expect(r.text).toMatch(/#1 NOPE: No task with id/);
    expect(r.text).toMatch(/#2 B \("Task B"\): Due date/);
    expect(r.text).toMatch(/#3 A: This task is in the list twice/);
    expect(taskService.listProposals()).toEqual([]);
    const c = await call('task_propose_create_many', { tasks: [{ title: 'Fine' }, { title: '  ' }] });
    expect(c.isError).toBe(true);
    expect(taskService.listProposals()).toEqual([]);
  });

  it('refuses a task that already has a proposal waiting, so nothing goes stale', async () => {
    await call('task_propose_update', { id: 'A', status: 'doing' });
    const r = await call('task_propose_update_many', { common: { priority: 'high' }, updates: [{ id: 'A' }, { id: 'B' }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/#0 A \("Task A"\): A proposal for this task is already waiting/);
    expect(taskService.listProposals()).toHaveLength(1);
  });

  it('has limits: at least one entry and at most 100', async () => {
    expect((await call('task_propose_update_many', { updates: [] })).isError).toBe(true);
    const many = Array.from({ length: 101 }, (_, i) => ({ title: `T${i}` }));
    const r = await call('task_propose_create_many', { tasks: many });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/At most 100/);
  });
});
