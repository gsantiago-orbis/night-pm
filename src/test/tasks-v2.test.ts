import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { TaskService, type ServiceDeps } from '../main/tasks/service';
import { listTasksIn, type TaskDirs } from '../main/tasks/task-store';
import { blankTask, isMine, nextDue, parseIdentities, relationProblem, shiftRemind, subtaskProgress, openDependencies } from '../shared/tasks';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((d) => fs.rm(d, { recursive: true, force: true }))); });

let commits: Array<{ file: string; message: string }> = [];
const deps: ServiceDeps = {
  trash: async (p) => { await fs.rm(p); },
  commit: async (file, message) => { commits.push({ file, message }); return { status: 'committed', sha: 'abc1234' }; },
  now: () => new Date('2026-03-04T09:00:00.000Z'),
};
let dirs: TaskDirs;
let svc: TaskService;
beforeEach(async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'v2-')));
  roots.push(base);
  dirs = { project: path.join(base, 'tasks'), team: null };
  await fs.mkdir(dirs.project!, { recursive: true });
  svc = new TaskService(deps);
  commits = [];
});
const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error((r as unknown as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};
const all = async () => (await listTasksIn(dirs.project!, 'project')).tasks;

describe('pure helpers', () => {
  it('nextDue never lands in the past', () => {
    expect(nextDue('2026-03-02', 'daily', '2026-03-04')).toBe('2026-03-04');
    expect(nextDue('2026-03-06', 'weekly', '2026-03-04')).toBe('2026-03-13');
    expect(nextDue('2026-03-06', 'weekdays', '2026-03-04')).toBe('2026-03-09');
    expect(nextDue('2026-01-31', 'monthly', '2026-01-01')).toMatch(/^2026-0[23]-/);
  });
  it('shiftRemind keeps the lead time', () => {
    expect(shiftRemind('2026-03-05T09:00', '2026-03-06', '2026-03-13')).toBe('2026-03-12T09:00');
  });
  it('identities match case-insensitively and by email local part', () => {
    const ids = parseIdentities('Ana Ruiz, ana@x.test');
    expect(isMine(blankTask({ assignee: 'ana ruiz' }), ids)).toBe(true);
    expect(isMine(blankTask({ assignee: 'Bo' }), ids)).toBe(false);
    expect(isMine(blankTask({ assignee: '' }), ids)).toBe(false);
    expect(isMine(blankTask({ assignee: 'Ana Ruiz' }), [])).toBe(false);
  });
  it('relations: loops and self references are rejected', () => {
    const a = blankTask({ id: 'a', parent: 'b' });
    const b = blankTask({ id: 'b' });
    expect(relationProblem([a, b], 'b', [], 'a')).toBeTruthy();
    expect(relationProblem([a, b], 'a', ['a'], '')).toBeTruthy();
    expect(relationProblem([a, b], 'a', ['b'], '')).toBeNull();
  });
  it('progress and open dependencies', () => {
    const p = blankTask({ id: 'p' });
    const c1 = blankTask({ id: 'c1', parent: 'p', status: 'done' });
    const c2 = blankTask({ id: 'c2', parent: 'p', blockedBy: ['c1', 'c3'] });
    const c3 = blankTask({ id: 'c3' });
    expect(subtaskProgress(p, [p, c1, c2, c3])).toEqual({ done: 1, total: 2 });
    expect(openDependencies(c2, [p, c1, c2, c3]).map((t) => t.id)).toEqual(['c3']);
  });
});

describe('recurring tasks', () => {
  it('finishing a repeating task creates the next one exactly once', async () => {
    const created = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'Weekly sync', due: '2026-03-04', repeat: 'weekly', remind: '2026-03-03T09:00', assignee: 'ana' } }));
    const done = must(await svc.userSave(dirs, { scope: 'project', id: created.task.id, fields: { status: 'done' } }));
    expect(done.next).toEqual({ title: 'Weekly sync', due: '2026-03-11' });
    const tasks = await all();
    expect(tasks).toHaveLength(2);
    const next = tasks.find((t) => t.id !== created.task.id)!;
    expect(next).toMatchObject({ status: 'todo', due: '2026-03-11', remind: '2026-03-10T09:00', assignee: 'ana', completed: '' });
    expect(next.extra.repeatedFrom).toBe(created.task.id);
    // saving the finished task again does not add another
    must(await svc.userSave(dirs, { scope: 'project', id: created.task.id, fields: { status: 'todo' } }));
    must(await svc.userSave(dirs, { scope: 'project', id: created.task.id, fields: { status: 'done' } }));
    expect(await all()).toHaveLength(2);
  });
  it('a task without repeat spawns nothing; completion date follows status', async () => {
    const c = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'One-off' } }));
    const d = must(await svc.userSave(dirs, { scope: 'project', id: c.task.id, fields: { status: 'done' } }));
    expect(d.next).toBeUndefined();
    expect(d.task.completed).toBe('2026-03-04T09:00:00.000Z');
    const r = must(await svc.userSave(dirs, { scope: 'project', id: c.task.id, fields: { status: 'doing' } }));
    expect(r.task.completed).toBe('');
    expect(await all()).toHaveLength(1);
  });
  it('applying a proposal that completes a repeating task spawns and commits the next', async () => {
    const c = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'Daily check', due: '2026-03-04', repeat: 'daily' } }));
    const p = must(await svc.proposeUpdate(dirs, c.task.id, undefined, { status: 'done' }, 'claude'));
    const r = await svc.apply(p.proposal.id, {});
    expect(r.ok).toBe(true);
    expect(r.next?.due).toBe('2026-03-05');
    expect(await all()).toHaveLength(2);
    expect(commits.length).toBe(2);
  });
});

describe('relations and comments through the gate', () => {
  it('refuses unknown parents, dependency loops and bad reminders', async () => {
    const a = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'A' } }));
    const b = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'B', parent: a.task.id } }));
    expect((await svc.userSave(dirs, { scope: 'project', fields: { title: 'X', parent: 'nope' } })).ok).toBe(false);
    expect((await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { parent: b.task.id } })).ok).toBe(false);
    expect((await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { blockedBy: [a.task.id] } })).ok).toBe(false);
    expect((await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { remind: 'tomorrow' } })).ok).toBe(false);
    expect((await svc.proposeUpdate(dirs, a.task.id, undefined, { parent: b.task.id }, 'claude')).ok).toBe(false);
  });
  it('comments append and keep the author and time', async () => {
    const a = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'A' } }));
    must(await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { addComment: 'first', commentBy: 'ana' } }));
    const r = must(await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { addComment: 'second', commentBy: 'bo' } }));
    expect(r.task.comments.map((c) => [c.by, c.text])).toEqual([['ana', 'first'], ['bo', 'second']]);
    expect((await all())[0].comments).toHaveLength(2);
  });
});

describe('feedback and persistence', () => {
  it('records applied, rejected and stale outcomes for the agent, with the reason', async () => {
    const a = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'A' } }));
    const ok = must(await svc.proposeUpdate(dirs, a.task.id, undefined, { priority: 'high' }, 'claude'));
    const no = must(await svc.proposeUpdate(dirs, a.task.id, undefined, { status: 'doing' }, 'claude'));
    const old = must(await svc.proposeUpdate(dirs, a.task.id, undefined, { assignee: 'bo' }, 'claude'));
    expect((await svc.apply(ok.proposal.id)).ok).toBe(true);
    expect(svc.reject(no.proposal.id)).toBe(true);
    // the first apply changed the file, so this one is stale
    expect((await svc.apply(old.proposal.id)).ok).toBe(false);
    const recent = svc.recentOutcomes();
    expect(recent.map((r) => r.outcome)).toEqual(['applied', 'rejected', 'stale']);
    expect(recent[2].reason).toMatch(/changed on disk/);
    expect(recent[0]).toMatchObject({ proposedBy: 'claude', kind: 'update' });
  });
  it('records expiry', async () => {
    let t = new Date('2026-03-04T09:00:00.000Z').getTime();
    const timed = new TaskService({ ...deps, now: () => new Date(t) });
    const a = must(await timed.userSave(dirs, { scope: 'project', fields: { title: 'A' } }));
    must(await timed.proposeUpdate(dirs, a.task.id, undefined, { priority: 'high' }, 'claude'));
    t += 25 * 3600_000;
    expect(timed.listProposals()).toEqual([]);
    expect(timed.recentOutcomes().map((o) => o.outcome)).toEqual(['expired']);
  });
  it('pending proposals and outcomes survive a restart, and still refuse when the file changed', async () => {
    let saved: unknown = null;
    const store = { load: () => saved, save: (d: unknown) => { saved = JSON.parse(JSON.stringify(d)); } };
    const first = new TaskService({ ...deps, store });
    const a = must(await first.userSave(dirs, { scope: 'project', fields: { title: 'A' } }));
    const keep = must(await first.proposeUpdate(dirs, a.task.id, undefined, { priority: 'high' }, 'claude'));
    const gone = must(await first.proposeUpdate(dirs, a.task.id, undefined, { status: 'doing' }, 'claude'));
    first.reject(gone.proposal.id);

    const second = new TaskService({ ...deps, store });
    expect(second.listProposals().map((p) => p.id)).toEqual([keep.proposal.id]);
    expect(second.recentOutcomes().map((o) => o.outcome)).toEqual(['rejected']);
    const r = await second.apply(keep.proposal.id);
    expect(r.ok).toBe(true);
    expect((await all())[0].priority).toBe('high');

    // a change made while the app was closed makes the restored proposal stale
    const third = new TaskService({ ...deps, store });
    const p2 = must(await third.proposeUpdate(dirs, a.task.id, undefined, { status: 'done' }, 'claude'));
    const fourth = new TaskService({ ...deps, store });
    must(await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { title: 'Edited meanwhile' } }));
    expect((await fourth.apply(p2.proposal.id)).ok).toBe(false);
  });
  it('ignores a corrupt or expired state file', () => {
    const bad = new TaskService({ ...deps, store: { load: () => ({ pending: [{ proposal: { id: 1 } }, 'x', null, { proposal: { id: 'p', file: 'f.md', kind: 'update', expiresAt: '2000-01-01T00:00:00Z' }, dir: '/x', baseHash: null }], history: 'nope' }), save: () => undefined } });
    expect(bad.listProposals()).toEqual([]);
    expect(bad.recentOutcomes()).toEqual([]);
    expect(new TaskService({ ...deps, store: { load: () => { return 42; }, save: () => undefined } }).listProposals()).toEqual([]);
  });
});

describe('manual order is saved in the task file', () => {
  it('rank round-trips and can be cleared', async () => {
    const a = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'A' } }));
    must(await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { rank: 15.5 } }));
    expect((await all())[0].rank).toBe(15.5);
    must(await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { rank: null } }));
    expect((await all())[0].rank).toBeNull();
    expect((await svc.userSave(dirs, { scope: 'project', id: a.task.id, fields: { rank: Number.NaN } })).ok).toBe(false);
  });
});
