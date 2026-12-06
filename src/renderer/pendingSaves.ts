// Registry of "flush my debounced save now" callbacks, keyed by file path.
// Editors that debounce their writes register a flusher while edits are pending;
// the store calls flushPendingSaves() for every tab it is about to close so the
// last edits are written before the editor unmounts and drops its timer.
type Flusher = () => void | Promise<void>;

const flushers = new Map<string, Set<Flusher>>();

/** Register a flusher for `path`. Returns an unregister function. */
export function registerPendingSave(path: string, flush: Flusher): () => void {
  let set = flushers.get(path);
  if (!set) {
    set = new Set();
    flushers.set(path, set);
  }
  set.add(flush);
  return () => {
    const current = flushers.get(path);
    if (!current) return;
    current.delete(flush);
    if (current.size === 0) flushers.delete(path);
  };
}

/**
 * Run the flushers for the given paths. Each flusher is invoked synchronously (before
 * this returns), so it runs before React can unmount the editor that owns it. A failing
 * flusher never blocks the others.
 */
export async function flushPendingSaves(paths: string[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const p of paths) {
    for (const flush of flushers.get(p) ?? []) {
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
