import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { getStatus, startMcpHttpServer, stopMcpHttpServer } from '../main/mcp-http';
import { BRAND } from '../brand';

/** The real HTTP server and a real MCP client: what an AI agent sees across two roots. */
let base: string;
let team: string;
let personal: string;
let roots: string[] = [];
let client: Client | null = null;

async function project(root: string, name: string) {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, BRAND.projectFile), JSON.stringify({ name }));
}

async function listProjects(): Promise<{ name: string; root: string }[]> {
  const result = (await client!.callTool({ name: 'project_list', arguments: {} })) as { content: { text: string }[] };
  return JSON.parse(result.content[0].text);
}

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-roots-'));
  team = path.join(base, 'sharepoint', 'FDE-Mission-Board');
  personal = path.join(base, 'laptop', 'Personal');
  await project(team, 'Team-Members');
  await project(personal, 'My-Tasks');
  await startMcpHttpServer(() => null, () => roots);
  client = new Client({ name: 'roots-test', version: '1.0.0' });
  await client.connect(new SSEClientTransport(new URL(getStatus().url!)));
});

afterEach(() => { roots = []; });

afterAll(async () => {
  await client?.close();
  await stopMcpHttpServer();
  await fs.rm(base, { recursive: true, force: true });
});

describe('project_list over the MCP HTTP server', () => {
  it('lists projects from both roots, each tagged with its root', async () => {
    roots = [team, personal];
    const nodes = await listProjects();
    expect(nodes.map((n) => n.name).sort()).toEqual(['My-Tasks', 'Team-Members']);
    expect(nodes.find((n) => n.name === 'My-Tasks')?.root).toBe(personal);
    expect(nodes.find((n) => n.name === 'Team-Members')?.root).toBe(team);
  });

  it('sees a root added or removed in the app without reconnecting', async () => {
    roots = [personal];
    expect((await listProjects()).map((n) => n.name)).toEqual(['My-Tasks']);
    roots = [personal, team];
    expect((await listProjects()).map((n) => n.name).sort()).toEqual(['My-Tasks', 'Team-Members']);
    roots = [team];
    expect((await listProjects()).map((n) => n.name)).toEqual(['Team-Members']);
  });

  it('says so when no root is configured', async () => {
    roots = [];
    const result = (await client!.callTool({ name: 'project_list', arguments: {} })) as { isError?: boolean; content: { text: string }[] };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('No root path configured');
  });
});
