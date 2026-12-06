import * as path from 'node:path';

/**
 * "Open in Default App" hands a file to the operating system, which *runs* some
 * file types instead of showing them. A file synced from a shared folder must
 * not be launched by one right-click, so these are refused; the user can still
 * reveal them in the file manager and open them there on purpose.
 */
const LAUNCHES_PROGRAMS = [
  // Windows executables, installers, scripts, shortcuts
  'exe', 'com', 'scr', 'msi', 'msp', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'vbe', 'wsf', 'wsh', 'hta', 'lnk', 'url', 'reg', 'cpl', 'dll', 'jse',
  // macOS bundles, installers, scripts
  'app', 'command', 'pkg', 'workflow', 'action', 'scpt', 'scptd', 'terminal', 'prefpane', 'dylib',
  // Linux / cross-platform
  'sh', 'bash', 'zsh', 'run', 'appimage', 'desktop', 'jar', 'apk',
];
/** Windows Script Host runs plain `.js`; elsewhere it opens in an editor. */
const WINDOWS_ONLY = ['js'];

export function launchesPrograms(filePath: string, platform: NodeJS.Platform = process.platform): boolean {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!ext) return false;
  return LAUNCHES_PROGRAMS.includes(ext) || (platform === 'win32' && WINDOWS_ONLY.includes(ext));
}

export type OpenCheck = { ok: true } | { ok: false; error: string };

/** Validate a renderer-supplied path before it is opened or trashed. */
export function checkAbsolutePath(filePath: unknown): OpenCheck {
  if (typeof filePath !== 'string' || filePath.length === 0 || !path.isAbsolute(filePath)) {
    return { ok: false, error: 'Expected an absolute file path.' };
  }
  return { ok: true };
}

export function checkOpenable(filePath: unknown, platform: NodeJS.Platform = process.platform): OpenCheck {
  const base = checkAbsolutePath(filePath);
  if (!base.ok) return base;
  const name = path.basename(filePath as string);
  if (launchesPrograms(name, platform)) {
    const label = process.platform === 'darwin' ? 'Reveal in Finder' : 'Show in File Explorer';
    return { ok: false, error: `"${name}" can run programs, so it is not opened from here. Use ${label} to open it deliberately.` };
  }
  return { ok: true };
}
