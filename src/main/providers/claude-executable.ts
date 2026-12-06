import * as fs from 'node:fs';
import * as path from 'node:path';
import { findExecutable } from '../shell-path';

export interface ClaudeExecutableDeps {
  /** Directories that may contain a node_modules folder with the SDK (app path, cwd, ...). */
  roots: string[];
  pathValue?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  isFile?: (p: string) => boolean;
}

const defaultIsFile = (p: string): boolean => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Locates the Claude Code executable. Packaged apps ship no node_modules (the
 * Vite plugin bundles JS into app.asar), so the SDK's own files are only
 * available when running from source; otherwise the user's installed `claude`
 * CLI on PATH is used. Returns undefined when nothing is found.
 */
export function resolveClaudeExecutable(deps: ClaudeExecutableDeps): string | undefined {
  const isFile = deps.isFile ?? defaultIsFile;
  const platform = deps.platform ?? process.platform;
  const arch = deps.arch ?? process.arch;
  const binary = platform === 'win32' ? 'claude.exe' : 'claude';
  const sdkDir = path.join('node_modules', '@anthropic-ai');
  for (const root of deps.roots) {
    const candidates = [
      // Current SDKs ship a native binary in a per-platform package.
      path.join(root, sdkDir, `claude-agent-sdk-${platform}-${arch}`, binary),
      // Older SDKs shipped a JS CLI.
      path.join(root, sdkDir, 'claude-agent-sdk', 'cli.js'),
    ];
    const found = candidates.find(isFile);
    if (found) return found;
  }
  return findExecutable(platform === 'win32' ? 'claude.cmd' : 'claude', deps.pathValue ?? process.env.PATH, isFile);
}
