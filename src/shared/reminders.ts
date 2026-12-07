import { isMine, localDate, localDateTime, type Task } from './tasks';

export type ReminderKind = 'remind' | 'due-today' | 'overdue';

export interface Reminder {
  kind: ReminderKind;
  task: Task;
  /** Fires at most once per token; stored in the state file. */
  token: string;
}

export interface ReminderOptions {
  identities: string[];
  /** Local hour (0-23) from which due-today and overdue reminders may fire. */
  hour: number;
  /** Tokens already shown. */
  seen: ReadonlySet<string>;
}

/**
 * Which reminders are due right now. Only the user's own open tasks count.
 * - `remind`: the task's own reminder time has passed (any time of day).
 * - `due-today` / `overdue`: from the configured hour, once per day per task.
 * A reminder whose time passed long ago while the app was closed still fires once (as part of
 * the next check), because a missed reminder is worse than a late one.
 */
export function dueReminders(tasks: Task[], now: Date, opts: ReminderOptions): Reminder[] {
  const today = localDate(now);
  const stamp = localDateTime(now);
  const out: Reminder[] = [];
  for (const task of tasks) {
    if (task.status === 'done' || !isMine(task, opts.identities)) continue;
    const key = `${task.scope}:${task.id}`;
    const add = (kind: ReminderKind, token: string) => {
      if (!opts.seen.has(token)) out.push({ kind, task, token });
    };
    if (task.remind && task.remind <= stamp) add('remind', `remind:${key}:${task.remind}`);
    if (now.getHours() >= opts.hour && task.due) {
      if (task.due === today) add('due-today', `due-today:${key}:${today}`);
      else if (task.due < today) add('overdue', `overdue:${key}:${today}`);
    }
  }
  return out;
}

/** Notification text for a batch; many reminders collapse into one digest so a restart never spams. */
export function describeReminders(list: Reminder[]): { title: string; body: string } | null {
  if (list.length === 0) return null;
  const label = (r: Reminder) =>
    r.kind === 'overdue' ? `Overdue: ${r.task.title}` : r.kind === 'due-today' ? `Due today: ${r.task.title}` : `Reminder: ${r.task.title}`;
  if (list.length === 1) return { title: label(list[0]), body: list[0].task.assignee ? `Assigned to ${list[0].task.assignee}` : '' };
  const overdue = list.filter((r) => r.kind === 'overdue').length;
  const today = list.filter((r) => r.kind === 'due-today').length;
  const parts = [overdue && `${overdue} overdue`, today && `${today} due today`, list.length - overdue - today && `${list.length - overdue - today} reminders`].filter(Boolean);
  return { title: `${list.length} tasks need attention`, body: `${parts.join(', ')}. ${list.slice(0, 3).map((r) => r.task.title).join('; ')}${list.length > 3 ? '…' : ''}` };
}

/** Drop state tokens for days long gone so the file stays small. Tokens end in a date or a remind time. */
export function pruneSeen(seen: Iterable<string>, now: Date, keepDays = 14): string[] {
  const cutoff = localDate(new Date(now.getTime() - keepDays * 86_400_000));
  return [...seen].filter((token) => {
    const m = /(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2})?$/.exec(token);
    return !m || m[1] >= cutoff;
  });
}
