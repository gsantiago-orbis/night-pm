/** `target` relative to `root`, using forward slashes. Falls back to `target` when it is not inside `root`. */
export function relativePath(root: string | null, target: string): string {
  if (!root) return target;
  const normalize = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = normalize(root);
  const full = normalize(target);
  return full.startsWith(`${base}/`) ? full.slice(base.length + 1) : target;
}

/** Join a directory and a file name using the separator the directory already uses (POSIX or Windows). */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const trimmed = dir.length > 1 ? dir.replace(/[\\/]+$/, '') : dir;
  return trimmed.endsWith(sep) ? `${trimmed}${name}` : `${trimmed}${sep}${name}`;
}

/** The directory part of a path, for POSIX and Windows separators alike. Returns the input when it has none. */
export function dirname(p: string): string {
  const trimmed = p.length > 1 ? p.replace(/[\\/]+$/, '') : p;
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (cut < 0) return p;
  return cut === 0 ? trimmed.slice(0, 1) : trimmed.slice(0, cut);
}

/** True when `candidate` is `parent` itself or lives anywhere below it. */
export function isSameOrInside(parent: string, candidate: string): boolean {
  const norm = (x: string) => x.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = norm(parent);
  const full = norm(candidate);
  return full === base || full.startsWith(`${base}/`);
}
