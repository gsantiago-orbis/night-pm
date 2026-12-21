/**
 * Task model shared by the main process (files, MCP tools) and the renderer (board).
 * Pure data and pure functions only: no Node or DOM APIs.
 */

/** A board status. `todo` and `done` always exist; any other id is a custom status from tasksConfig.json. */
export type TaskStatus = string;

export interface StatusDef {
  id: TaskStatus;
  label: string;
  /** `#rrggbb`. Absent means the theme colour for the built-in status. */
  color?: string;
}

export const DEFAULT_STATUSES: readonly StatusDef[] = [
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'done', label: 'Done' },
];

/** Ids of the built-in statuses. Prefer the configured list (`StatusDef[]`) wherever one is available. */
export const TASK_STATUSES: readonly string[] = DEFAULT_STATUSES.map((s) => s.id);

export const STATUS_LABELS: Record<string, string> = Object.fromEntries(DEFAULT_STATUSES.map((s) => [s.id, s.label]));

export const TASKS_CONFIG_FILE = 'tasksConfig.json';

const COLOR_NAMES: Record<string, string> = {
  gray: '#6b7280', grey: '#6b7280', blue: '#3b82f6', green: '#10b981', red: '#ef4444', yellow: '#f59e0b',
  orange: '#f97316', purple: '#a855f7', pink: '#ec4899', teal: '#14b8a6', cyan: '#06b6d4', indigo: '#6366f1',
};

/** `#rgb`, `#rrggbb` or a name from the small palette above, as `#rrggbb`; anything else is undefined. */
export function parseStatusColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return COLOR_NAMES[v];
}

export const STATUS_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,19}$/;

export interface TasksConfigResult {
  statuses: StatusDef[];
  /** Problems found in the file. The valid parts still apply. */
  warnings: string[];
}

/**
 * Read the text of tasksConfig.json: `{ "statuses": [{ "id": "review", "label": "In review", "color": "#a855f7" }] }`.
 * Never throws. A bad entry is skipped with a warning; a bad file gives the defaults.
 * `todo` (first) and `done` (last) are added if missing, because new tasks start in `todo` and finishing a task means `done`.
 */
export function parseTasksConfig(text: string | null): TasksConfigResult {
  const defaults = (warnings: string[]): TasksConfigResult => ({ statuses: DEFAULT_STATUSES.map((s) => ({ ...s })), warnings });
  if (text === null) return defaults([]);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return defaults([`${TASKS_CONFIG_FILE} is not valid JSON (${err instanceof Error ? err.message : 'parse error'}). Using the default statuses.`]);
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return defaults([`${TASKS_CONFIG_FILE} must be a JSON object. Using the default statuses.`]);
  const raw = (data as { statuses?: unknown }).statuses;
  if (raw === undefined) return defaults([]);
  if (!Array.isArray(raw)) return defaults(['"statuses" must be a list. Using the default statuses.']);
  const warnings: string[] = [];
  const out: StatusDef[] = [];
  raw.slice(0, 20).forEach((entry, i) => {
    const e = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : null;
    const id = typeof e?.id === 'string' ? e.id.trim().toLowerCase() : '';
    if (!STATUS_ID_PATTERN.test(id)) { warnings.push(`statuses[${i}]: "id" must be 1 to 20 characters: a-z, 0-9 and "-". Skipped.`); return; }
    if (out.some((s) => s.id === id)) { warnings.push(`statuses[${i}]: duplicate id "${id}". Skipped.`); return; }
    const builtin = DEFAULT_STATUSES.find((s) => s.id === id);
    const label = typeof e?.label === 'string' && e.label.trim() ? e.label.trim().slice(0, 40) : builtin?.label ?? id;
    const color = e?.color === undefined ? undefined : parseStatusColor(e.color);
    if (e?.color !== undefined && !color) warnings.push(`statuses[${i}] ("${id}"): colour "${String(e.color)}" is not a hex colour or a known name. Using the default colour.`);
    out.push({ id, label, ...(color ? { color } : {}) });
  });
  if (raw.length > 20) warnings.push('Only the first 20 statuses are used.');
  if (!out.some((s) => s.id === 'todo')) out.unshift({ ...DEFAULT_STATUSES[0] });
  if (!out.some((s) => s.id === 'done')) out.push({ ...DEFAULT_STATUSES[3] });
  return { statuses: out, warnings };
}

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_REPEATS = ['daily', 'weekdays', 'weekly', 'monthly'] as const;
export type TaskRepeat = (typeof TASK_REPEATS)[number];

export interface TaskComment {
  at: string;
  by: string;
  text: string;
}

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
  /** The person who created the task (a name, like assignee). Defaults to "My name" from Settings, never to an agent. Empty for tasks made before this field existed. */
  createdBy: string;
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
  /** When to be reminded, local time `YYYY-MM-DDTHH:MM`, or ''. Independent of the due date. */
  remind: string;
  /** Id of the task this is a subtask of, or ''. */
  parent: string;
  /** Ids of tasks that must be done first. */
  blockedBy: string[];
  /** When a repeating task is finished, the next one is created. */
  repeat: TaskRepeat | '';
  /** Manual position within a column (lower is higher up). null = ordered by due date and priority. */
  rank: number | null;
  /** When the task was marked done, or ''. */
  completed: string;
  comments: TaskComment[];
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
  /** Set on proposals made together by one bulk call, so the app can show and apply them as a group. */
  batch?: string;
}

/** What became of a proposal, so the agent that made it can learn from the answer. */
export interface ProposalOutcome {
  id: string;
  kind: ProposalKind;
  title: string;
  proposedBy: string;
  outcome: 'applied' | 'rejected' | 'expired' | 'stale';
  /** Why it was not applied, when known. */
  reason?: string;
  at: string;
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
  /** Set when finishing a repeating task created its next occurrence. */
  next?: { title: string; due: string };
}

export const UNASSIGNED = 'Unassigned';

const STATUS_RANK: Record<string, number> = { blocked: 0, doing: 1, todo: 2, done: 3 };
const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2, '': 3 };

/**
 * Cards the user has placed by hand (they have a rank) come first, in that order. The rest follow:
 * blocked first, then in progress, then to do; earliest due date first; higher priority first; title last.
 */
export function compareTasks(a: Task, b: Task): number {
  if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
  if ((a.rank === null) !== (b.rank === null)) return a.rank === null ? 1 : -1;
  return (
    (STATUS_RANK[a.status] ?? 2) - (STATUS_RANK[b.status] ?? 2) ||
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

export function groupByStatus(tasks: Task[], statuses: readonly StatusDef[] = DEFAULT_STATUSES): Record<TaskStatus, Task[]> {
  const out: Record<TaskStatus, Task[]> = Object.fromEntries(statuses.map((s) => [s.id, [] as Task[]]));
  // A task whose status is not on the board (the config changed) shows in To do rather than vanishing.
  for (const task of tasks) (out[task.status] ?? out.todo).push(task);
  for (const status of statuses) out[status.id].sort(compareTasks);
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
  /** When set, only tasks assigned to one of these identities (see parseIdentities). */
  mine?: string[];
}

/** Board filter: scope, member, free-text search over title, notes, tags, assignee and link text, and whether finished work shows. */
export function filterTasks(tasks: Task[], filter: TaskFilter): Task[] {
  const query = (filter.query ?? '').trim().toLowerCase();
  const who = filter.assignee ? (filter.assignee === UNASSIGNED ? '' : memberKey(filter.assignee)) : undefined;
  return tasks.filter((t) => {
    if (!filter.showDone && t.status === 'done') return false;
    if (filter.scope && filter.scope !== 'all' && t.scope !== filter.scope) return false;
    if (who !== undefined && memberKey(t.assignee) !== who) return false;
    if (filter.mine && !isMine(t, filter.mine)) return false;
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

/** A complete task with sensible defaults; override what you need. The one place a Task is built from scratch. */
export function blankTask(over: Partial<Task> = {}): Task {
  return {
    id: '', title: '', status: 'todo', assignee: '', createdBy: '', due: '', priority: '', tags: [], links: [], created: '', updated: '', body: '',
    file: '', scope: 'project', remind: '', parent: '', blockedBy: [], repeat: '', rank: null, completed: '', comments: [],
    extra: {}, hash: '', ...over,
  };
}

// ── who "I" am ────────────────────────────────────────────

/** `Ana Lopez, ana.lopez@contoso.com` -> two names this person goes by. */
export function parseIdentities(me: string): string[] {
  return [...new Set(me.split(/[,;\n]/).map(memberKey).filter(Boolean))];
}

/** True when the task is assigned to one of the identities (case-insensitive; an e-mail also matches its local part). */
export function isMine(task: Task, identities: string[]): boolean {
  const key = memberKey(task.assignee);
  if (!key || identities.length === 0) return false;
  const local = (value: string) => value.split('@')[0];
  return identities.some((id) => id === key || local(id) === key || id === local(key) || (id.includes('@') && key.includes('@') && id === key));
}

// ── dates ─────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
/** `YYYY-MM-DD` of a date in local time. */
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** `YYYY-MM-DDTHH:MM` of a date in local time. */
export const localDateTime = (d: Date) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function parseLocal(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The next due date for a repeating task, always after `from`'s date and never
 * in the past relative to `today`, so finishing a task weeks late does not
 * create a backlog of already-overdue copies.
 */
export function nextDue(due: string, repeat: TaskRepeat, today: string): string {
  const start = parseLocal(due) ?? parseLocal(today) ?? new Date();
  const floor = parseLocal(today) ?? start;
  const next = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const step = () => {
    if (repeat === 'daily') next.setDate(next.getDate() + 1);
    else if (repeat === 'weekly') next.setDate(next.getDate() + 7);
    else if (repeat === 'weekdays') {
      do next.setDate(next.getDate() + 1); while (next.getDay() === 0 || next.getDay() === 6);
    } else {
      // Monthly keeps the day of month, clamped to the end of shorter months.
      const day = start.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth() + 1);
      next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()));
    }
  };
  step();
  for (let guard = 0; guard < 4000 && localDate(next) < localDate(floor); guard++) step();
  return localDate(next);
}

/** Move a reminder by the same number of days the due date moved. */
export function shiftRemind(remind: string, oldDue: string, newDue: string): string {
  const r = parseLocal(remind);
  const a = parseLocal(oldDue);
  const b = parseLocal(newDue);
  if (!r || !a || !b) return '';
  const days = Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
  r.setDate(r.getDate() + days);
  return localDateTime(r);
}

// ── relations ─────────────────────────────────────────────

/** Subtask progress of a parent: how many of its children are done. */
export function subtaskProgress(parent: Task, all: Task[]): { done: number; total: number } {
  const children = all.filter((t) => t.parent === parent.id && t.scope === parent.scope);
  return { done: children.filter((t) => t.status === 'done').length, total: children.length };
}

/** The tasks this one is still waiting for (dependencies that are not done). */
export function openDependencies(task: Task, all: Task[]): Task[] {
  return task.blockedBy.map((id) => all.find((t) => t.id === id)).filter((t): t is Task => !!t && t.status !== 'done');
}

/**
 * A message when giving `id` these `blockedBy` ids (and `parent`) would create a loop
 * (A waits for B waits for A, or a task as its own ancestor); otherwise null.
 */
export function relationProblem(all: Task[], id: string, blockedBy: string[], parent: string): string | null {
  if (blockedBy.includes(id)) return 'A task cannot depend on itself.';
  if (parent === id) return 'A task cannot be its own parent.';
  const byId = new Map(all.map((t) => [t.id, t]));
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (byId.get(from)?.blockedBy ?? []).some((next) => reaches(next, target, seen));
  };
  for (const dep of blockedBy) if (reaches(dep, id)) return `That would make a loop: "${byId.get(dep)?.title ?? dep}" already waits for this task.`;
  let up = parent;
  for (let hops = 0; up && hops < 200; hops++) {
    if (up === id) return 'That would make a task its own ancestor.';
    up = byId.get(up)?.parent ?? '';
  }
  return null;
}

const RANK_STEP = 1000;

/**
 * Which tasks need a new rank so that `movedId` ends up just before `beforeId` (or last when null)
 * in a column shown in `column` order. Usually that is one task, ranked between its neighbours;
 * only when a neighbour has never been ranked does the whole column get numbered, so a drag
 * does not rewrite files for no reason.
 */
export function planReorder(column: Task[], movedId: string, beforeId: string | null): Array<{ id: string; rank: number }> {
  const moved = column.find((t) => t.id === movedId);
  if (!moved || beforeId === movedId) return [];
  const rest = column.filter((t) => t.id !== movedId);
  const at = beforeId === null ? rest.length : rest.findIndex((t) => t.id === beforeId);
  if (at < 0) return [];
  const order = [...rest.slice(0, at), moved, ...rest.slice(at)];
  if (order.every((t, i) => t.id === column[i]?.id)) return [];
  const prev = order[at - 1];
  const next = order[at + 1];
  const prevRank = prev?.rank ?? null;
  const nextRank = next?.rank ?? null;
  if ((!prev || prevRank !== null) && (!next || nextRank !== null)) {
    if (prevRank !== null && nextRank !== null && nextRank - prevRank > 1e-6) return [{ id: movedId, rank: (prevRank + nextRank) / 2 }];
    if (prevRank !== null && !next) return [{ id: movedId, rank: prevRank + RANK_STEP }];
    if (nextRank !== null && !prev) return [{ id: movedId, rank: nextRank - RANK_STEP }];
    if (!prev && !next) return [];
  }
  return order.map((t, i) => ({ id: t.id, rank: (i + 1) * RANK_STEP })).filter((r) => column.find((t) => t.id === r.id)?.rank !== r.rank);
}
