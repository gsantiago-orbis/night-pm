// Registry of "flush my debounced save now" callbacks, keyed by file path.
// Editors that debounce their writes register a flusher for as long as they are mounted;
// the store calls flushPendingSaves() for every tab it is about to close so the
// last edits are written before the editor unmounts and drops its timer.
type Flusher = () => void | Promise<void>;

interface Entry {
  flush: Flusher;
  /** True while this owner holds an edit that has not been written yet. */
  isPending?: (() => boolean) | undefined;
}

const entries = new Map<string, Set<Entry>>();

/** Register a flusher for `path`. Returns an unregister function. */
export function registerPendingSave(path: string, flush: Flusher, isPending?: () => boolean): () => void {
  const entry: Entry = { flush, isPending };
  let set = entries.get(path);
  if (!set) {
    set = new Set();
    entries.set(path, set);
  }
  set.add(entry);
  return () => {
    const current = entries.get(path);
    if (!current) return;
    current.delete(entry);
    if (current.size === 0) entries.delete(path);
  };
}

/** True when any editor of `path` holds an edit that is not yet written (an unsaved tab). */
export function hasPendingSave(path: string): boolean {
  for (const entry of entries.get(path) ?? []) {
    if (entry.isPending?.()) return true;
  }
  return false;
}

/**
 * Run the flushers for the given paths. Each flusher is invoked synchronously (before
 * this returns), so it runs before React can unmount the editor that owns it. A failing
 * flusher never blocks the others.
 */
export async function flushPendingSaves(paths: string[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const p of paths) {
    for (const { flush } of entries.get(p) ?? []) {
      try {
        jobs.push(Promise.resolve(flush()).catch(report));
      } catch (err) {
        report(err);
      }
    }
  }
  await Promise.all(jobs);
}

function report(err: unknown) {
  console.error('Failed to flush pending save:', err);
}
