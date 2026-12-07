import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { CommitOutcome } from '../../shared/tasks';

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run('git', args, { cwd, timeout: 20_000, windowsHide: true });
    return { code: 0, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string; stderr?: string; message: string };
    return { code: typeof e.code === 'number' ? e.code : -1, stdout: (e.stdout ?? '').trim(), stderr: (e.stderr ?? e.message).trim() };
  }
}

/** One line, no control characters, bounded: the subject of the commit. */
export function commitSubject(text: string): string {
  const printable = Array.from(text, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('');
  return printable.replace(/\s+/g, ' ').trim().slice(0, 100);
}

const MISSING_IDENTITY = /author identity unknown|unable to auto-detect|auto-detection is disabled|no (?:name|email) was given|please tell me who you are/i;

/** Body text keeps its line breaks but loses other control characters. */
export function commitBody(text: string): string {
  return Array.from(text, (ch) => (ch === '\n' || ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127 ? ch : ' ')).join('').trim();
}

/** Git's own wording is long and multi-line. Keep the facts, and say what to do about the common "no identity" case. */
export function tidyGitError(text: string, fallback: string): string {
  if (MISSING_IDENTITY.test(text)) {
    return 'Git does not know who you are. Run `git config --global user.name "Your Name"` and `git config --global user.email "you@example.com"`, then commit the file yourself.';
  }
  const joined = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('***')).join(' ');
  if (!joined) return fallback;
  return joined.length > 300 ? `${joined.slice(0, 300)}…` : joined;
}

/**
 * Commit exactly one file (including its deletion) if it lives in a git
 * repository. Never pushes, never touches other staged or changed files, and
 * never fails the caller: the outcome says what happened.
 */
export async function commitFile(requestedPath: string, subject: string, body?: string): Promise<CommitOutcome> {
  // git reports real paths; a symlinked folder (macOS /var, a synced library) would otherwise look "outside the repository".
  let dir = path.dirname(requestedPath);
  try {
    dir = await fs.realpath(dir);
  } catch {
    return { status: 'skipped', reason: 'The task folder does not exist.' };
  }
  const filePath = path.join(dir, path.basename(requestedPath));
  const top = await git(dir, ['rev-parse', '--show-toplevel']);
  if (top.code !== 0 || !top.stdout) return { status: 'skipped', reason: 'The task folder is not inside a git repository.' };
  const root = top.stdout;

  const add = await git(root, ['add', '-A', '--', filePath]);
  if (add.code !== 0) return { status: 'failed', error: tidyGitError(add.stderr, 'git add failed.') };

  const changed = await git(root, ['diff', '--cached', '--quiet', '--', filePath]);
  if (changed.code === 0) return { status: 'skipped', reason: 'Nothing to commit: the file is unchanged.' };

  // A path-limited commit records only this file, whatever else is staged.
  const message = body?.trim() ? ['-m', commitSubject(subject), '-m', commitBody(body)] : ['-m', commitSubject(subject)];
  const commit = await git(root, ['commit', ...message, '--', filePath]);
  if (commit.code !== 0) return { status: 'failed', error: tidyGitError(`${commit.stderr}\n${commit.stdout}`, 'git commit failed.') };

  const sha = await git(root, ['rev-parse', '--short', 'HEAD']);
  return { status: 'committed', sha: sha.stdout || 'unknown' };
}
