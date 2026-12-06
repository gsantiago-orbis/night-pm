/** Join a directory and a file name using the separator the directory already uses (POSIX or Windows). */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  const trimmed = dir.length > 1 ? dir.replace(/[\\/]+$/, '') : dir;
  return trimmed.endsWith(sep) ? `${trimmed}${name}` : `${trimmed}${sep}${name}`;
}

function legacyCopy(text: string): boolean {
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    el.remove();
  }
}

/** Copy text to the clipboard. Resolves true on success, false if every strategy failed. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}
