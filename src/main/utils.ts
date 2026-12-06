import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { BRAND } from '../brand';

/**
 * Read a directory's project identity file (BRAND.projectFile).
 * Returns the parsed metadata, or null when the directory is not a project
 * (file missing, unreadable, or not a JSON object). Single definition of
 * "is a project", shared by discovery and by active-project validation.
 */
export async function readProjectInfo(dir: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await fs.readFile(path.join(dir, BRAND.projectFile), 'utf-8');
    const info: unknown = JSON.parse(raw);
    if (info && typeof info === 'object' && !Array.isArray(info)) return info as Record<string, unknown>;
  } catch { /* not a project */ }
  return null;
}

export async function isProjectDirectory(dir: string): Promise<boolean> {
  return (await readProjectInfo(dir)) !== null;
}

export async function scanProjectTree(dir: string): Promise<Record<string, unknown>[]> {
    const results: Record<string, unknown>[] = [];
    let entries: { name: string; isDirectory: () => boolean }[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true }) as { name: string; isDirectory: () => boolean }[];
    } catch {
      return results;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const fullPath = path.join(dir, entry.name);
      const projectInfo = await readProjectInfo(fullPath);
      const isProject = projectInfo !== null;
      const info: Record<string, unknown> = projectInfo ?? {};

      const children = await scanProjectTree(fullPath);

      if (isProject) {
        results.push({
          name: info.name || entry.name,
          description: info.description || '',
          path: fullPath,
          children,
        });
      } else if (children.length > 0) {
        results.push(...children);
      }
    }
    return results;
  }
