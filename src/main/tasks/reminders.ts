import type { Task } from '../../shared/tasks';
import { parseIdentities } from '../../shared/tasks';
import { describeReminders, dueReminders, pruneSeen } from '../../shared/reminders';

export interface ReminderDeps {
  listTasks: () => Promise<Task[]>;
  settings: () => { myName: string; enabled: boolean; hour: number };
  notify: (title: string, body: string) => void;
  loadSeen: () => string[];
  saveSeen: (seen: string[]) => void;
  now: () => Date;
}

/**
 * Checks the board for reminders that are due and shows each once. Holds no timer of its own:
 * the app calls `check()` every minute and after the board changes.
 */
export function createReminderChecker(deps: ReminderDeps) {
  let seen: Set<string> | null = null;
  let running = false;

  return {
    async check(): Promise<number> {
      if (running) return 0;
      running = true;
      try {
        const { myName, enabled, hour } = deps.settings();
        const identities = parseIdentities(myName);
        if (!enabled || identities.length === 0) return 0;
        seen ??= new Set(deps.loadSeen());
        const now = deps.now();
        const due = dueReminders(await deps.listTasks(), now, { identities, hour, seen });
        const message = describeReminders(due);
        if (!message) return 0;
        // Record before showing: a notification failure must not turn into a repeat every minute.
        for (const r of due) seen.add(r.token);
        deps.saveSeen(pruneSeen(seen, now));
        deps.notify(message.title, message.body);
        return due.length;
      } finally {
        running = false;
      }
    },
  };
}
