import { TASK_STATUSES, type Task } from './tasks';

/** Sorting for the list view, and the month grid for the calendar view. Pure, so both are easy to test. */

export type SortKey = 'title' | 'status' | 'assignee' | 'due' | 'priority';
export type SortDir = 'asc' | 'desc';

const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

function compareBy(a: Task, b: Task, key: SortKey): number {
  switch (key) {
    case 'title':
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    case 'assignee':
      return a.assignee.localeCompare(b.assignee, undefined, { sensitivity: 'base' });
    case 'status':
      return TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status);
    case 'priority':
      return (PRIORITY_ORDER[a.priority] ?? 3) - (PRIORITY_ORDER[b.priority] ?? 3);
    case 'due':
      return a.due.localeCompare(b.due);
  }
}

/**
 * A new sorted copy. Whatever the direction, a missing value (no due date, no assignee, no priority) sorts
 * last, and ties keep their title order, so the list does not jump around between clicks.
 */
export function sortTasks(tasks: readonly Task[], key: SortKey, dir: SortDir): Task[] {
  const empty = (t: Task) => (key === 'due' ? t.due === '' : key === 'assignee' ? t.assignee === '' : key === 'priority' ? t.priority === '' : false);
  const sign = dir === 'asc' ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const ea = empty(a);
    const eb = empty(b);
    if (ea !== eb) return ea ? 1 : -1;
    return sign * compareBy(a, b, key) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
  });
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export interface MonthDay {
  /** `YYYY-MM-DD`. */
  date: string;
  inMonth: boolean;
}

/** Whole weeks (Monday first) covering a month: 5 or 6 rows of 7 days. `month` is 1-12. */
export function monthGrid(year: number, month: number): MonthDay[][] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7; // Monday = 0
  const start = new Date(Date.UTC(year, month - 1, 1 - offset));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  const rows: MonthDay[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row: MonthDay[] = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getTime() + (w * 7 + d) * 86_400_000);
      row.push({ date: iso(day), inMonth: day.getUTCMonth() === month - 1 });
    }
    rows.push(row);
  }
  return rows;
}

/** Tasks by their due day (`YYYY-MM-DD`), in title order. Tasks with no due date are not in the map. */
export function tasksByDueDay(tasks: readonly Task[]): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const task of [...tasks].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))) {
    if (!task.due) continue;
    const day = task.due.slice(0, 10);
    map.set(day, [...(map.get(day) ?? []), task]);
  }
  return map;
}
