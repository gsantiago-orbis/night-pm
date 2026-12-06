import { useState, useCallback, useMemo } from 'react';
import { useAsyncData } from './useAsyncData';
import { useToggledNames } from './useToggledNames';
import { BRAND } from '../../brand';

const CHILD_COLORS = [
  '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#3b82f6',
  '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16',
];

export interface ChildProject<T> {
  name: string;
  path: string;
  color: string;
  items: T[];
  visible: boolean;
}

export interface DisplayItem<T> {
  item: T;
  _color: string;
  _projectName: string;
}

async function scanChildProjectFile<T>(projectDir: string, filename: string): Promise<ChildProject<T>[]> {
  const results: ChildProject<T>[] = [];
  let colorIdx = 0;

  async function recurse(dir: string): Promise<void> {
    let entries: Awaited<ReturnType<typeof window.appAPI.fs.readDir>>;
    try {
      entries = await window.appAPI.fs.readDir(dir);
    } catch { return; }

    for (const entry of entries) {
      if (!entry.isDirectory || entry.name.startsWith('.') || entry.name === 'node_modules') continue;

      const projectFilePath = `${entry.path}/${BRAND.projectFile}`;
      let isProject = false;
      let projectName = entry.name;

      try {
        const projectFileExists = await window.appAPI.fs.exists(projectFilePath);
        if (projectFileExists) {
          isProject = true;
          try {
            const projectFileRaw = await window.appAPI.fs.readFile(projectFilePath);
            const projectFileData = JSON.parse(projectFileRaw);
            if (projectFileData.name) projectName = projectFileData.name;
          } catch { /* use folder name */ }
        }
      } catch { /* not a project */ }

      if (isProject) {
        const filePath = `${entry.path}/${filename}`;
        try {
          const fileExists = await window.appAPI.fs.exists(filePath);
          if (fileExists) {
            const raw = await window.appAPI.fs.readFile(filePath);
            const items: T[] = JSON.parse(raw);
            if (items.length > 0) {
              results.push({
                name: projectName,
                path: entry.path,
                color: CHILD_COLORS[colorIdx % CHILD_COLORS.length],
                items,
                visible: true,
              });
              colorIdx++;
            }
          }
        } catch { /* skip malformed */ }
      } else {
        await recurse(entry.path);
      }
    }
  }

  await recurse(projectDir);
  return results;
}

interface ScanRequest {
  projectDir: string;
  filename: string;
}

const scanChildProjects = ({ projectDir, filename }: ScanRequest) =>
  scanChildProjectFile<unknown>(projectDir, filename);

const NO_PROJECTS: ChildProject<unknown>[] = [];

export function useChildProjectData<T>(filePath: string, filename: string) {
  const [showChildren, setShowChildren] = useState(false);

  const projectDir = filePath.endsWith(`/${filename}`)
    ? filePath.slice(0, -(filename.length + 1))
    : null;

  // Identifies the scan. A different file path gives a new request, which discards the
  // previous result and the hidden-project choices below.
  const request = useMemo<ScanRequest | null>(
    () => (projectDir ? { projectDir, filename } : null),
    [projectDir, filename],
  );

  const { data: scanned, loading } = useAsyncData(request, scanChildProjects, showChildren);

  const [hiddenNames, toggleChildVisibility] = useToggledNames(request);

  const childProjects = useMemo(
    () =>
      ((scanned ?? NO_PROJECTS) as ChildProject<T>[]).map((c) => ({
        ...c,
        visible: !hiddenNames.has(c.name),
      })),
    [scanned, hiddenNames],
  );

  const toggleChildren = useCallback(() => {
    setShowChildren((v) => !v);
  }, []);

  const childDisplayItems: DisplayItem<T>[] = useMemo(() => {
    if (!showChildren) return [];
    return childProjects
      .filter((c) => c.visible)
      .flatMap((c) =>
        c.items.map((item) => ({ item, _color: c.color, _projectName: c.name })),
      );
  }, [showChildren, childProjects]);

  return {
    showChildren,
    toggleChildren,
    childProjects,
    loaded: scanned !== undefined && !loading,
    childDisplayItems,
    toggleChildVisibility,
    hasProject: !!projectDir,
  };
}
