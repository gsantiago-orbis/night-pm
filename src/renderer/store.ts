import { create } from 'zustand';
import type { OpenFile, DirEntry } from './types';
import { flushPendingSaves } from './pendingSaves';

interface AppState {
  rootPath: string | null;
  selectedProjectPath: string | null;
  projectPaths: string[];
  openFiles: OpenFile[];
  activeFilePath: string | null;
  fileTree: DirEntry[];
  sidebarWidth: number;

  setRootPath: (path: string | null) => void;
  setSelectedProject: (path: string | null) => void;
  setProjectPaths: (paths: string[]) => void;
  setFileTree: (tree: DirEntry[]) => void;
  openFile: (file: OpenFile) => void;
  closeFile: (path: string) => void;
  closeAllFiles: () => void;
  closeOtherFiles: (keepPath: string) => void;
  closeFilesToRight: (path: string) => void;
  setActiveFile: (path: string | null) => void;
  updateFileContent: (path: string, content: string) => void;
  setSidebarWidth: (width: number) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  rootPath: null,
  selectedProjectPath: null,
  projectPaths: [],
  openFiles: [],
  activeFilePath: null,
  fileTree: [],
  sidebarWidth: 260,

  setRootPath: (path) => set({ rootPath: path }),
  setSelectedProject: (path) => set({ selectedProjectPath: path }),
  setProjectPaths: (paths) => set({ projectPaths: paths }),
  setFileTree: (tree) => set({ fileTree: tree }),

  openFile: (file) =>
    set((state) => {
      const existing = state.openFiles.find((f) => f.path === file.path);
      if (existing) {
        return { activeFilePath: file.path };
      }
      return {
        openFiles: [...state.openFiles, file],
        activeFilePath: file.path,
      };
    }),

  closeFile: (filePath) => {
    if (!get().openFiles.some((f) => f.path === filePath)) return;
    void flushPendingSaves([filePath]);
    set((state) => {
      const newFiles = state.openFiles.filter((f) => f.path !== filePath);
      let newActive = state.activeFilePath;
      if (state.activeFilePath === filePath) {
        const idx = state.openFiles.findIndex((f) => f.path === filePath);
        newActive = newFiles[Math.min(idx, newFiles.length - 1)]?.path ?? null;
      }
      return { openFiles: newFiles, activeFilePath: newActive };
    });
  },

  closeAllFiles: () => {
    const { openFiles } = get();
    if (openFiles.length === 0 && get().activeFilePath === null) return;
    void flushPendingSaves(openFiles.map((f) => f.path));
    set({ openFiles: [], activeFilePath: null });
  },

  // Keeps only keepPath (and activates it). Unknown keepPath is a no-op so a stale
  // menu can never wipe every tab.
  closeOtherFiles: (keepPath) => {
    const { openFiles } = get();
    if (!openFiles.some((f) => f.path === keepPath)) return;
    const closing = openFiles.filter((f) => f.path !== keepPath);
    void flushPendingSaves(closing.map((f) => f.path));
    set((state) => ({
      openFiles: state.openFiles.filter((f) => f.path === keepPath),
      activeFilePath: keepPath,
    }));
  },

  // Closes every tab after `path`. If the active tab was closed, `path` becomes active.
  closeFilesToRight: (filePath) => {
    const { openFiles, activeFilePath } = get();
    const idx = openFiles.findIndex((f) => f.path === filePath);
    if (idx === -1 || idx === openFiles.length - 1) return;
    const closing = openFiles.slice(idx + 1);
    void flushPendingSaves(closing.map((f) => f.path));
    const kept = openFiles.slice(0, idx + 1);
    const activeClosed = closing.some((f) => f.path === activeFilePath);
    set({ openFiles: kept, activeFilePath: activeClosed ? filePath : activeFilePath });
  },

  setActiveFile: (path) => set({ activeFilePath: path }),

  updateFileContent: (filePath, content) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.path === filePath ? { ...f, content } : f,
      ),
    })),

  setSidebarWidth: (width) => set({ sidebarWidth: width }),
}));
