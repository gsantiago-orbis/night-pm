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

/** The spelling to show for one person: the most common one, then one that starts with a capital, then alphabetical. */
function pickSpelling(counts: Map<string, number>): string {
  return [...counts.entries()].sort(([a, na], [b, nb]) => {
    const cap = (x: string) => (/^\p{Lu}/u.test(x) ? 1 : 0);
    return nb - na || cap(b) - cap(a) || a.localeCompare(b);
  })[0][0];
}

/**
 * Tasks per team member, alphabetical with Unassigned last. Members with no
 * matching task are left out, so the board only shows people who have work.
 * `Ana`, `ana` and ` Ana ` are one person, shown under their most common spelling.
 */
export function groupByAssignee(tasks: Task[], opts: { includeDone?: boolean } = {}): MemberColumn[] {
  const people = new Map<string, { spellings: Map<string, number>; tasks: Task[] }>();
  for (const task of tasks) {
    if (!opts.includeDone && task.status === 'done') continue;
    const key = memberKey(task.assignee);
    const person = people.get(key) ?? { spellings: new Map<string, number>(), tasks: [] };
    const spelling = task.assignee.trim();
    person.spellings.set(spelling, (person.spellings.get(spelling) ?? 0) + 1);
    person.tasks.push(task);
    people.set(key, person);
  }
  return [...people.entries()]
    .map(([key, person]) => ({ key, assignee: key ? pickSpelling(person.spellings) : UNASSIGNED, tasks: person.tasks.sort(compareTasks) }))
    .sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.assignee.localeCompare(b.assignee, undefined, { sensitivity: 'base' })))
    .map(({ assignee, tasks: columnTasks }) => ({ assignee, tasks: columnTasks }));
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

export interface TaskFilter {
  scope?: TaskScope | 'all';
  /** A member name, or UNASSIGNED. Empty or undefined means everyone. */
  assignee?: string;
  query?: string;
  showDone?: boolean;
}

/** Board filter: scope, member, free-text search over title, notes, tags, assignee and link text, and whether finished work shows. */
export function filterTasks(tasks: Task[], filter: TaskFilter): Task[] {
  const query = (filter.query ?? '').trim().toLowerCase();
  const who = filter.assignee ? (filter.assignee === UNASSIGNED ? '' : memberKey(filter.assignee)) : undefined;
  return tasks.filter((t) => {
    if (!filter.showDone && t.status === 'done') return false;
    if (filter.scope && filter.scope !== 'all' && t.scope !== filter.scope) return false;
    if (who !== undefined && memberKey(t.assignee) !== who) return false;
    if (!query) return true;
    const haystack = [t.title, t.body, t.assignee, ...t.tags, ...t.links.flatMap((l) => [l.title ?? '', l.url])].join('\n').toLowerCase();
    return haystack.includes(query);
  });
}

/** `Ana Lopez` -> `AL`, `ana` -> `A`, an e-mail uses the part before the @. */
export function initials(name: string): string {
  const base = name.trim().split('@')[0].replace(/[._-]+/g, ' ').trim();
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? [words[0][0]] : [words[0][0], words[words.length - 1][0]];
  return letters.join('').toUpperCase();
}

/** The host of a link, for a compact label: `https://www.contoso.sharepoint.com/x` -> `contoso.sharepoint.com`. */
export function linkLabel(link: TaskLink): string {
  if (link.title?.trim()) return link.title.trim();
  try {
    const url = new URL(link.url);
    return url.protocol === 'mailto:' ? url.pathname : url.hostname.replace(/^www\./, '');
  } catch {
    return link.url;
  }
}
