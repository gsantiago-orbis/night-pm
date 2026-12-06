import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveClaudeExecutable } from '../main/providers/claude-executable';
import {
  applyLoginPath,
  findExecutable,
  mergePaths,
  parsePathOutput,
  resolveLoginPath,
  wellKnownDirs,
} from '../main/shell-path';

const noNvm = () => {
  throw new Error('ENOENT');
};

describe('parsePathOutput', () => {
  it('ignores rc-file noise around the markers', () => {
    const out = 'Welcome!\n__PATH_START__\n/a/bin:/b/bin\n__PATH_END__\nbye\n';
    expect(parsePathOutput(out)).toBe('/a/bin:/b/bin');
  });
  it('returns undefined without markers or with an empty PATH', () => {
    expect(parsePathOutput('/a/bin')).toBeUndefined();
    expect(parsePathOutput('__PATH_START__\n\n__PATH_END__')).toBeUndefined();
  });
});

describe('mergePaths', () => {
  it('keeps priority order and drops empties and duplicates', () => {
    expect(mergePaths('/a:/b', undefined, '/b::/c', '/a')).toBe('/a:/b:/c');
  });
});

describe('wellKnownDirs', () => {
  it('lists common install dirs and nvm versions newest first', () => {
    const dirs = wellKnownDirs({ home: '/h', readDir: () => ['v20.1.0', 'v22.2.0'] });
    expect(dirs).toContain('/opt/homebrew/bin');
    expect(dirs).toContain('/usr/local/bin');
    expect(dirs).toContain(path.join('/h', '.local', 'bin'));
    expect(dirs).toContain(path.join('/h', '.volta', 'bin'));
    expect(dirs.indexOf(path.join('/h/.nvm/versions/node/v22.2.0/bin'))).toBeLessThan(
      dirs.indexOf(path.join('/h/.nvm/versions/node/v20.1.0/bin')),
    );
  });
  it('tolerates a missing nvm directory', () => {
    expect(wellKnownDirs({ home: '/h', readDir: noNvm })).not.toContain('/h/.nvm/versions/node');
  });
});

describe('resolveLoginPath', () => {
  const base = { platform: 'darwin' as const, home: '/h', readDir: noNvm };

  it('puts the login-shell PATH first, then inherited, then well-known dirs', async () => {
    const run = async (shell: string, args: string[], timeout: number) => {
      expect(shell).toBe('/bin/fish');
      expect(args[0]).toBe('-ilc');
      expect(timeout).toBeGreaterThan(0);
      return 'noise\n__PATH_START__\n/shell/bin:/usr/bin\n__PATH_END__\n';
    };
    const result = await resolveLoginPath({ ...base, env: { PATH: '/usr/bin:/bin', SHELL: '/bin/fish' }, run });
    const parts = result.split(':');
    expect(parts.slice(0, 3)).toEqual(['/shell/bin', '/usr/bin', '/bin']);
    expect(parts).toContain('/opt/homebrew/bin');
    expect(parts.filter((p) => p === '/usr/bin')).toHaveLength(1);
  });

  it('falls back to inherited + well-known dirs when the shell fails', async () => {
    const run = async () => {
      throw new Error('timeout');
    };
    const result = await resolveLoginPath({ ...base, env: { PATH: '/usr/bin:/bin' }, run });
    expect(result.startsWith('/usr/bin:/bin:')).toBe(true);
    expect(result).toContain('/opt/homebrew/bin');
  });

  it('defaults to /bin/zsh on macOS when SHELL is unset', async () => {
    let used = '';
    await resolveLoginPath({
      ...base,
      env: { PATH: '/usr/bin' },
      run: async (shell) => {
        used = shell;
        return '';
      },
    });
    expect(used).toBe('/bin/zsh');
  });

  it('leaves PATH untouched on Windows', async () => {
    const run = async () => {
      throw new Error('must not run');
    };
    expect(await resolveLoginPath({ platform: 'win32', env: { PATH: 'C:\\x' }, run })).toBe('C:\\x');
  });
});

describe('applyLoginPath', () => {
  it('writes the resolved PATH into the given env', async () => {
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', SHELL: '/bin/zsh' };
    await applyLoginPath({
      env,
      platform: 'darwin',
      home: '/h',
      readDir: noNvm,
      run: async () => '__PATH_START__\n/shell/bin\n__PATH_END__',
    });
    expect(env.PATH?.startsWith('/shell/bin:/usr/bin')).toBe(true);
  });
});

describe('findExecutable', () => {
  it('returns the first match on PATH', () => {
    const isFile = (p: string) => p === '/b/codex' || p === '/c/codex';
    expect(findExecutable('codex', '/a::/b:/c', isFile)).toBe('/b/codex');
  });
  it('returns undefined when absent or PATH is unset', () => {
    expect(findExecutable('codex', '/a:/b', () => false)).toBeUndefined();
    expect(findExecutable('codex', undefined, () => true)).toBeUndefined();
  });
});

describe('resolveClaudeExecutable', () => {
  const sdk = '/app/node_modules/@anthropic-ai';
  const base = { platform: 'darwin' as const, arch: 'arm64', roots: ['/app'] };

  it('prefers the SDK native binary when node_modules exists', () => {
    const native = `${sdk}/claude-agent-sdk-darwin-arm64/claude`;
    expect(resolveClaudeExecutable({ ...base, pathValue: '/x', isFile: (p) => p === native || p === '/x/claude' })).toBe(native);
  });
  it('supports the legacy cli.js layout', () => {
    const cli = `${sdk}/claude-agent-sdk/cli.js`;
    expect(resolveClaudeExecutable({ ...base, pathValue: '', isFile: (p) => p === cli })).toBe(cli);
  });
  it('falls back to claude on PATH in a packaged app without node_modules', () => {
    expect(resolveClaudeExecutable({ ...base, pathValue: '/opt/homebrew/bin', isFile: (p) => p === '/opt/homebrew/bin/claude' })).toBe(
      '/opt/homebrew/bin/claude',
    );
  });
  it('returns undefined when nothing is found', () => {
    expect(resolveClaudeExecutable({ ...base, pathValue: '/x', isFile: () => false })).toBeUndefined();
  });
});
