/**
 * Task model shared by the main process (files, MCP tools) and the renderer (board).
 * Pure data and pure functions only: no Node or DOM APIs.
 */

export const TASK_STATUSES = ['todo', 'doing', 'blocked', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = { todo: 'To do', doing: 'In progress', blocked: 'Blocked', done: 'Done' };

/** `project` = `<project>/tasks`, `team` = the shared folder from settings (for example a synced SharePoint library). */
export type TaskScope = 'project' | 'team';

export interface TaskLink {
  url: string;
  title?: string;
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  /** Free text: a name, handle or e-mail. Empty means unassigned. */
  assignee: string;
  /** `YYYY-MM-DD` (or a full ISO date-time), or ''. */
  due: string;
  priority: TaskPriority | '';
  tags: string[];
  links: TaskLink[];
  created: string;
  updated: string;
  /** Markdown after the front matter. */
  body: string;
  /** File name inside the task folder, for example `write-spec-1a2b3c4d.md`. */
  file: string;
  scope: TaskScope;
  /** Front-matter keys this app does not know. They are written back untouched. */
  extra: Record<string, unknown>;
  /** Fingerprint of the file as read. A save sends it back so an edit made elsewhere in the meantime is never overwritten. */
  hash: string;
}

/** A file in a task folder that could not be read as a task. It is never overwritten. */
export interface TaskProblem {
  file: string;
  scope: TaskScope;
  error: string;
}

export interface TaskChange {
  field: string;
  from: string;
  to: string;
}

export type ProposalKind = 'create' | 'update' | 'delete';

/** A change an agent asked for. Nothing is written until the user applies it in the app. */
export interface Proposal {
  id: string;
  kind: ProposalKind;
  scope: TaskScope;
  taskId: string | null;
  file: string;
  title: string;
  summary: string;
  changes: TaskChange[];
  proposedBy: string;
  createdAt: string;
  expiresAt: string;
}

export type CommitOutcome =
  | { status: 'committed'; sha: string }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string };

export interface ApplyResult {
  ok: boolean;
  error?: string;
  taskId?: string;
  commit?: CommitOutcome;
}

export const UNASSIGNED = 'Unassigned';

const STATUS_RANK: Record<TaskStatus, number> = { blocked: 0, doing: 1, todo: 2, done: 3 };
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2, '': 3 };

/** Blocked first, then in progress, then to do; earliest due date first; higher priority first; title last. */
export function compareTasks(a: Task, b: Task): number {
  return (
    STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
    (a.due || '9999').localeCompare(b.due || '9999') ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    a.title.localeCompare(b.title)
  );
}

/** `Ana` and ` ana ` are the same person. */
export const memberKey = (assignee: string) => assignee.trim().toLowerCase();

export interface MemberColumn {
  /** Display name (first spelling seen) or UNASSIGNED. */
  assignee: string;
  tasks: Task[];
}

/**
 * Tasks per team member, alphabetical with Unassigned last. Members with no
 * matching task are left out, so the board only shows people who have work.
 */
export function groupByAssignee(tasks: Task[], opts: { includeDone?: boolean } = {}): MemberColumn[] {
  const columns = new Map<string, MemberColumn>();
  for (const task of tasks) {
    if (!opts.includeDone && task.status === 'done') continue;
    const key = memberKey(task.assignee);
    const column = columns.get(key) ?? { assignee: key ? task.assignee.trim() : UNASSIGNED, tasks: [] };
    column.tasks.push(task);
    columns.set(key, column);
  }
  return [...columns.entries()]
    .sort(([ka, a], [kb, b]) => (ka === '' ? 1 : kb === '' ? -1 : a.assignee.localeCompare(b.assignee, undefined, { sensitivity: 'base' })))
    .map(([, column]) => ({ ...column, tasks: column.tasks.sort(compareTasks) }));
}

export function groupByStatus(tasks: Task[]): Record<TaskStatus, Task[]> {
  const out: Record<TaskStatus, Task[]> = { todo: [], doing: [], blocked: [], done: [] };
  for (const task of tasks) out[task.status].push(task);
  for (const status of TASK_STATUSES) out[status].sort(compareTasks);
  return out;
}

/** True when the task is not done and its due date is before `today` (`YYYY-MM-DD`). */
export function isOverdue(task: Task, today: string): boolean {
  return task.status !== 'done' && task.due !== '' && task.due.slice(0, 10) < today;
}
