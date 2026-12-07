import type { Task } from './tasks';

/**
 * A standup draws on both of the places work is written down:
 * - to-dos (`todos.json`): quick, short thoughts, listed by title only;
 * - tasks (one markdown file each): richer, so each line carries who, when and how far along.
 * A to-do that was already imported as a task (same id) is counted once, as the task.
 */

interface TodoRow {
  id?: unknown;
  title?: unknown;
  status?: unknown;
  dueDate?: unknown;
  updatedOn?: unknown;
}

export interface StandupSections {
  done: string[];
  inProgress: string[];
  blocked: string[];
  comingUp: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function taskLine(task: Task, extra: string[] = []): string {
  const bits = [task.assignee, task.due ? `due ${task.due.slice(0, 10)}` : '', task.priority ? `${task.priority} priority` : '', ...extra].filter(Boolean);
  return bits.length ? `**${task.title}** (${bits.join(' · ')})` : `**${task.title}**`;
}

export function buildStandupSections(todos: TodoRow[], tasks: Task[], startStr: string, endStr: string, today: string): StandupSections {
  const taskIds = new Set(tasks.map((t) => t.id));
  const quick = todos.filter((t) => !taskIds.has(String(t.id ?? '')));
  const inRange = (stamp: string) => stamp !== '' && stamp.slice(0, 10) >= startStr && stamp <= `${endStr}T23:59:59`;
  const horizon = new Date(new Date(`${endStr}T00:00:00Z`).getTime() + 7 * DAY_MS).toISOString().slice(0, 10);
  const overdue = (t: Task) => t.due !== '' && t.due.slice(0, 10) < today;

  const open = tasks.filter((t) => t.status !== 'done');
  const progress = new Map<string, string>();
  for (const t of tasks) {
    // Subtask progress, so a parent reads "2 of 3 subtasks done".
    const kids = tasks.filter((k) => k.parent === t.id);
    if (kids.length) progress.set(t.id, `${kids.filter((k) => k.status === 'done').length} of ${kids.length} subtasks done`);
  }
  const line = (t: Task) => taskLine(t, [progress.get(t.id) ?? '', overdue(t) && t.status !== 'done' ? 'overdue' : '']);

  const done = [
    ...tasks.filter((t) => t.status === 'done' && inRange(t.completed || t.updated)).map(line),
    ...quick.filter((t) => t.status === 'done' && inRange(String(t.updatedOn ?? ''))).map((t) => String(t.title)),
  ];
  const inProgress = [
    ...open.filter((t) => t.status === 'doing').map(line),
    ...quick.filter((t) => t.status === 'created').map((t) => `${t.title}${t.dueDate ? ` (due: ${t.dueDate})` : ''}`),
  ];
  const blocked = [
    ...open.filter((t) => t.status === 'blocked').map(line),
    ...quick.filter((t) => t.status === 'blocked').map((t) => String(t.title)),
  ];
  // Tasks not started yet but due within a week (or already late), so a team that has not moved anything
  // to "In progress" still sees what is about to matter.
  const comingUp = open
    .filter((t) => t.status === 'todo' && t.due !== '' && t.due.slice(0, 10) <= horizon)
    .sort((a, b) => a.due.localeCompare(b.due))
    .map(line);

  return { done, inProgress, blocked, comingUp };
}
