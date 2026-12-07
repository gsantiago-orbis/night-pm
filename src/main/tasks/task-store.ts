import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { TaskConflict } from '../../shared/conflict';
import type { Task, TaskProblem, TaskScope } from '../../shared/tasks';
import { parseTaskFile } from './task-file';

/** Where tasks live: one markdown file per task, directly inside the folder. */
export interface TaskDirs {
  /** `<active project>/tasks`, or null when no project is open. */
  project: string | null;
  /** The shared team folder from settings, or null when not configured. */
  team: string | null;
}

export function dirFor(dirs: TaskDirs, scope: TaskScope): string | null {
  return scope === 'team' ? dirs.team : dirs.project;
}

export const hashContent = (raw: string) => createHash('sha256').update(raw).digest('hex');

const TASK_FILE = /^[^/\\\0]+\.md$/i;

/** A task file name is a plain `*.md` name: no folders, no `..`, no hidden files. */
export function isTaskFileName(name: string): boolean {
  return TASK_FILE.test(name) && !name.startsWith('.') && name !== '..';
}

/** Resolve a file inside `dir`, refusing anything that is not a plain task file name. */
export function taskPath(dir: string, file: string): string {
  if (!isTaskFileName(file)) throw new Error(`"${file}" is not a valid task file name.`);
  const resolved = path.join(dir, file);
  if (path.dirname(resolved) !== path.normalize(dir).replace(/[\\/]+$/, '')) throw new Error(`"${file}" is outside the task folder.`);
  return resolved;
}

export function slugify(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || 'task';
}

export const newTaskId = () => randomUUID();

/** `write-the-spec-1a2b3c4d.md`: readable in a file list, unique because of the id suffix. */
export function newTaskFileName(title: string, id: string): string {
  return `${slugify(title)}-${id.replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase()}.md`;
}

export interface TaskListing {
  tasks: Task[];
  problems: TaskProblem[];
}

/** Read every task file in a folder. A missing folder is an empty list; a bad file is a problem, never a crash. */
export async function listTasksIn(dir: string, scope: TaskScope): Promise<TaskListing> {
  let names: string[];
  try {
    names = (await fs.readdir(dir)).filter(isTaskFileName).sort((a, b) => a.localeCompare(b));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { tasks: [], problems: [] };
    return { tasks: [], problems: [{ file: dir, scope, error: err instanceof Error ? err.message : 'Could not read the folder.' }] };
  }
  const tasks: Task[] = [];
  const problems: TaskProblem[] = [];
  const seen = new Map<string, string>();
  for (const file of names) {
    let raw: string;
    try {
      raw = await fs.readFile(path.join(dir, file), 'utf-8');
    } catch (err) {
      problems.push({ file, scope, error: err instanceof Error ? err.message : 'Could not read the file.' });
      continue;
    }
    const parsed = parseTaskFile(raw, file, scope);
    if (!parsed.ok) {
      problems.push({ file, scope, error: parsed.error });
      continue;
    }
    const first = seen.get(parsed.task.id);
    if (first) {
      // Sync tools leave "name (conflicted copy).md" files behind. Show them instead of silently hiding one.
      problems.push({ file, scope, error: `Same id as ${first}. Keep one of the two files.` });
      continue;
    }
    seen.set(parsed.task.id, file);
    tasks.push({ ...parsed.task, hash: hashContent(raw) });
  }
  return { tasks, problems };
}

export async function readRaw(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Create a file that must not exist yet. */
export async function writeNewFile(filePath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, { encoding: 'utf-8', flag: 'wx' });
}

const TRANSIENT = new Set(['EBUSY', 'EPERM', 'EACCES']);

/**
 * Run a file operation, trying again briefly when the file is momentarily locked. On Windows a sync client
 * (OneDrive, SharePoint) or an antivirus scan holds files open for a moment, which makes renames and removals
 * fail with EBUSY or EPERM even though a second attempt a moment later works.
 */
export async function withRetry<T>(op: () => Promise<T>, attempts = 4, delayMs = 60): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await op();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (i >= attempts || !TRANSIENT.has(code)) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs * i));
    }
  }
}

/** `<project>/.archive/tasks` (or `.archive/tasks` inside the shared team folder). */
export function archiveDirFor(dir: string, scope: TaskScope): string {
  return path.join(scope === 'team' ? dir : path.dirname(dir), '.archive', 'tasks');
}

/**
 * Soft delete: move `<name>.md` to `.archive/tasks/<name>_deleted.md`. Nothing is ever overwritten
 * (a second file with the same name becomes `_deleted-2`), and the task is only removed from its
 * folder once the archived copy is safely written. Returns the archived path.
 */
export async function archiveTaskFile(dir: string, scope: TaskScope, file: string): Promise<string> {
  const source = path.join(dir, file);
  const targetDir = archiveDirFor(dir, scope);
  await fs.mkdir(targetDir, { recursive: true });
  const base = file.replace(/\.md$/i, '');
  for (let n = 1; n < 1000; n++) {
    const dest = path.join(targetDir, `${base}_deleted${n === 1 ? '' : `-${n}`}.md`);
    try {
      await fs.copyFile(source, dest, fs.constants.COPYFILE_EXCL);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
    await withRetry(() => fs.rm(source));
    return dest;
  }
  throw new Error('Too many archived copies of this task already exist.');
}

export interface ArchivedTask {
  file: string;
  scope: TaskScope;
  id: string;
  title: string;
  assignee: string;
  due: string;
  /** When the file was moved into the archive. */
  archivedAt: string;
}

const ARCHIVED_NAME = /^[^/\\]+_deleted(-\d+)?\.md$/;

/** Archived tasks of one folder, newest first. Unreadable files are still listed (by file name) so they can be restored. */
export async function listArchived(dir: string, scope: TaskScope): Promise<ArchivedTask[]> {
  const archiveDir = archiveDirFor(dir, scope);
  let names: string[];
  try {
    names = (await fs.readdir(archiveDir)).filter((n) => ARCHIVED_NAME.test(n));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const rows: ArchivedTask[] = [];
  for (const file of names) {
    const full = path.join(archiveDir, file);
    const [raw, stat] = await Promise.all([readRaw(full), fs.stat(full)]);
    const parsed = raw === null ? null : parseTaskFile(raw, file, scope);
    const task = parsed && parsed.ok ? parsed.task : null;
    rows.push({
      file,
      scope,
      id: task?.id ?? '',
      title: task?.title ?? file,
      assignee: task?.assignee ?? '',
      due: task?.due ?? '',
      archivedAt: (stat.birthtimeMs > 0 ? stat.birthtime : stat.mtime).toISOString(),
    });
  }
  return rows.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

/**
 * Put an archived task back: `<name>_deleted.md` returns as `<name>.md`, or `<name>-restored.md`
 * (then `-restored-2`, ...) when that name is taken. Nothing is ever overwritten.
 */
export async function restoreArchivedTask(dir: string, scope: TaskScope, archivedFile: string): Promise<string> {
  if (!ARCHIVED_NAME.test(archivedFile)) throw new Error('That is not an archived task file.');
  const source = path.join(archiveDirFor(dir, scope), archivedFile);
  const base = archivedFile.replace(/_deleted(-\d+)?\.md$/, '');
  await fs.mkdir(dir, { recursive: true });
  for (let n = 0; n < 1000; n++) {
    const name = n === 0 ? `${base}.md` : `${base}-restored${n === 1 ? '' : `-${n}`}.md`;
    try {
      await fs.copyFile(source, path.join(dir, name), fs.constants.COPYFILE_EXCL);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw err;
    }
    await withRetry(() => fs.rm(source));
    return name;
  }
  throw new Error('Could not find a free file name to restore this task under.');
}

/** Replace a file without ever leaving a half-written one behind (a sync tool may be watching). */
export async function replaceFile(filePath: string, content: string): Promise<void> {
  const temp = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${randomUUID().slice(0, 8)}.tmp`);
  try {
    await fs.writeFile(temp, content, 'utf-8');
    await withRetry(() => fs.rename(temp, filePath));
  } catch (err) {
    await fs.rm(temp, { force: true });
    throw err;
  }
}

/**
 * Save a report as `status-YYYY-MM-DD.md` in `dir` without ever replacing an earlier one:
 * a second report the same day becomes `-2`, then `-3`, and so on.
 */
export async function writeReportFile(dir: string, date: string, content: string): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid report date.');
  await fs.mkdir(dir, { recursive: true });
  for (let n = 1; n < 100; n++) {
    const file = path.join(dir, `status-${date}${n === 1 ? '' : `-${n}`}.md`);
    try {
      await fs.writeFile(file, content, { encoding: 'utf-8', flag: 'wx' });
      return file;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Too many reports for this day.');
}

/**
 * Files that share an id because a sync tool kept both copies of an edit made in two places.
 * A is the file the board shows (first by name); each other file with that id is a B. Files that
 * cannot be read as tasks are not offered here; they stay in the "could not be read" list.
 */
export async function findConflicts(dir: string, scope: TaskScope): Promise<TaskConflict[]> {
  let names: string[];
  try {
    names = (await fs.readdir(dir)).filter(isTaskFileName).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
  const first = new Map<string, Task>();
  const out: TaskConflict[] = [];
  for (const file of names) {
    let raw: string;
    try {
      raw = await fs.readFile(path.join(dir, file), 'utf-8');
    } catch {
      continue;
    }
    const parsed = parseTaskFile(raw, file, scope);
    if (!parsed.ok) continue;
    const task = { ...parsed.task, hash: hashContent(raw) };
    const a = first.get(task.id);
    if (a) out.push({ scope, id: task.id, a, b: task });
    else first.set(task.id, task);
  }
  return out;
}
