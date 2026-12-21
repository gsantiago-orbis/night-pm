import { describeNewInboxItems, type InboxItem } from '../../shared/inbox';

/**
 * Desktop notifications for inbox items: a mention or assignment that arrives through the synced folder while
 * FalconPM is in the background must not wait for someone to open the board.
 *
 * What was already announced is kept per device (`inbox-seen.json` in the app's data folder, never in a synced
 * one). The first time an inbox folder is seen (first run, a project opened for the first time, a new team
 * folder) everything already in it counts as seen, so nothing old is replayed. Items that arrive together share
 * one notification.
 */
export interface SeenState {
  roots: string[];
  ids: string[];
}

export interface NotifierDeps {
  /** The user's inboxes, one entry per folder; null while that cannot be known yet (no name set, no folder open). */
  list: () => Promise<Array<{ root: string; items: InboxItem[] }> | null>;
  load: () => SeenState | null;
  save: (state: SeenState) => void;
  notify: (title: string, body: string) => void;
  /** True while the app window is in front of the user (then the badge is enough). */
  focused: () => boolean;
}

const KEEP = 5000;

export function createInboxNotifier(deps: NotifierDeps) {
  const stored = deps.load();
  const roots = new Set(stored?.roots ?? []);
  const seen = new Set(stored?.ids ?? []);
  let running: Promise<void> | null = null;

  async function run() {
    const boxes = await deps.list();
    if (!boxes) return;
    const fresh: InboxItem[] = [];
    let changed = false;
    for (const { root, items } of boxes) {
      if (!roots.has(root)) {
        roots.add(root);
        for (const i of items) seen.add(i.id);
        changed = true;
        continue;
      }
      for (const i of items) {
        if (seen.has(i.id)) continue;
        seen.add(i.id);
        changed = true;
        if (!i.read && !i.archived) fresh.push(i);
      }
    }
    if (changed) deps.save({ roots: [...roots], ids: [...seen].slice(-KEEP) });
    if (fresh.length === 0 || deps.focused()) return;
    const { title, body } = describeNewInboxItems(fresh);
    deps.notify(title, body);
  }

  return {
    /** Look for new items now. A call that arrives while one is running shares it. */
    check(): Promise<void> {
      if (running) return running;
      running = run().catch(() => undefined).finally(() => { running = null; });
      return running;
    },
  };
}
