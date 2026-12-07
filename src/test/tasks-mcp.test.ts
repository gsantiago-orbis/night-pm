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
  ctx = createMcpContext({ projectPath: project, scanRoot: base, scanProjectTree: async () => [], teamTasksDir: team, clientName: 'claude-code' });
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
    expect(names.sort()).toEqual(['task_get', 'task_list', 'task_list_proposals', 'task_members', 'task_propose_create', 'task_propose_delete', 'task_propose_update']);
    for (const name of Object.keys(tools)) expect(name).not.toMatch(/apply|approve|confirm|commit|task_(create|update|delete|add|write|set)/);
  });
  it('every propose tool says plainly that nothing changes until the user applies it', () => {
    for (const name of ['task_propose_create', 'task_propose_update', 'task_propose_delete']) expect(tools[name].description).toMatch(/must (review|approve)|user must/i);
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
    ctx = createMcpContext({ projectPath: null, scanRoot: '', scanProjectTree: async () => [], teamTasksDir: team });
    expect((await call('task_propose_create', { title: 'Team only', scope: 'team' })).isError).toBe(false);
    expect((await call('task_propose_create', { title: 'No project', scope: 'project' })).isError).toBe(true);
  });
});

describe('links on to-dos (todo_add_task / todo_update_task)', () => {
  const readTodos = async () => JSON.parse(await fs.readFile(path.join(project, 'todos.json'), 'utf-8')) as Array<{ id: string; links?: Array<{ url: string; title?: string }> }>;
  it('stores attached links, drops duplicates, and keeps them on later updates that do not mention links', async () => {
    const add = await call('todo_add_task', { title: 'Call vendor', links: [{ url: 'https://sp.test/a', title: 'Contract' }, { url: 'https://sp.test/a' }, { url: 'mailto:v@x.test' }] });
    expect(add.isError).toBe(false);
    const [todo] = await readTodos();
    expect(todo.links).toEqual([{ url: 'https://sp.test/a', title: 'Contract' }, { url: 'mailto:v@x.test' }]);
    await call('todo_update_task', { id: todo.id, title: 'Call the vendor' });
    expect((await readTodos())[0].links).toHaveLength(2);
  });
  it('update replaces the whole list, and an empty list clears it', async () => {
    await call('todo_add_task', { title: 'x', links: [{ url: 'https://a.test' }] });
    const [{ id }] = await readTodos();
    await call('todo_update_task', { id, links: [{ url: 'https://b.test' }] });
    expect((await readTodos())[0].links).toEqual([{ url: 'https://b.test' }]);
    await call('todo_update_task', { id, links: [] });
    expect((await readTodos())[0].links).toEqual([]);
  });
  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'ftp://x.test'])('refuses %s and writes nothing', async (url) => {
    expect(await call('todo_add_task', { title: 'x', links: [{ url }] })).toMatchObject({ isError: true, text: expect.stringMatching(/not allowed/) });
    await expect(fs.readFile(path.join(project, 'todos.json'), 'utf-8')).rejects.toThrow();
    await call('todo_add_task', { title: 'ok' });
    const [{ id }] = await readTodos();
    expect((await call('todo_update_task', { id, links: [{ url }] })).isError).toBe(true);
    expect((await readTodos())[0].links).toBeUndefined();
  });
});
