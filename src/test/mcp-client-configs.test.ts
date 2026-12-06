import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../brand';
import { mcpClientConfigs } from '../mcp-client-configs';

const url = `http://127.0.0.1:${BRAND.mcpDefaultPort}/sse`;
const configs = mcpClientConfigs(url);
const byId = (id: string) => configs.find((c) => c.id === id)!;
const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf-8');

describe('mcpClientConfigs', () => {
  it('Claude Desktop uses the stdio bridge and has no remote url/type fields', () => {
    const cfg = JSON.parse(byId('claude-desktop').text).mcpServers[BRAND.slug];
    expect(cfg.command).toBe('npx');
    expect(cfg.args).toEqual(['-y', 'mcp-remote', url, '--allow-http', '--transport', 'sse-only']);
    expect(cfg.url).toBeUndefined();
    expect(cfg.type).toBeUndefined();
  });

  it('Claude Code declares the sse transport', () => {
    expect(byId('claude-code').text).toBe(`claude mcp add --transport sse ${BRAND.slug} ${url}`);
    expect(JSON.parse(byId('claude-code-project').text).mcpServers[BRAND.slug]).toEqual({ type: 'sse', url });
  });

  it('direct clients use their own url key', () => {
    expect(JSON.parse(byId('cursor').text).mcpServers[BRAND.slug]).toEqual({ url });
    expect(JSON.parse(byId('gemini').text).mcpServers[BRAND.slug]).toEqual({ url });
    expect(JSON.parse(byId('windsurf').text).mcpServers[BRAND.slug]).toEqual({ serverUrl: url });
  });

  it('every snippet is valid and uses the brand slug', () => {
    for (const c of configs) {
      expect(c.text).toContain(BRAND.slug);
      if (c.language === 'json') expect(() => JSON.parse(c.text)).not.toThrow();
    }
  });

  it('docs/MCP_TOOLS.md contains every snippet verbatim', () => {
    const doc = read('docs/MCP_TOOLS.md');
    for (const c of configs) {
      // OpenCode is nested deeper in the doc, so compare ignoring indentation.
      const squash = (s: string) => s.replace(/\s+/g, '');
      expect(squash(doc), c.id).toContain(squash(c.text));
    }
  });

  it('README.md shows the same Claude Desktop and Claude Code snippets and the real port', () => {
    const readme = read('README.md');
    const squash = (s: string) => s.replace(/\s+/g, '');
    expect(squash(readme)).toContain(squash(byId('claude-desktop').text));
    expect(readme).toContain(byId('claude-code').text);
    expect(readme).not.toContain('7777');
  });
});
