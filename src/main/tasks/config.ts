import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_STATUSES, TASKS_CONFIG_FILE, parseTasksConfig, type StatusDef } from '../../shared/tasks';
import type { TaskDirs } from './task-store';

/**
 * The board's statuses, read from `tasksConfig.json`. It sits in the root of the project
 * (next to `project.fpm`, not inside `tasks/`) or in the shared team folder. The team folder wins over the
 * project, so everyone who shares a folder sees the same columns.
 * Held in one place because the file parser, the validators and the MCP tools all need the same list.
 */
let active: { statuses: StatusDef[]; warnings: string[]; source: string | null } = {
  statuses: DEFAULT_STATUSES.map((s) => ({ ...s })),
  warnings: [],
  source: null,
};

export function getStatuses(): StatusDef[] {
  return active.statuses;
}

export function getStatusIds(): string[] {
  return active.statuses.map((s) => s.id);
}

export function getConfigInfo(): { source: string | null; warnings: string[] } {
  return { source: active.source, warnings: active.warnings };
}

/** The project root: the parent of `<project>/tasks`. */
function projectRoot(dirs: TaskDirs): string | null {
  return dirs.project ? path.dirname(dirs.project) : null;
}

/** Where a new config file is written when none exists yet: the team folder, else the project root. */
export function defaultConfigFile(dirs: TaskDirs): string | null {
  const dir = dirs.team ?? projectRoot(dirs);
  return dir ? path.join(dir, TASKS_CONFIG_FILE) : null;
}

function configDirFor(dirs: TaskDirs): string | null {
  return projectRoot(dirs);
}

/** Re-read the config for these folders. Cheap (one small file), so callers do it before every operation. */
export function refreshStatuses(dirs: TaskDirs): void {
  for (const dir of [dirs.team, configDirFor(dirs)]) {
    if (!dir) continue;
    const file = path.join(dir, TASKS_CONFIG_FILE);
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    active = { ...parseTasksConfig(text), source: file };
    return;
  }
  active = { statuses: DEFAULT_STATUSES.map((s) => ({ ...s })), warnings: [], source: null };
}
