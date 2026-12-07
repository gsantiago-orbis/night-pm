import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { TaskService, applyPatch, commitMessage, diffTasks, type ServiceDeps } from '../main/tasks/service';
import { parseTaskFile } from '../main/tasks/task-file';
import type { TaskDirs } from '../main/tasks/task-store';
import type { CommitOutcome } from '../shared/tasks';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((d) => fs.rm(d, { recursive: true, force: true }))); });

let clock = new Date('2026-03-01T09:00:00.000Z');
let trashed: string[] = [];
let commits: Array<{ file: string; message: string; body?: string }> = [];
const commitResult: { value: CommitOutcome } = { value: { status: 'committed', sha: 'abc1234' } };

const deps: ServiceDeps = {
  trash: async (p) => { trashed.push(p); await fs.rm(p); },
  commit: async (file, message, body) => { commits.push({ file, message, body }); return commitResult.value; },
  now: () => clock,
};

let dirs: TaskDirs;
let svc: TaskService;
beforeEach(async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'svc-')));
  roots.push(base);
  dirs = { project: path.join(base, 'proj', 'tasks'), team: path.join(base, 'team') };
  await fs.mkdir(dirs.project!, { recursive: true });
  await fs.mkdir(dirs.team!, { recursive: true });
  svc = new TaskService(deps);
  clock = new Date('2026-03-01T09:00:00.000Z');
  trashed = [];
  commits = [];
  commitResult.value = { status: 'committed', sha: 'abc1234' };
});

const files = (dir: string) => fs.readdir(dir);
const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error((r as unknown as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};
async function seed(name: string, front: string, body = '') {
  const file = path.join(dirs.project!, name);
  await fs.writeFile(file, `---\n${front}\n---\n${body ? `\n${body}\n` : ''}`);
  return file;
}

describe('proposing never writes', () => {
  it('create, update and delete leave the disk exactly as it was', async () => {
    const file = await seed('a.md', 'id: A\ntitle: One\nstatus: todo');
    const before = await fs.readFile(file, 'utf-8');
    must(await svc.proposeCreate(dirs, 'project', { title: 'New thing' }, 'claude'));
    must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'done' }, 'claude'));
    must(await svc.proposeDelete(dirs, 'A', undefined, 'claude'));
    expect(await fs.readFile(file, 'utf-8')).toBe(before);
    expect(await files(dirs.project!)).toEqual(['a.md']);
    expect(await files(dirs.team!)).toEqual([]);
    expect(commits).toEqual([]);
    expect(trashed).toEqual([]);
    expect(svc.listProposals()).toHaveLength(3);
  });
  it('describes what would change, field by field', async () => {
    await seed('a.md', 'id: A\ntitle: One\nstatus: todo\nassignee: ana', 'old notes');
    const { proposal } = must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'doing', assignee: 'bo', appendBody: 'more', addLinks: [{ url: 'https://x.test', title: 'X' }] }, 'claude'));
    expect(proposal.changes.map((c) => [c.field, c.from, c.to])).toEqual([
      ['Status', 'todo', 'doing'], ['Assignee', 'ana', 'bo'], ['Links', '', 'X <https://x.test>'], ['Notes', 'old notes', 'old notes\n\nmore'],
    ]);
    expect(proposal.proposedBy).toBe('claude');
  });
  it('rejects invalid input, unsafe links and no-op updates before creating anything', async () => {
    await seed('a.md', 'id: A\ntitle: One\nstatus: todo');
    expect((await svc.proposeCreate(dirs, 'project', { title: '' }, 'c')).ok).toBe(false);
    expect((await svc.proposeCreate(dirs, 'project', { title: 'x', links: [{ url: 'javascript:alert(1)' }] }, 'c')).ok).toBe(false);
    expect((await svc.proposeUpdate(dirs, 'A', undefined, { addLinks: [{ url: 'file:///etc/passwd' }] }, 'c')).ok).toBe(false);
    expect((await svc.proposeUpdate(dirs, 'A', undefined, { due: 'soon' }, 'c')).ok).toBe(false);
    expect((await svc.proposeUpdate(dirs, 'A', undefined, { status: 'todo' }, 'c'))).toMatchObject({ ok: false, error: expect.stringMatching(/No changes/) });
    expect((await svc.proposeUpdate(dirs, 'NOPE', undefined, { status: 'done' }, 'c')).ok).toBe(false);
    expect(svc.listProposals()).toEqual([]);
  });
  it('needs a configured folder for the team scope and an open project for the project scope', async () => {
    expect((await svc.proposeCreate({ project: dirs.project, team: null }, 'team', { title: 'x' }, 'c'))).toMatchObject({ ok: false, error: expect.stringMatching(/team task folder/) });
    expect((await svc.proposeCreate({ project: null, team: null }, 'project', { title: 'x' }, 'c'))).toMatchObject({ ok: false, error: expect.stringMatching(/No project/) });
  });
});

describe('applying', () => {
  it('create: writes one parseable file, then commits it', async () => {
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'Write the spec', assignee: 'ana', due: '2026-04-01', tags: ['q2'], links: [{ url: 'https://sp.test/doc' }], body: 'Details' }, 'claude'));
    const result = await svc.apply(proposal.id);
    expect(result).toMatchObject({ ok: true, commit: { status: 'committed', sha: 'abc1234' } });
    const [name] = await files(dirs.project!);
    expect(name).toMatch(/^write-the-spec-[0-9a-f]{8}\.md$/);
    const parsed = parseTaskFile(await fs.readFile(path.join(dirs.project!, name), 'utf-8'), name, 'project');
    expect(parsed.ok && parsed.task).toMatchObject({ title: 'Write the spec', assignee: 'ana', due: '2026-04-01', tags: ['q2'], links: [{ url: 'https://sp.test/doc' }], body: 'Details', created: '2026-03-01T09:00:00.000Z' });
    expect(commits).toEqual([{ file: path.join(dirs.project!, name), message: 'tasks: add "Write the spec"', body: expect.stringMatching(/Applied in FalconPM from a proposal by claude \(p-[0-9a-f]{8}\)\./) }]);
    expect(svc.listProposals()).toEqual([]);
  });
  it('update: changes only what was proposed and keeps unknown keys and notes', async () => {
    const file = await seed('a.md', 'id: A\ntitle: One\nstatus: todo\nestimate: 3h', 'Keep these notes');
    const { proposal } = must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'done' }, 'claude'));
    clock = new Date('2026-03-01T10:00:00.000Z');
    expect((await svc.apply(proposal.id)).ok).toBe(true);
    const text = await fs.readFile(file, 'utf-8');
    expect(text).toContain('status: done');
    expect(text).toContain('estimate: 3h');
    expect(text).toContain('Keep these notes');
    expect(text).toContain('updated: 2026-03-01T10:00:00.000Z');
    expect(commits[0].message).toBe('tasks: update "One"');
    expect(commits[0].body).toContain('Status: todo → done');
  });
  it('still succeeds when git is unavailable, and says so', async () => {
    commitResult.value = { status: 'skipped', reason: 'The task folder is not inside a git repository.' };
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'x' }, 'c'));
    const result = await svc.apply(proposal.id);
    expect(result.ok).toBe(true);
    expect(result.commit).toEqual(commitResult.value);
    expect(await files(dirs.project!)).toHaveLength(1);
  });
  it('an unknown or already-applied proposal does nothing', async () => {
    expect((await svc.apply('p-missing')).ok).toBe(false);
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'x' }, 'c'));
    await svc.apply(proposal.id);
    expect((await svc.apply(proposal.id)).ok).toBe(false);
    expect(await files(dirs.project!)).toHaveLength(1);
    expect(commits).toHaveLength(1);
  });
});

describe('stale proposals are refused', () => {
  it('update: the file was edited after the proposal (sync, teammate, the user)', async () => {
    const file = await seed('a.md', 'id: A\ntitle: One\nstatus: todo');
    const { proposal } = must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'done' }, 'claude'));
    await fs.writeFile(file, '---\nid: A\ntitle: One (edited by a teammate)\nstatus: blocked\n---\n');
    const edited = await fs.readFile(file, 'utf-8');
    const result = await svc.apply(proposal.id);
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/changed on disk.*Nothing was written/) });
    expect(await fs.readFile(file, 'utf-8')).toBe(edited);
    expect(commits).toEqual([]);
    expect(svc.listProposals()).toEqual([]);
  });
  it('update and delete: the file is gone', async () => {
    const file = await seed('a.md', 'id: A\ntitle: One');
    const u = must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'done' }, 'c')).proposal;
    const d = must(await svc.proposeDelete(dirs, 'A', undefined, 'c')).proposal;
    await fs.rm(file);
    expect((await svc.apply(u.id)).error).toMatch(/no longer exists/);
    expect((await svc.apply(d.id, { confirmDelete: true })).error).toMatch(/no longer exists/);
    expect(await files(dirs.project!)).toEqual([]);
  });
  it('create: never overwrites a file that appeared with the same name', async () => {
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'x' }, 'c'));
    await fs.writeFile(path.join(dirs.project!, proposal.file), 'someone else got here first');
    expect((await svc.apply(proposal.id)).error).toMatch(/already exists/);
    expect(await fs.readFile(path.join(dirs.project!, proposal.file), 'utf-8')).toBe('someone else got here first');
  });
  it('two proposals for one task: applying the first makes the second stale', async () => {
    await seed('a.md', 'id: A\ntitle: One\nstatus: todo');
    const first = must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'doing' }, 'c')).proposal;
    const second = must(await svc.proposeUpdate(dirs, 'A', undefined, { status: 'done' }, 'c')).proposal;
    expect((await svc.apply(first.id)).ok).toBe(true);
    expect((await svc.apply(second.id)).ok).toBe(false);
    const parsed = parseTaskFile(await fs.readFile(path.join(dirs.project!, 'a.md'), 'utf-8'), 'a.md', 'project');
    expect(parsed.ok && parsed.task.status).toBe('doing');
  });
});

describe('deleting needs explicit confirmation', () => {
  it.each([[undefined], [false], ['true'], [1], ['yes']])('is refused with confirmDelete = %j and keeps the proposal', async (value) => {
    const file = await seed('a.md', 'id: A\ntitle: One');
    const { proposal } = must(await svc.proposeDelete(dirs, 'A', undefined, 'c'));
    const result = await svc.apply(proposal.id, { confirmDelete: value as unknown as boolean });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/explicit confirmation/) });
    expect(await fs.readFile(file, 'utf-8')).toContain('One');
    expect(trashed).toEqual([]);
    expect(svc.listProposals()).toHaveLength(1);
  });
  it('with confirmDelete: true archives the file (soft delete) and commits the deletion', async () => {
    const file = await seed('a.md', 'id: A\ntitle: One');
    const { proposal } = must(await svc.proposeDelete(dirs, 'A', undefined, 'c'));
    const result = await svc.apply(proposal.id, { confirmDelete: true });
    expect(result.ok).toBe(true);
    expect(trashed).toEqual([]);
    expect(await files(dirs.project!)).toEqual([]);
    const archived = path.join(path.dirname(dirs.project!), '.archive', 'tasks');
    expect(await fs.readdir(archived)).toEqual(['a_deleted.md']);
    expect(await fs.readFile(path.join(archived, 'a_deleted.md'), 'utf-8')).toContain('One');
    expect(commits).toEqual([{ file, message: 'tasks: delete "One"', body: expect.stringContaining('proposal by c') }]);
  });
});

describe('proposal events', () => {
  it('announces a new proposal, but not an apply or a reject', async () => {
    await seed('a.md', 'id: A\ntitle: One');
    const seen: string[] = [];
    svc.onProposed((p) => seen.push(p.title));
    const { proposal } = must(await svc.proposeUpdate(dirs, 'A', undefined, { title: 'Two' }, 'c'));
    expect(seen).toEqual(['Two']);
    await svc.apply(proposal.id);
    const second = must(await svc.proposeUpdate(dirs, 'A', undefined, { title: 'Three' }, 'c'));
    svc.reject(second.proposal.id);
    expect(seen).toHaveLength(2);
  });
});

describe('proposals lifecycle', () => {
  it('can be rejected, and notify listeners', async () => {
    const listener = vi.fn();
    const off = svc.onProposalsChanged(listener);
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'x' }, 'c'));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(svc.reject(proposal.id)).toBe(true);
    expect(svc.reject(proposal.id)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    must(await svc.proposeCreate(dirs, 'project', { title: 'y' }, 'c'));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(await files(dirs.project!)).toEqual([]);
  });
  it('expire after 24 hours and can no longer be applied', async () => {
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'x' }, 'c'));
    clock = new Date(clock.getTime() + 24 * 3600 * 1000 + 1);
    expect(svc.listProposals()).toEqual([]);
    expect((await svc.apply(proposal.id)).ok).toBe(false);
    expect(await files(dirs.project!)).toEqual([]);
  });
  it('are capped so a runaway agent cannot flood the inbox', async () => {
    for (let i = 0; i < 200; i++) must(await svc.proposeCreate(dirs, 'project', { title: `t${i}` }, 'c'));
    expect(await svc.proposeCreate(dirs, 'project', { title: 'one too many' }, 'c')).toMatchObject({ ok: false, error: expect.stringMatching(/200 proposals/) });
  });
  it('stay bound to the folder they were made for even if the active project changes', async () => {
    const { proposal } = must(await svc.proposeCreate(dirs, 'project', { title: 'x' }, 'c'));
    dirs = { project: path.join(path.dirname(dirs.project!), 'other-project-tasks'), team: dirs.team };
    await svc.apply(proposal.id);
    expect(await files(path.join(path.dirname(dirs.project!), 'tasks'))).toHaveLength(1);
  });
});

describe('scopes', () => {
  it('finds a task by id in either folder; a duplicate id needs the scope', async () => {
    await seed('a.md', 'id: SAME\ntitle: In project');
    await fs.writeFile(path.join(dirs.team!, 'b.md'), '---\nid: SAME\ntitle: In team\n---\n');
    expect(await svc.proposeUpdate(dirs, 'SAME', undefined, { status: 'done' }, 'c')).toMatchObject({ ok: false, error: expect.stringMatching(/Pass scope/) });
    const t = must(await svc.proposeUpdate(dirs, 'SAME', 'team', { status: 'done' }, 'c')).proposal;
    expect(t.scope).toBe('team');
    expect(t.title).toBe('In team');
  });
  it('creates in the team folder when asked', async () => {
    const { proposal } = must(await svc.proposeCreate(dirs, 'team', { title: 'Shared item', assignee: 'bo' }, 'c'));
    await svc.apply(proposal.id);
    expect(await files(dirs.team!)).toHaveLength(1);
    expect(await files(dirs.project!)).toEqual([]);
  });
});

describe('the user\'s own edits from the board', () => {
  it('create, edit with a matching hash, and refuse an edit made on stale data', async () => {
    const created = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'Mine', assignee: 'ana' } })).task;
    expect(await files(dirs.project!)).toEqual([created.file]);
    const edited = must(await svc.userSave(dirs, { scope: 'project', id: created.id, expectedHash: created.hash, fields: { status: 'doing' } })).task;
    expect(edited.status).toBe('doing');
    const stale = await svc.userSave(dirs, { scope: 'project', id: created.id, expectedHash: created.hash, fields: { status: 'done' } });
    expect(stale).toMatchObject({ ok: false, error: expect.stringMatching(/changed elsewhere/) });
    const listed = (await svc.list(dirs)).tasks[0];
    expect(listed.status).toBe('doing');
  });
  it('validates like the agent path does (no unsafe links)', async () => {
    expect((await svc.userSave(dirs, { scope: 'project', fields: { title: 'x', links: [{ url: 'file:///etc/passwd' }] } })).ok).toBe(false);
  });
  it('delete needs confirmDelete: true and a matching hash, then moves to .archive/tasks as <name>_deleted.md', async () => {
    const t = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'Bye' } })).task;
    expect((await svc.userDelete(dirs, { scope: 'project', id: t.id })).ok).toBe(false);
    expect((await svc.userDelete(dirs, { scope: 'project', id: t.id, confirmDelete: 'true' as unknown as boolean })).ok).toBe(false);
    expect((await svc.userDelete(dirs, { scope: 'project', id: t.id, confirmDelete: true, expectedHash: 'deadbeef' })).ok).toBe(false);
    expect(await files(dirs.project!)).toHaveLength(1);
    expect((await svc.userDelete(dirs, { scope: 'project', id: t.id, confirmDelete: true, expectedHash: t.hash })).ok).toBe(true);
    expect(trashed).toHaveLength(0);
    expect(await files(dirs.project!)).toEqual([]);
    const archived = await fs.readdir(path.join(path.dirname(dirs.project!), '.archive', 'tasks'));
    expect(archived).toHaveLength(1);
    expect(archived[0]).toMatch(/_deleted\.md$/);
  });
  it('never overwrites an earlier archived copy of the same name', async () => {
    for (let i = 0; i < 2; i++) {
      await fs.writeFile(path.join(dirs.project!, 'same.md'), `---\nid: S${i}\ntitle: Same\n---\n`);
      expect((await svc.userDelete(dirs, { scope: 'project', id: `S${i}`, confirmDelete: true })).ok).toBe(true);
    }
    expect((await fs.readdir(path.join(path.dirname(dirs.project!), '.archive', 'tasks'))).sort()).toEqual(['same_deleted-2.md', 'same_deleted.md']);
  });
  it('lists archived tasks and restores one under its original name', async () => {
    const t = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'Back again', assignee: 'Ana' } })).task;
    await svc.userDelete(dirs, { scope: 'project', id: t.id, confirmDelete: true });
    const archived = await svc.listArchived(dirs);
    expect(archived).toHaveLength(1);
    expect(archived[0]).toMatchObject({ title: 'Back again', assignee: 'Ana', scope: 'project' });
    const restored = await svc.restoreArchived(dirs, { scope: 'project', file: archived[0].file });
    expect(restored).toMatchObject({ ok: true, file: t.file });
    expect(await svc.listArchived(dirs)).toEqual([]);
    expect((await svc.list(dirs)).tasks.map((x) => x.id)).toContain(t.id);
  });
  it('restores under a new name instead of overwriting a task that took its place', async () => {
    await fs.writeFile(path.join(dirs.project!, 'same.md'), '---\nid: S1\ntitle: First\n---\n');
    await svc.userDelete(dirs, { scope: 'project', id: 'S1', confirmDelete: true });
    await fs.writeFile(path.join(dirs.project!, 'same.md'), '---\nid: S2\ntitle: Second\n---\n');
    const [item] = await svc.listArchived(dirs);
    expect(await svc.restoreArchived(dirs, { scope: 'project', file: item.file })).toMatchObject({ ok: true, file: 'same-restored.md' });
    expect(await fs.readFile(path.join(dirs.project!, 'same.md'), 'utf-8')).toContain('Second');
  });
  it('refuses anything that is not an archived task file name', async () => {
    for (const file of ['../x.md', 'a.md', '..\\evil_deleted.md', 'sub/x_deleted.md']) {
      expect((await svc.restoreArchived(dirs, { scope: 'project', file })).ok).toBe(false);
    }
  });
  it('archived tasks no longer appear on the board', async () => {
    const t = must(await svc.userSave(dirs, { scope: 'project', fields: { title: 'Gone' } })).task;
    await svc.userDelete(dirs, { scope: 'project', id: t.id, confirmDelete: true });
    expect((await svc.list(dirs)).tasks.map((x) => x.id)).not.toContain(t.id);
  });
});

describe('commitMessage', () => {
  const base = { id: 'p-1', kind: 'update' as const, scope: 'project' as const, taskId: 'A', file: 'a.md', summary: '', createdAt: '', expiresAt: '', proposedBy: 'claude' };
  it('keeps the subject short and puts the detail in the body, even for long values', () => {
    const { subject, body } = commitMessage({ ...base, title: 'Plan', changes: [
      { field: 'Status', from: 'todo', to: 'doing' }, { field: 'Links', from: '', to: `Budget <https://contoso.sharepoint.com/${'x'.repeat(300)}>` }, { field: 'Notes', from: 'a', to: 'b' }, { field: 'Assignee', from: 'a\nb', to: '' },
    ] });
    expect(subject).toBe('tasks: update "Plan"');
    expect(body.split('\n')).toEqual(['Status: todo → doing', expect.stringMatching(/^Links: \(none\) → Budget <https:\/\/contoso.*…$/), 'Notes: edited', 'Assignee: a ⏎ b → (none)', '', 'Applied in FalconPM from a proposal by claude (p-1).']);
    expect(body.split('\n')[1].length).toBeLessThan(150);
  });
  it('has no field list for create and delete', () => {
    expect(commitMessage({ ...base, kind: 'create', title: 'T', changes: [{ field: 'Title', from: '', to: 'T' }] }).body).toBe('Applied in FalconPM from a proposal by claude (p-1).');
  });
});

describe('applyPatch and diffTasks', () => {
  const parsed = parseTaskFile('---\nid: A\ntitle: One\nstatus: todo\nlinks:\n  - https://a.test\n  - https://b.test\n---\nnotes', 'a.md', 'project');
  const base = must(parsed.ok ? { ok: true as const, task: parsed.task } : { ok: false as const }).task;
  it('adds, removes and de-duplicates links', () => {
    const t = applyPatch(base, { addLinks: [{ url: 'https://c.test' }, { url: 'https://a.test' }], removeLinks: ['https://b.test'] }, 'now');
    expect(t.links.map((l) => l.url)).toEqual(['https://a.test', 'https://c.test']);
  });
  it('does not mutate its input', () => {
    const snapshot = JSON.stringify(base);
    applyPatch(base, { status: 'done', tags: ['x'], addLinks: [{ url: 'https://z.test' }], appendBody: 'more' }, 'now');
    expect(JSON.stringify(base)).toBe(snapshot);
  });
  it('shows no changes for an identical task and a full set for a create', () => {
    expect(diffTasks(base, base)).toEqual([]);
    expect(diffTasks(null, base).map((c) => c.field)).toEqual(['Title', 'Status', 'Links', 'Notes']);
  });
});
