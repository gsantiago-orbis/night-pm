import type { Thought } from '../../types';
import { BRAND } from '../../../brand';
import { rootsFromKey } from '../../../shared/roots';

export interface DisplayThought extends Thought {
  _color?: string;
  _projectName?: string;
}

/** Newest first. Does not mutate its input. */
export function sortThoughtsNewestFirst<T extends Thought>(thoughts: readonly T[]): T[] {
  return [...thoughts].sort((a, b) => b.createdOn.localeCompare(a.createdOn));
}

const PROJECT_COLORS = [
  '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#3b82f6',
  '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
];

export interface ProjectThoughts {
  name: string;
  path: string;
  color: string;
  thoughts: Thought[];
}

function isThoughtList(value: unknown): value is Thought[] {
  return Array.isArray(value) && value.every((t) => t && typeof t.thought === 'string' && typeof t.createdOn === 'string');
}

/** `firstColor` is where this folder's projects start in the colour palette, so a second root does not repeat the first's colours. */
export async function scanAllThoughts(dir: string, firstColor = 0): Promise<ProjectThoughts[]> {
  const results: ProjectThoughts[] = [];
  let colorIdx = firstColor;

  async function recurse(d: string): Promise<void> {
    let entries: Awaited<ReturnType<typeof window.appAPI.fs.readDir>>;
    try {
      entries = await window.appAPI.fs.readDir(d);
    } catch { return; }

    const projectFile = entries.find((e) => e.isFile && e.name === BRAND.projectFile);
    if (projectFile) {
      let name = d.split('/').pop() || 'Unknown';
      try {
        const meta = JSON.parse(await window.appAPI.fs.readFile(projectFile.path));
        if (typeof meta.name === 'string' && meta.name) name = meta.name;
      } catch { /* use folder name */ }

      const thoughtsFile = entries.find((e) => e.isFile && e.name === 'thoughts.json');
      if (thoughtsFile) {
        try {
          const parsed: unknown = JSON.parse(await window.appAPI.fs.readFile(thoughtsFile.path));
          if (isThoughtList(parsed) && parsed.length > 0) {
            const thoughts = parsed.map((t) => ({ ...t, actionsTriggered: Array.isArray(t.actionsTriggered) ? t.actionsTriggered : [] }));
            results.push({ name, path: d, color: PROJECT_COLORS[colorIdx % PROJECT_COLORS.length], thoughts });
            colorIdx++;
          }
        } catch { /* skip malformed */ }
      }
    }

    for (const entry of entries) {
      if (entry.isDirectory && !entry.name.startsWith('.') && entry.name !== 'node_modules') {
        await recurse(entry.path);
      }
    }
  }

  await recurse(dir);
  return results;
}

/** Thoughts of the projects that are not hidden, newest first, each tagged with its project name and colour. */
export function mergeVisibleThoughts(projects: readonly ProjectThoughts[], hidden: ReadonlySet<string>): DisplayThought[] {
  return sortThoughtsNewestFirst(
    projects
      .filter((p) => !hidden.has(p.name))
      .flatMap((p) => p.thoughts.map((t) => ({ ...t, _color: p.color, _projectName: p.name }))),
  );
}


/** Every project's thoughts across all roots (a roots key from `rootsKey`), in root order, with colours that run on across roots. */
export async function scanAllThoughtsInRoots(key: string): Promise<ProjectThoughts[]> {
  const all: ProjectThoughts[] = [];
  for (const root of rootsFromKey(key)) all.push(...(await scanAllThoughts(root, all.length)));
  return all;
}
