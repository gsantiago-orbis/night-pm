import { execFile } from 'node:child_process';
import { app } from 'electron';
import { resolveClaudeExecutable } from './providers/claude-executable';
import type { ProviderAvailability } from './providers/types';

function commandExists(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    const shell = process.platform === 'win32' ? 'where' : 'which';
    execFile(shell, [cmd], { env: process.env }, (err) => resolve(!err));
  });
}

/** Claude executable for the SDK: bundled files when running from source, else `claude` on PATH. */
export function claudeExecutable(): string | undefined {
  return resolveClaudeExecutable({ roots: [app.getAppPath(), process.cwd()] });
}

export async function detectProviders(): Promise<ProviderAvailability[]> {
  const [geminiAvailable, codexAvailable, opencodeAvailable] = await Promise.all([
    commandExists('gemini'),
    commandExists('codex'),
    commandExists('opencode'),
  ]);

  return [
    {
      id: 'claude',
      displayName: 'Claude',
      available: claudeExecutable() !== undefined,
      installUrl: 'https://docs.anthropic.com/en/docs/claude-code/overview',
      description: 'Anthropic Claude Code with full MCP support, tool use, and multi-turn conversations.',
    },
    {
      id: 'gemini',
      displayName: 'Gemini',
      available: geminiAvailable,
      installUrl: 'https://github.com/google-gemini/gemini-cli',
      description: 'Google Gemini CLI with streaming responses and tool support.',
    },
    {
      id: 'codex',
      displayName: 'Codex',
      available: codexAvailable,
      installUrl: 'https://github.com/openai/codex',
      description: 'OpenAI Codex with multi-turn threads, MCP, and streaming.',
    },
    {
      id: 'opencode',
      displayName: 'OpenCode',
      available: opencodeAvailable,
      installUrl: 'https://opencode.ai',
      description: 'OpenCode with multi-provider support, MCP, and session management.',
    },
  ];
}
