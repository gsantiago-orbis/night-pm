import { BrowserWindow, ipcMain } from 'electron';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { z } from 'zod';
import { CONFLICT_FIELDS, type TaskConflict } from '../../shared/conflict';
import type { ApplyResult, Proposal, StatusDef, Task, TaskProblem } from '../../shared/tasks';
import { defaultConfigFile, getConfigInfo, getStatuses } from './config';
import { TASKS_CONFIG_FILE, parseTasksConfig } from '../../shared/tasks';
import { taskService } from './index';
import { writeReportFile, type TaskDirs } from './task-store';

/**
 * IPC for the Tasks board. This is the only path that can apply a proposal or
 * delete a task, and it re-validates everything the renderer sends.
 */

const scope = z.enum(['project', 'team']);
const link = z.object({ url: z.string().max(2000), title: z.string().max(300).optional() }).strict();
const fields = z
  .object({
    title: z.string().max(300).optional(),
    status: z.string().max(20).optional(),
    assignee: z.string().max(120).optional(),
    createdBy: z.string().max(120).optional(),
    due: z.string().max(40).optional(),
    priority: z.string().max(10).optional(),
    tags: z.array(z.string().max(60)).max(50).optional(),
    links: z.array(link).max(50).optional(),
    addLinks: z.array(link).max(50).optional(),
    removeLinks: z.array(z.string().max(2000)).max(50).optional(),
    body: z.string().max(200_000).optional(),
    remind: z.string().max(20).optional(),
    repeat: z.string().max(20).optional(),
    parent: z.string().max(200).optional(),
    blockedBy: z.array(z.string().max(200)).max(50).optional(),
    rank: z.number().finite().nullable().optional(),
    addComment: z.string().max(5000).optional(),
    commentBy: z.string().max(120).optional(),
  })
  .strict();
const saveRequest = z.object({ scope, id: z.string().max(200).optional(), expectedHash: z.string().max(64).optional(), fields }).strict();
const pickEnum = z.enum(['a', 'b', 'both']);
const resolveRequest = z
  .object({
    scope,
    id: z.string().max(200),
    fileA: z.string().max(300),
    fileB: z.string().max(300),
    hashA: z.string().max(64),
    hashB: z.string().max(64),
    picks: z.object(Object.fromEntries(CONFLICT_FIELDS.map((f) => [f.key, pickEnum.optional()]))).strict(),
  })
  .strict();
const restoreRequest = z.object({ scope, file: z.string().max(300) }).strict();
const deleteRequest = z.object({ scope, id: z.string().max(200), expectedHash: z.string().max(64).optional() }).strict();

export interface TaskListResponse {
  conflicts: TaskConflict[];
  tasks: Task[];
  problems: TaskProblem[];
  dirs: TaskDirs;
  statuses: StatusDef[];
  /** Problems in tasksConfig.json; the valid parts still apply. */
  configWarnings: string[];
}

const watchers = new Map<string, fs.FSWatcher>();
let debounce: ReturnType<typeof setTimeout> | null = null;

function broadcast() {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('tasks:changed');
}

/** Tell the board when files change on disk: a teammate's edit arriving through a synced folder, or an agent's apply. */
function ensureWatchers(dirs: TaskDirs) {
  // The project root is watched only for tasksConfig.json; the task folders for everything.
  const root = dirs.project ? path.dirname(dirs.project) : null;
  const wanted = new Map<string, boolean>();
  for (const d of [dirs.project, dirs.team]) if (d) wanted.set(d, false);
  if (root && !wanted.has(root)) wanted.set(root, true);
  for (const [dir, watcher] of watchers) {
    if (!wanted.has(dir)) {
      watcher.close();
      watchers.delete(dir);
    }
  }
  for (const [dir, onlyConfig] of wanted) {
    if (watchers.has(dir)) continue;
    try {
      const watcher = fs.watch(dir, (_event, file) => {
        if (onlyConfig && file !== TASKS_CONFIG_FILE) return;
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(broadcast, 300);
      });
      watcher.on('error', () => {
        watcher.close();
        watchers.delete(dir);
      });
      watchers.set(dir, watcher);
    } catch {
      // The folder does not exist yet; it is watched on the next list once it does.
    }
  }
}

export function registerTaskIpc(getDirs: () => TaskDirs) {
  taskService.onProposalsChanged(broadcast);

  ipcMain.handle('tasks:list', async (): Promise<TaskListResponse> => {
    const dirs = getDirs();
    ensureWatchers(dirs);
    return { ...(await taskService.list(dirs)), conflicts: await taskService.listConflicts(dirs), dirs, statuses: getStatuses(), configWarnings: getConfigInfo().warnings };
  });

  ipcMain.handle('tasks:saveConfig', async (_event, raw: unknown) => {
    const dirs = getDirs();
    const list = typeof raw === 'object' && raw !== null && Array.isArray((raw as { statuses?: unknown }).statuses) ? (raw as { statuses: unknown[] }).statuses : null;
    if (!list) return { ok: false, error: 'Invalid statuses.' };
    // The same parser the board uses decides what is valid; nothing it would skip is written.
    const parsed = parseTasksConfig(JSON.stringify({ statuses: list }));
    if (parsed.warnings.length > 0) return { ok: false, error: parsed.warnings[0] };
    const file = getConfigInfo().source ?? defaultConfigFile(dirs);
    if (!file) return { ok: false, error: 'Open a project or set a team tasks folder first.' };
    try {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, `${JSON.stringify({ statuses: parsed.statuses }, null, 2)}\n`, 'utf8');
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not write the file.' };
    }
    getDirs(); // reload the status list from the file just written
    broadcast();
    return { ok: true, path: file };
  });

  ipcMain.handle('tasks:proposals', (): Proposal[] => taskService.listProposals());

  ipcMain.handle('tasks:apply', async (_event, id: unknown, opts: unknown): Promise<ApplyResult> => {
    if (typeof id !== 'string') return { ok: false, error: 'Invalid proposal id.' };
    // Only a literal `true` from the second confirmation counts.
    const confirmDelete = typeof opts === 'object' && opts !== null && (opts as { confirmDelete?: unknown }).confirmDelete === true;
    const result = await taskService.apply(id, { confirmDelete });
    broadcast();
    return result;
  });

  ipcMain.handle('tasks:reject', (_event, id: unknown): boolean => typeof id === 'string' && taskService.reject(id));

  ipcMain.handle('tasks:save', async (_event, raw: unknown) => {
    const parsed = saveRequest.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'Invalid task data.' };
    const result = await taskService.userSave(getDirs(), parsed.data);
    broadcast();
    return result;
  });

  ipcMain.handle('tasks:resolveConflict', async (_event, raw: unknown) => {
    const parsed = resolveRequest.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'Invalid request.' };
    const result = await taskService.resolveConflict(getDirs(), parsed.data);
    broadcast();
    return result;
  });

  ipcMain.handle('tasks:saveReport', async (_event, content: unknown, date: unknown) => {
    const dirs = getDirs();
    if (!dirs.project) return { ok: false, error: 'Open a project to save a report in it.' };
    if (typeof content !== 'string' || content.length > 500_000 || typeof date !== 'string') return { ok: false, error: 'Invalid report.' };
    try {
      return { ok: true, path: await writeReportFile(path.join(path.dirname(dirs.project), 'reports'), date, content) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not save the report.' };
    }
  });

  ipcMain.handle('tasks:importTodos', async () => {
    const dirs = getDirs();
    if (!dirs.project) return { ok: false, error: 'No project is open.' };
    let todos: unknown = [];
    try {
      todos = JSON.parse(await fsp.readFile(path.join(path.dirname(dirs.project), 'todos.json'), 'utf-8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') return { ok: false, error: 'The to-do list could not be read.' };
    }
    await fsp.mkdir(dirs.project, { recursive: true });
    const result = await taskService.importTodos(dirs, todos);
    broadcast();
    return result;
  });

  ipcMain.handle('tasks:delete', async (_event, raw: unknown, confirmDelete: unknown) => {
    const parsed = deleteRequest.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'Invalid request.' };
    const result = await taskService.userDelete(getDirs(), { ...parsed.data, confirmDelete: confirmDelete === true });
    broadcast();
    return result;
  });

  ipcMain.handle('tasks:listArchived', async () => taskService.listArchived(getDirs()));

  ipcMain.handle('tasks:restore', async (_event, raw: unknown) => {
    const parsed = restoreRequest.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'Invalid request.' };
    const result = await taskService.restoreArchived(getDirs(), parsed.data);
    broadcast();
    return result;
  });
}
