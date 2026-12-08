import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_STATUSES, TASKS_CONFIG_FILE, parseTasksConfig, type StatusDef } from '../../shared/tasks';
import type { TaskDirs } from './task-store';

/**
 * The board's statuses, read from `tasksConfig.json`. The team folder wins over the
 * project's tasks folder, so everyone who shares a folder sees the same columns.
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

/** Re-read the config for these folders. Cheap (one small file), so callers do it before every operation. */
export function refreshStatuses(dirs: TaskDirs): void {
  for (const dir of [dirs.team, dirs.project]) {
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
