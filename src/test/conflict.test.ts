import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { diffVersions, mergeVersions, suggestPicks } from '../shared/conflict';
import { blankTask, type Task } from '../shared/tasks';
import { TaskService, type ServiceDeps } from '../main/tasks/service';
import { hashContent, type TaskDirs } from '../main/tasks/task-store';

const t = (over: Partial<Task>) => blankTask({ id: 'T1', title: 'Spec', status: 'todo', created: '2026-01-01T00:00:00.000Z', updated: '2026-02-01T00:00:00.000Z', ...over });

describe('diffVersions', () => {
  it('lists only the fields that differ, and treats list order as irrelevant', () => {
    const a = t({ tags: ['x', 'y'], status: 'doing' });
    const b = t({ tags: ['y', 'x'], status: 'done', assignee: 'Bo' });
    expect(diffVersions(a, b).map((d) => d.key)).toEqual(['status', 'assignee']);
    expect(diffVersions(a, a)).toEqual([]);
  });
  it('shows links and comments as readable lines', () => {
    const d = diffVersions(t({}), t({ links: [{ url: 'https://x.test', title: 'X' }], comments: [{ at: '2026-02-02T10:00:00.000Z', by: 'bo', text: 'hi' }] }));
    expect(d.find((x) => x.key === 'links')!.b).toBe('X (https://x.test)');
    expect(d.find((x) => x.key === 'comments')!.b).toBe('bo 2026-02-02 10:00: hi');
  });
});

describe('mergeVersions', () => {
  const a = t({ title: 'Spec', status: 'doing', assignee: 'Ana', tags: ['a'], links: [{ url: 'https://one.test' }], updated: '2026-02-01T00:00:00.000Z', body: 'from A', extra: { keep: 1 } });
  const b = t({ title: 'Spec v2', status: 'done', completed: '2026-02-03T00:00:00.000Z', assignee: 'Bo', tags: ['b'], links: [{ url: 'https://two.test' }, { url: 'https://one.test', title: 'dup' }], updated: '2026-02-03T00:00:00.000Z', body: 'from B', extra: { other: 2 }, comments: [{ at: '2026-02-02T00:00:00.000Z', by: 'bo', text: 'c' }] });
  const NOW = '2026-03-01T00:00:00.000Z';

  it('by default takes single values from the newer version and keeps everything in lists', () => {
    expect(suggestPicks(a, b).title).toBe('b');
    const m = mergeVersions(a, b, {}, NOW);
    expect(m).toMatchObject({ title: 'Spec v2', status: 'done', assignee: 'Bo', body: 'from B', updated: NOW, completed: '2026-02-03T00:00:00.000Z' });
    expect(m.tags).toEqual(['a', 'b']);
    expect(m.links.map((l) => l.url)).toEqual(['https://one.test', 'https://two.test']);
    expect(m.comments).toHaveLength(1);
    expect(m.extra).toEqual({ other: 2, keep: 1 });
  });
  it('follows explicit choices field by field', () => {
    const m = mergeVersions(a, b, { title: 'a', status: 'a', tags: 'b', links: 'a' }, NOW);
    expect(m).toMatchObject({ title: 'Spec', status: 'doing', assignee: 'Bo', completed: '' });
    expect(m.tags).toEqual(['b']);
    expect(m.links).toEqual([{ url: 'https://one.test' }]);
  });
  it('"both" on a single value falls back to the newer version', () => {
    expect(mergeVersions(a, b, { title: 'both' }, NOW).title).toBe('Spec v2');
  });
  it('keeps A as the file and id, and the earliest creation date', () => {
    const m = mergeVersions({ ...a, file: 'a.md', created: '2026-01-05T00:00:00.000Z' }, { ...b, file: 'b.md' }, {}, NOW);
    expect(m.file).toBe('a.md');
    expect(m.id).toBe('T1');
    expect(m.created).toBe('2026-01-01T00:00:00.000Z');
  });
});

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((d) => fs.rm(d, { recursive: true, force: true }))); });
let trashed: string[] = [];
let trashFails = false;
const deps: ServiceDeps = {
  trash: async (p) => { if (trashFails) throw new Error('no trash'); trashed.push(p); await fs.rm(p); },
  commit: async () => ({ status: 'skipped', reason: 'test' }),
  now: () => new Date('2026-03-01T00:00:00.000Z'),
};
let dirs: TaskDirs;
let dir: string;
let svc: TaskService;
beforeEach(async () => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'conf-')));
  roots.push(base);
  dir = path.join(base, 'tasks');
  await fs.mkdir(dir);
  dirs = { project: dir, team: null };
  svc = new TaskService(deps);
  trashed = [];
  trashFails = false;
});
const write = (name: string, front: string, body = '') => fs.writeFile(path.join(dir, name), `---\n${front}\n---\n${body ? `\n${body}\n` : ''}`);
const raw = (name: string) => fs.readFile(path.join(dir, name), 'utf-8');

describe('conflicts on disk', () => {
  async function seedPair() {
    await write('spec.md', 'id: T1\ntitle: Spec\nstatus: doing\nassignee: Ana\nupdated: 2026-02-01T00:00:00.000Z\ntags:\n  - a', 'A notes');
    await write('spec-LAPTOP.md', 'id: T1\ntitle: Spec\nstatus: done\nassignee: Ana\nupdated: 2026-02-05T00:00:00.000Z\ntags:\n  - b', 'B notes');
    const [c] = await svc.listConflicts(dirs);
    return { c, req: { scope: 'project' as const, id: 'T1', fileA: c.a.file, fileB: c.b.file, hashA: c.a.hash, hashB: c.b.hash } };
  }
  it('finds files that share an id, and ignores unreadable or unrelated ones', async () => {
    await seedPair();
    await write('other.md', 'id: T2\ntitle: Other');
    await fs.writeFile(path.join(dir, 'broken.md'), '---\n: : :\n---\n');
    const list = await svc.listConflicts(dirs);
    expect(list).toHaveLength(1);
    expect([list[0].a.file, list[0].b.file]).toEqual(['spec-LAPTOP.md', 'spec.md'].sort());
  });
  it('merges into file A and moves B to the Trash', async () => {
    const { req } = await seedPair();
    // spec-LAPTOP.md has status done and the B notes; spec.md has doing and the A notes. Which one is "A" depends on file order.
    const laptopIsA = req.fileA === 'spec-LAPTOP.md';
    const r = await svc.resolveConflict(dirs, { ...req, picks: { status: laptopIsA ? 'a' : 'b', body: laptopIsA ? 'b' : 'a', tags: 'both' } });
    expect(r.ok).toBe(true);
    const text = await raw(req.fileA);
    expect(text).toMatch(/status: done/);
    expect(text).toContain('A notes');
    expect(text).toContain('- a');
    expect(text).toContain('- b');
    expect(trashed).toEqual([path.join(dir, req.fileB)]);
    expect(await svc.listConflicts(dirs)).toEqual([]);
    expect((await svc.list(dirs)).problems).toEqual([]);
  });
  it('refuses if either file changed after the user looked, and changes nothing', async () => {
    const { req } = await seedPair();
    await write(req.fileB, 'id: T1\ntitle: Spec\nstatus: blocked');
    const before = await raw(req.fileA);
    const r = await svc.resolveConflict(dirs, { ...req, picks: {} });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/changed after you opened/) });
    expect(await raw(req.fileA)).toBe(before);
    expect(trashed).toEqual([]);
  });
  it('refuses unsafe file names, the same file twice, vanished files and mismatched ids', async () => {
    const { req } = await seedPair();
    expect((await svc.resolveConflict(dirs, { ...req, fileB: '../x.md', picks: {} })).ok).toBe(false);
    expect((await svc.resolveConflict(dirs, { ...req, fileB: req.fileA, picks: {} })).ok).toBe(false);
    expect((await svc.resolveConflict(dirs, { ...req, fileB: 'gone.md', picks: {} })).ok).toBe(false);
    expect((await svc.resolveConflict(dirs, { ...req, id: 'T9', picks: {} })).ok).toBe(false);
    expect(trashed).toEqual([]);
  });
  it('tells the user when the merge was saved but the duplicate could not be trashed', async () => {
    const { req } = await seedPair();
    trashFails = true;
    const r = await svc.resolveConflict(dirs, { ...req, picks: {} });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(`merged task was saved in ${req.fileA}`) });
    expect(await raw(req.fileA)).toMatch(/status: done/);
    expect(await raw(req.fileB)).toContain('id: T1');
  });
  it('identical copies just resolve to one file', async () => {
    await write('a.md', 'id: T1\ntitle: Same\nupdated: 2026-02-01T00:00:00.000Z');
    await write('a-copy.md', 'id: T1\ntitle: Same\nupdated: 2026-02-01T00:00:00.000Z');
    const [c] = await svc.listConflicts(dirs);
    const r = await svc.resolveConflict(dirs, { scope: 'project', id: 'T1', fileA: c.a.file, fileB: c.b.file, hashA: c.a.hash, hashB: c.b.hash, picks: {} });
    expect(r.ok).toBe(true);
    expect((await fs.readdir(dir)).length).toBe(1);
  });
  it('hash of what was shown matches the file, so a stale view cannot win', async () => {
    const { c } = await seedPair();
    expect(c.a.hash).toBe(hashContent(await raw(c.a.file)));
  });
});
