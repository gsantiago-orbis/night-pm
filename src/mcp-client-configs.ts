import { BRAND } from './brand';

/**
 * Single source of truth for the "connect another app to FalconPM's MCP server" snippets.
 * The Settings panel renders these directly; docs/MCP_TOOLS.md and README.md must match them
 * (enforced by src/test/mcp-client-configs.test.ts).
 *
 * The built-in server speaks the legacy MCP SSE transport only (GET /sse + POST /messages), so:
 *  - Claude Desktop: claude_desktop_config.json only launches local stdio servers. It has no
 *    "type"/"url" fields for remote servers, so a bridge (mcp-remote) is required.
 *  - Codex and OpenCode only document Streamable HTTP for remote servers, so they use the same bridge.
 *  - Claude Code, Cursor, Gemini CLI (url = SSE) and Windsurf connect directly.
 */
export type McpClientConfig = {
  id: string;
  label: string;
  /** Where the snippet goes, or the command to run. */
  target: string;
  language: 'json' | 'toml' | 'bash';
  text: string;
};

/** Bridge arguments: connect to a plain-http loopback URL using SSE only. */
export function bridgeArgs(sseUrl: string): string[] {
  return ['-y', 'mcp-remote', sseUrl, '--allow-http', '--transport', 'sse-only'];
}

const json = (v: unknown) => JSON.stringify(v, null, 2);

export function mcpClientConfigs(sseUrl: string): McpClientConfig[] {
  const name = BRAND.slug;
  const args = bridgeArgs(sseUrl);
  return [
    {
      id: 'claude-desktop',
      label: 'Claude Desktop',
      target: 'claude_desktop_config.json',
      language: 'json',
      text: json({ mcpServers: { [name]: { command: 'npx', args } } }),
    },
    {
      id: 'claude-code',
      label: 'Claude Code',
      target: 'terminal',
      language: 'bash',
      text: `claude mcp add --transport sse ${name} ${sseUrl}`,
    },
    {
      id: 'claude-code-project',
      label: 'Claude Code (project file)',
      target: '.mcp.json',
      language: 'json',
      text: json({ mcpServers: { [name]: { type: 'sse', url: sseUrl } } }),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      target: '.cursor/mcp.json',
      language: 'json',
      text: json({ mcpServers: { [name]: { url: sseUrl } } }),
    },
    {
      id: 'windsurf',
      label: 'Windsurf',
      target: '~/.codeium/windsurf/mcp_config.json',
      language: 'json',
      text: json({ mcpServers: { [name]: { serverUrl: sseUrl } } }),
    },
    {
      id: 'gemini',
      label: 'Gemini CLI',
      target: '~/.gemini/settings.json',
      language: 'json',
      text: json({ mcpServers: { [name]: { url: sseUrl } } }),
    },
    {
      id: 'codex',
      label: 'Codex',
      target: '~/.codex/config.toml',
      language: 'toml',
      text: `[mcp_servers.${name}]\ncommand = "npx"\nargs = ${JSON.stringify(args)}`,
    },
    {
      id: 'opencode',
      label: 'OpenCode',
      target: 'opencode.jsonc',
      language: 'json',
      text: json({ mcp: { servers: { [name]: { type: 'local', command: ['npx', ...args] } } } }),
    },
  ];
}
