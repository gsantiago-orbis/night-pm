import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { isTaskFileName, listTasksIn, newTaskFileName, replaceFile, slugify, taskPath } from '../main/tasks/task-store';

const dirs: string[] = [];
const tmp = async () => { const d = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'tasks-'))); dirs.push(d); return d; };
afterAll(async () => { await Promise.all(dirs.map((d) => fs.rm(d, { recursive: true, force: true }))); });

describe('file names', () => {
  it.each([['a.md', true], ['Write spec-1a2b.MD', true], ['../a.md', false], ['a/b.md', false], ['a\\b.md', false], ['.hidden.md', false], ['a.txt', false], ['..', false], ['', false], ['/etc/passwd.md', false]])(
    '%j is a task file name: %s',
    (name, expected) => expect(isTaskFileName(name)).toBe(expected),
  );
  it('taskPath stays inside the folder and refuses anything else', () => {
    expect(taskPath('/t/tasks', 'a.md')).toBe(path.join('/t/tasks', 'a.md'));
    expect(() => taskPath('/t/tasks', '../a.md')).toThrow();
    expect(() => taskPath('/t/tasks', 'sub/a.md')).toThrow();
    expect(() => taskPath('/t/tasks', '/abs/a.md')).toThrow();
  });
  it('slugs are short, plain and never empty', () => {
    expect(slugify('Write the Spec!')).toBe('write-the-spec');
    expect(slugify('Café résumé')).toBe('cafe-resume');
    expect(slugify('日本語')).toBe('task');
    expect(slugify('x'.repeat(100)).length).toBeLessThanOrEqual(48);
    expect(newTaskFileName('Write the Spec', '1A2B3C4D-aaaa')).toBe('write-the-spec-1a2b3c4d.md');
  });
});

describe('listTasksIn', () => {
  it('returns nothing for a folder that does not exist yet', async () => {
    expect(await listTasksIn(path.join(await tmp(), 'nope'), 'project')).toEqual({ tasks: [], problems: [] });
  });
  it('reads task files, skips other files and temp files, and reports bad ones without failing', async () => {
    const d = await tmp();
    await fs.writeFile(path.join(d, 'a.md'), '---\nid: A\ntitle: One\n---\n');
    await fs.writeFile(path.join(d, 'b.md'), '---\nid: B\ntitle: [oops\n---\n');
    await fs.writeFile(path.join(d, 'notes.txt'), 'ignored');
    await fs.writeFile(path.join(d, '.a.md.1234.tmp'), 'ignored');
    await fs.mkdir(path.join(d, 'sub.md'));
    const { tasks, problems } = await listTasksIn(d, 'team');
    expect(tasks.map((t) => [t.id, t.scope])).toEqual([['A', 'team']]);
    expect(tasks[0].hash).toMatch(/^[0-9a-f]{64}$/);
    expect(problems.map((p) => p.file).sort()).toEqual(['b.md', 'sub.md']);
  });
  it('flags a sync-conflict copy with the same id instead of hiding it', async () => {
    const d = await tmp();
    await fs.writeFile(path.join(d, 'a.md'), '---\nid: SAME\ntitle: One\n---\n');
    await fs.writeFile(path.join(d, 'a (conflicted copy).md'), '---\nid: SAME\ntitle: One edited\n---\n');
    const { tasks, problems } = await listTasksIn(d, 'project');
    expect(tasks).toHaveLength(1);
    expect(problems).toHaveLength(1);
    expect(problems[0].error).toMatch(/Same id/);
  });
});

describe('replaceFile', () => {
  it('replaces content and leaves no temp file behind', async () => {
    const d = await tmp();
    const f = path.join(d, 'a.md');
    await fs.writeFile(f, 'old');
    await replaceFile(f, 'new');
    expect(await fs.readFile(f, 'utf-8')).toBe('new');
    expect(await fs.readdir(d)).toEqual(['a.md']);
  });
  it('cleans up and keeps the old file when the write cannot complete', async () => {
    const d = await tmp();
    const f = path.join(d, 'a.md');
    await fs.writeFile(f, 'old');
    await fs.mkdir(path.join(d, 'blocker'));
    await expect(replaceFile(path.join(d, 'blocker'), 'x')).rejects.toThrow();
    expect(await fs.readFile(f, 'utf-8')).toBe('old');
    expect((await fs.readdir(d)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
