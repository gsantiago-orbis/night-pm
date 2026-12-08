import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMcpContext, tools } from '../main/tool-handlers';
import { scanProjectTree } from '../main/utils';
import { scanRootsMerged } from '../shared/roots';
import { BRAND } from '../brand';

/** Two roots in different places: a team board (a synced library) and a personal one (local). */
let base: string;
let team: string;
let personal: string;

async function project(root: string, ...rel: string[]) {
  const dir = path.join(root, ...rel);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, BRAND.projectFile), JSON.stringify({ name: rel[rel.length - 1], description: `in ${path.basename(root)}` }));
  return dir;
}

beforeAll(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'multi-root-'));
  team = path.join(base, 'sharepoint', 'FDE-Mission-Board');
  personal = path.join(base, 'laptop', 'Personal');
  await project(team, 'Team-Members');
  await project(team, 'Group', 'Sea-Giraffe');
  await project(personal, 'My-Tasks');
});

afterAll(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

const names = (nodes: Record<string, unknown>[]) => nodes.map((n) => String(n.name)).sort();

describe('scanRootsMerged', () => {
  it('lists the projects of every root and tags each with its own root', async () => {
    const merged = await scanRootsMerged([team, personal], scanProjectTree);
    expect(names(merged)).toEqual(['My-Tasks', 'Sea-Giraffe', 'Team-Members']);
    expect(merged.find((n) => n.name === 'My-Tasks')?.root).toBe(personal);
    expect(merged.find((n) => n.name === 'Team-Members')?.root).toBe(team);
    // a project nested in a plain folder is still found, under the root it lives in
    expect(merged.find((n) => n.name === 'Sea-Giraffe')?.root).toBe(team);
  });

  it('keeps root order: the first root comes first', async () => {
    const merged = await scanRootsMerged([personal, team], scanProjectTree);
    expect(merged[0].name).toBe('My-Tasks');
  });

  it('a root that cannot be read does not hide the others', async () => {
    const gone = path.join(base, 'sharepoint-offline');
    const merged = await scanRootsMerged([gone, personal], scanProjectTree);
    expect(names(merged)).toEqual(['My-Tasks']);
  });

  it('a scan that throws is skipped, not fatal', async () => {
    const merged = await scanRootsMerged([team, personal], async (dir) => {
      if (dir === team) throw new Error('library unreachable');
      return scanProjectTree(dir);
    });
    expect(names(merged)).toEqual(['My-Tasks']);
  });

  it('is empty for no roots', async () => {
    expect(await scanRootsMerged([], scanProjectTree)).toEqual([]);
  });
});

describe('project_list with several roots', () => {
  const list = (roots: string[]) =>
    tools.project_list.handler(createMcpContext({ projectPath: null, scanRoots: roots, scanProjectTree }), {});

  it('returns projects from both roots', async () => {
    const result = await list([team, personal]);
    expect(result.isError).toBeFalsy();
    const nodes = JSON.parse(result.content[0].text) as { name: string; root: string }[];
    expect(names(nodes)).toEqual(['My-Tasks', 'Sea-Giraffe', 'Team-Members']);
    expect(new Set(nodes.map((n) => n.root))).toEqual(new Set([team, personal]));
  });

  it('works with one root, as before', async () => {
    const nodes = JSON.parse((await list([personal])).content[0].text) as { name: string }[];
    expect(names(nodes)).toEqual(['My-Tasks']);
  });

  it('says so when no root is configured', async () => {
    const result = await list([]);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('No root path configured');
  });
});

describe('project_set_active across roots', () => {
  it('accepts a project in either root', async () => {
    let active: string | null = null;
    const ctx = createMcpContext({
      projectPath: null,
      scanRoots: [team, personal],
      setActiveProject: (p) => { active = p; },
      scanProjectTree,
    });
    const inTeam = await tools.project_set_active.handler(ctx, { path: path.join(team, 'Team-Members') });
    expect(inTeam.isError).toBeFalsy();
    expect(active).toBe(path.join(team, 'Team-Members'));
    const inPersonal = await tools.project_set_active.handler(ctx, { path: path.join(personal, 'My-Tasks') });
    expect(inPersonal.isError).toBeFalsy();
    expect(active).toBe(path.join(personal, 'My-Tasks'));
  });
});
