import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * GUI apps launched from Finder/Dock do not inherit the user's login-shell
 * PATH (they get roughly /usr/bin:/bin:/usr/sbin:/sbin), so AI CLIs installed
 * via Homebrew, npm, nvm, volta, etc. cannot be found. This module resolves a
 * richer PATH once at startup and applies it to process.env.PATH so every
 * provider (SDK spawns, `which`, child processes) sees the same value.
 */

const START = '__PATH_START__';
const END = '__PATH_END__';
const LOGIN_SHELL_TIMEOUT_MS = 5000;

/** Extracts PATH from login-shell output, ignoring rc-file banners/noise. */
export function parsePathOutput(stdout: string): string | undefined {
  const match = new RegExp(`${START}\\r?\\n([^\\r\\n]*)\\r?\\n${END}`).exec(stdout);
  const value = match?.[1]?.trim();
  return value ? value : undefined;
}

/** Joins PATH lists in priority order, dropping empty entries and duplicates. */
export function mergePaths(...lists: Array<string | undefined>): string {
  const seen = new Set<string>();
  for (const list of lists) {
    for (const dir of (list ?? '').split(path.delimiter)) {
      if (dir) seen.add(dir);
    }
  }
  return [...seen].join(path.delimiter);
}

export interface WellKnownDirsDeps {
  home: string;
  readDir?: (dir: string) => string[];
}

/** Directories where user-installed CLIs commonly live (used as a fallback). */
export function wellKnownDirs({ home, readDir = (d) => fs.readdirSync(d) }: WellKnownDirsDeps): string[] {
  const nvmRoot = path.join(home, '.nvm', 'versions', 'node');
  let nvmBins: string[] = [];
  try {
    nvmBins = readDir(nvmRoot).sort().reverse().map((v) => path.join(nvmRoot, v, 'bin'));
  } catch {
    // nvm not installed
  }
  return [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    path.join(home, '.local', 'bin'),
    path.join(home, '.volta', 'bin'),
    path.join(home, '.bun', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    path.join(home, '.claude', 'local'),
    ...nvmBins,
  ];
}

export type RunLoginShell = (shell: string, args: string[], timeoutMs: number) => Promise<string>;

const runLoginShell: RunLoginShell = (shell, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(shell, args, { encoding: 'utf-8', timeout: timeoutMs }, (err, stdout) =>
      err ? reject(err) : resolve(stdout),
    );
  });

export interface ResolveLoginPathDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  run?: RunLoginShell;
  readDir?: (dir: string) => string[];
}

/**
 * Computes the PATH to use: login-shell PATH first, then the inherited PATH,
 * then well-known install locations. Never throws; falls back to the
 * inherited PATH plus well-known directories if the shell fails or times out.
 * On Windows the inherited PATH is returned unchanged.
 */
export async function resolveLoginPath(deps: ResolveLoginPathDeps = {}): Promise<string> {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const inherited = env.PATH ?? '';
  if (platform === 'win32') return inherited;

  const home = deps.home ?? os.homedir();
  const fallback = wellKnownDirs({ home, readDir: deps.readDir }).join(path.delimiter);
  const shell = env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  let fromShell: string | undefined;
  try {
    const stdout = await (deps.run ?? runLoginShell)(
      shell,
      ['-ilc', `echo ${START}; printenv PATH; echo ${END}`],
      LOGIN_SHELL_TIMEOUT_MS,
    );
    fromShell = parsePathOutput(stdout);
  } catch {
    // keep the fallback below
  }
  return mergePaths(fromShell, inherited, fallback);
}

/** Resolves the PATH and applies it to process.env.PATH. Safe to call once at startup. */
export async function applyLoginPath(deps: ResolveLoginPathDeps = {}): Promise<string> {
  const resolved = await resolveLoginPath(deps);
  if (resolved) (deps.env ?? process.env).PATH = resolved;
  return resolved;
}

/** Finds an executable file named `name` in a PATH-style string. */
export function findExecutable(
  name: string,
  pathValue: string | undefined,
  isFile: (p: string) => boolean = (p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  },
): string | undefined {
  for (const dir of (pathValue ?? '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (isFile(candidate)) return candidate;
  }
  return undefined;
}
