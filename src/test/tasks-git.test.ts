import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { commitFile, commitSubject, tidyGitError } from '../main/tasks/git-commit';

const roots: string[] = [];
const saved = { ...process.env };
beforeAll(() => {
  // Isolate from the developer's git config (signing, hooks, identity).
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.test',
  });
});
afterAll(async () => {
  process.env = saved;
  await Promise.all(roots.map((d) => fs.rm(d, { recursive: true, force: true })));
});

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim();
async function repo() {
  const d = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'tgit-')));
  roots.push(d);
  git(d, 'init', '-q', '-b', 'main');
  await fs.mkdir(path.join(d, 'tasks'));
  await fs.writeFile(path.join(d, 'README.md'), 'readme');
  git(d, 'add', '.');
  git(d, 'commit', '-q', '-m', 'init');
  return d;
}

describe('commitFile', () => {
  it('commits a new file and reports the short sha', async () => {
    const d = await repo();
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'one');
    const out = await commitFile(f, 'tasks: add "A"');
    expect(out.status).toBe('committed');
    expect(git(d, 'log', '-1', '--format=%s')).toBe('tasks: add "A"');
    expect(out.status === 'committed' && out.sha).toBe(git(d, 'rev-parse', '--short', 'HEAD'));
  });
  it('commits only that file, even when something else is staged or modified', async () => {
    const d = await repo();
    await fs.writeFile(path.join(d, 'README.md'), 'changed but unrelated');
    await fs.writeFile(path.join(d, 'other.txt'), 'staged');
    git(d, 'add', 'other.txt');
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'one');
    await commitFile(f, 'tasks: add "A"');
    expect(git(d, 'show', '--name-only', '--format=', 'HEAD')).toBe('tasks/a.md');
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: d, encoding: 'utf-8' });
    expect(status.split('\n').filter(Boolean).sort()).toEqual([' M README.md', 'A  other.txt']);
  });
  it('commits a deletion', async () => {
    const d = await repo();
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'one');
    await commitFile(f, 'tasks: add');
    await fs.rm(f);
    expect((await commitFile(f, 'tasks: delete "A"')).status).toBe('committed');
    expect(git(d, 'show', '--name-status', '--format=', 'HEAD')).toBe('D\ttasks/a.md');
  });
  it('skips when nothing changed', async () => {
    const d = await repo();
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'one');
    await commitFile(f, 'tasks: add');
    const out = await commitFile(f, 'tasks: again');
    expect(out).toEqual({ status: 'skipped', reason: 'Nothing to commit: the file is unchanged.' });
  });
  it('skips outside a git repository and for a missing folder', async () => {
    const d = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'tplain-')));
    roots.push(d);
    await fs.writeFile(path.join(d, 'a.md'), 'x');
    expect((await commitFile(path.join(d, 'a.md'), 'm')).status).toBe('skipped');
    expect((await commitFile(path.join(d, 'gone', 'a.md'), 'm')).status).toBe('skipped');
  });
  it('reports a failure (here: an ignored file) instead of throwing', async () => {
    const d = await repo();
    await fs.writeFile(path.join(d, '.gitignore'), 'tasks/\n');
    git(d, 'add', '.gitignore');
    git(d, 'commit', '-q', '-m', 'ignore');
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'x');
    expect((await commitFile(f, 'm')).status).toBe('failed');
  });
  it('works through a symlinked folder', async () => {
    const d = await repo();
    const link = path.join(await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'tlink-'))), 'via');
    roots.push(path.dirname(link));
    await fs.symlink(path.join(d, 'tasks'), link);
    await fs.writeFile(path.join(link, 'a.md'), 'x');
    expect((await commitFile(path.join(link, 'a.md'), 'm')).status).toBe('committed');
  });
  it('never pushes: no remote is contacted and the branch has none', async () => {
    const d = await repo();
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'x');
    await commitFile(f, 'm');
    expect(git(d, 'remote')).toBe('');
  });
});

describe('when git has no identity', () => {
  it('applies fine, and the failure says what to do instead of dumping git output', async () => {
    const d = await repo();
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'x');
    const keep = { ...process.env };
    for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL']) delete process.env[k];
    Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.useConfigOnly', GIT_CONFIG_VALUE_0: 'true' });
    try {
      const out = await commitFile(f, 'tasks: add "A"');
      expect(out.status).toBe('failed');
      expect(out.status === 'failed' && out.error).toMatch(/does not know who you are.*git config --global user\.name/);
      expect(git(d, 'log', '--oneline').split('\n')).toHaveLength(1); // nothing was committed
      expect(await fs.readFile(f, 'utf-8')).toBe('x'); // the file itself is untouched
    } finally {
      process.env = keep;
    }
  });
});

describe('tidyGitError', () => {
  it('recognises the identity messages git prints', () => {
    for (const text of ['Author identity unknown\n*** Please tell me who you are.', "fatal: unable to auto-detect email address (got 'a@b.(none)')", 'fatal: no name was given and auto-detection is disabled']) {
      expect(tidyGitError(text, 'x')).toMatch(/does not know who you are/);
    }
  });
  it('flattens other messages, drops the *** lines, bounds the length and has a fallback', () => {
    expect(tidyGitError('fatal: a\n*** noise\nfatal: b', 'x')).toBe('fatal: a fatal: b');
    expect(tidyGitError('y'.repeat(500), 'x').length).toBe(301);
    expect(tidyGitError('  \n ', 'fallback text')).toBe('fallback text');
  });
});

describe('commit body', () => {
  it('is recorded under the subject, with its line breaks', async () => {
    const d = await repo();
    const f = path.join(d, 'tasks', 'a.md');
    await fs.writeFile(f, 'x');
    await commitFile(f, 'tasks: update "A"', 'Status: todo → doing\n\nApplied in FalconPM.');
    expect(git(d, 'log', '-1', '--format=%s')).toBe('tasks: update "A"');
    expect(git(d, 'log', '-1', '--format=%b')).toBe('Status: todo → doing\n\nApplied in FalconPM.');
  });
});

describe('commitSubject', () => {
  it('is one line, without control characters, and bounded', () => {
    expect(commitSubject('a\nb\r\nc\u0000d')).toBe('a b c d');
    expect(commitSubject('x'.repeat(300)).length).toBe(100);
  });
});
