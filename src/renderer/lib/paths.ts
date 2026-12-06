/** `target` relative to `root`, using forward slashes. Falls back to `target` when it is not inside `root`. */
export function relativePath(root: string | null, target: string): string {
  if (!root) return target;
  const normalize = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = normalize(root);
  const full = normalize(target);
  return full.startsWith(`${base}/`) ? full.slice(base.length + 1) : target;
}
