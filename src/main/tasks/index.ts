import * as path from 'node:path';
import { refreshStatuses } from './config';
import { commitFile } from './git-commit';
import { TaskService, type ServiceDeps } from './service';
import type { TaskDirs } from './task-store';

/**
 * The one TaskService of the process. The MCP tools and the app's IPC handlers
 * share it, which is what lets the user see (and apply) what an agent proposed.
 */
const deps: ServiceDeps = {
  trash: async () => {
    throw new Error('Moving to the Trash is not available.');
  },
  commit: commitFile,
  now: () => new Date(),
};

export const taskService = new TaskService(deps);

/** Called once at startup with the Electron-backed implementations. */
export function configureTaskService(overrides: Partial<ServiceDeps>): void {
  Object.assign(deps, overrides);
  if (overrides.store) taskService.restore();
}

/**
 * `<project>/tasks` and the shared team folder (absolute paths only; anything else is ignored).
 * Also reloads `tasksConfig.json` from them: every task operation starts here, so the status list is never stale.
 */
export function resolveTaskDirs(projectPath: string | null | undefined, teamFolder: string | null | undefined): TaskDirs {
  const project = projectPath?.trim() ? path.join(projectPath.trim(), 'tasks') : null;
  const team = teamFolder?.trim() && path.isAbsolute(teamFolder.trim()) ? path.normalize(teamFolder.trim()) : null;
  const dirs = { project, team };
  refreshStatuses(dirs);
  return dirs;
}
