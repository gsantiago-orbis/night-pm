/**
 * Roots: the folders the app scans for projects. There can be several, on different drives or
 * syncs (a team SharePoint library and a local personal folder, say). Pure helpers, shared by the
 * main process (settings, project listing, MCP tools) and the renderer (sidebar, aggregate views).
 */

const normalize = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');

/**
 * The roots a settings file means. `rootPaths` wins when the key is present, even if empty
 * (the user removed every root). A file from before multiple roots has only `lastProjectPath`,
 * which becomes the one root. Non-strings, blanks and duplicates (ignoring a trailing slash) are dropped.
 */
export function normalizeRoots(rootPaths: unknown, legacyLastProjectPath?: unknown): string[] {
  const raw: unknown[] = Array.isArray(rootPaths)
    ? rootPaths
    : rootPaths === undefined && typeof legacyLastProjectPath === 'string' && legacyLastProjectPath
      ? [legacyLastProjectPath]
      : [];
  const seen = new Set<string>();
  const roots: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string' || !entry.trim()) continue;
    const key = normalize(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(entry);
  }
  return roots;
}

/** `roots` with `dir` added at the end, unless it is already there. */
export function addRoot(roots: readonly string[], dir: string): string[] {
  return normalizeRoots([...roots, dir]);
}

/** `roots` without `dir`. */
export function removeRoot(roots: readonly string[], dir: string): string[] {
  const key = normalize(dir);
  return roots.filter((r) => normalize(r) !== key);
}

/** Whether two paths are the same folder, ignoring a trailing slash and the direction of the separators. */
export function samePath(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}

/** A primitive that stands for a list of roots, for hooks that compare their request with `===`. */
export function rootsKey(roots: readonly string[]): string {
  return roots.join('\n');
}

export function rootsFromKey(key: string): string[] {
  return key ? key.split('\n') : [];
}

/**
 * The root that contains `target`, or null. When roots nest (one inside another) the innermost
 * wins. A root contains only whole path segments: `/a/team` does not contain `/a/team-two/x`.
 */
export function rootFor(roots: readonly string[], target: string): string | null {
  const full = normalize(target);
  let best: string | null = null;
  for (const root of roots) {
    const base = normalize(root);
    if ((full === base || full.startsWith(`${base}/`)) && (best === null || base.length > normalize(best).length)) {
      best = root;
    }
  }
  return best;
}

/** `target` relative to the root that contains it, or `target` unchanged when no root does. */
export function relativeToRoots(roots: readonly string[], target: string): string {
  const root = rootFor(roots, target);
  if (root === null) return target;
  const base = normalize(root);
  const full = normalize(target);
  return full === base ? '' : full.slice(base.length + 1);
}

/** The label for a root in the sidebar: its folder name, or the whole path for a drive root. */
export function rootLabel(root: string): string {
  const base = normalize(root);
  return base.split('/').pop() || root;
}

/**
 * Scans every root for projects and joins the results in root order. Each top-level project is
 * tagged with the root it was found in, so a caller (and an AI client) can tell two roots apart.
 * The roots are scanned in parallel; a root that cannot be read contributes nothing and does not
 * hide the others (the scan itself returns an empty list for a folder it cannot open).
 */
export async function scanRootsMerged<T extends object>(
  roots: readonly string[],
  scan: (dir: string) => Promise<T[]>,
): Promise<(T & { root: string })[]> {
  const perRoot = await Promise.all(
    roots.map(async (root) => {
      try {
        return (await scan(root)).map((node) => ({ ...node, root }));
      } catch {
        return [];
      }
    }),
  );
  return perRoot.flat();
}
