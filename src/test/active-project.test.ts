import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRAND } from '../brand';
import { createMcpContext, tools } from '../main/tool-handlers';
import { isProjectDirectory, readProjectInfo, scanProjectTree } from '../main/utils';

let root: string;
let project: string;
let plainDir: string;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'active-project-'));
  project = path.join(root, 'MyProject');
  plainDir = path.join(project, 'docs');
  await fs.mkdir(plainDir, { recursive: true });
  await fs.writeFile(path.join(project, BRAND.projectFile), JSON.stringify({ name: 'My Project' }));
  await fs.mkdir(path.join(root, 'broken'));
  await fs.writeFile(path.join(root, 'broken', BRAND.projectFile), 'not json');
  await fs.mkdir(path.join(root, 'arrayish'));
  await fs.writeFile(path.join(root, 'arrayish', BRAND.projectFile), '[]');
});

afterAll(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('isProjectDirectory', () => {
  it('is true only for a folder with a valid project identity file', async () => {
    expect(await isProjectDirectory(project)).toBe(true);
    expect(await readProjectInfo(project)).toEqual({ name: 'My Project' });
  });

  it('is false for plain folders, the root, missing paths, and invalid identity files', async () => {
    expect(await isProjectDirectory(plainDir)).toBe(false);
    expect(await isProjectDirectory(root)).toBe(false);
    expect(await isProjectDirectory(path.join(root, 'nope'))).toBe(false);
    expect(await isProjectDirectory(path.join(root, 'broken'))).toBe(false);
    expect(await isProjectDirectory(path.join(root, 'arrayish'))).toBe(false);
  });

  it('agrees with project discovery', async () => {
    const found = (await scanProjectTree(root)).map((p) => p.path);
    expect(found).toEqual([project]);
  });
});

describe('project_set_active guard', () => {
  function ctxWith(spy: (p: string) => void) {
    return createMcpContext({ projectPath: null, scanRoots: [root], setActiveProject: spy, scanProjectTree });
  }

  it('accepts a project folder', async () => {
    const calls: string[] = [];
    const r = await tools.project_set_active.handler(ctxWith((p) => calls.push(p)), { path: project });
    expect(r.isError).toBeFalsy();
    expect(calls).toEqual([project]);
  });

  it('rejects a non-project subdirectory without calling the setter', async () => {
    const calls: string[] = [];
    const r = await tools.project_set_active.handler(ctxWith((p) => calls.push(p)), { path: plainDir });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain(BRAND.projectFile);
    expect(calls).toEqual([]);
  });

  it('rejects relative paths', async () => {
    const calls: string[] = [];
    const r = await tools.project_set_active.handler(ctxWith((p) => calls.push(p)), { path: 'MyProject' });
    expect(r.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});
