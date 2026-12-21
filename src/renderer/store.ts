import { create } from 'zustand';
import type { OpenFile, DirEntry } from './types';
import { flushPendingSaves, hasPendingSave } from './pendingSaves';

interface AppState {
  /** Set when a notification asked for the proposals list; the Tasks view opens it and clears this. */
  proposalsRequested: boolean;
  requestProposals: (requested: boolean) => void;
  /** A notification, the sidebar or the shortcut asked for the inbox; the Tasks board shows it until closed. */
  inboxRequested: boolean;
  requestInbox: (requested: boolean) => void;
  /** The folders scanned for projects, in sidebar order. Each is a root; there can be several. */
  rootPaths: string[];
  selectedProjectPath: string | null;
  projectPaths: string[];
  openFiles: OpenFile[];
  activeFilePath: string | null;
  /** Pinned tabs sit first, keep their place, and survive every bulk close. */
  pinnedPaths: string[];
  /** The top-level entries of each root, by root path. */
  fileTrees: Record<string, DirEntry[]>;
  sidebarWidth: number;

  setRootPaths: (paths: string[]) => void;
  setSelectedProject: (path: string | null) => void;
  setProjectPaths: (paths: string[]) => void;
  setFileTree: (root: string, tree: DirEntry[]) => void;
  openFile: (file: OpenFile) => void;
  closeFile: (path: string) => void;
  closeAllFiles: () => void;
  closeOtherFiles: (keepPath: string) => void;
  closeFilesToLeft: (path: string) => void;
  closeFilesToRight: (path: string) => void;
  closeSavedFiles: () => void;
  togglePin: (path: string) => void;
  setActiveFile: (path: string | null) => void;
  updateFileContent: (path: string, content: string) => void;
  setSidebarWidth: (width: number) => void;
}

type SetState = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void;

/**
 * Close every unpinned tab for which `shouldClose` is true, after flushing their pending saves.
 * `anchor` must be an open tab (else nothing happens). `keep` is activated when the active tab closes;
 * otherwise the anchor, else the first tab left, else nothing.
 */
function closeWhere(
  get: () => AppState,
  set: SetState,
  shouldClose: (file: OpenFile, index: number, all: OpenFile[]) => boolean,
  opts: { anchor?: string; keep?: string } = {},
) {
  const { openFiles, pinnedPaths, activeFilePath } = get();
  if (opts.anchor !== undefined && !openFiles.some((f) => f.path === opts.anchor)) return;
  const pinned = new Set(pinnedPaths);
  const closing = openFiles.filter((f, i, all) => !pinned.has(f.path) && shouldClose(f, i, all));
  if (closing.length === 0) {
    if (openFiles.length === 0 && activeFilePath !== null) set({ activeFilePath: null });
    return;
  }
  void flushPendingSaves(closing.map((f) => f.path));
  const gone = new Set(closing.map((f) => f.path));
  const kept = openFiles.filter((f) => !gone.has(f.path));
  const activeClosed = activeFilePath === null || gone.has(activeFilePath);
  const nextActive = activeClosed ? (opts.keep ?? opts.anchor ?? kept[0]?.path ?? null) : activeFilePath;
  set({ openFiles: kept, activeFilePath: kept.length === 0 ? null : nextActive });
}

export const useAppStore = create<AppState>((set, get) => ({
  proposalsRequested: false,
  requestProposals: (requested) => set({ proposalsRequested: requested }),
  inboxRequested: false,
  requestInbox: (requested) => set({ inboxRequested: requested }),
  rootPaths: [],
  selectedProjectPath: null,
  projectPaths: [],
  openFiles: [],
  activeFilePath: null,
  pinnedPaths: [],
  fileTrees: {},
  sidebarWidth: 260,

  // A root that is no longer listed loses its tree, so a removed folder leaves nothing behind.
  setRootPaths: (paths) =>
    set((state) => ({
      rootPaths: paths,
      fileTrees: Object.fromEntries(Object.entries(state.fileTrees).filter(([root]) => paths.includes(root))),
    })),
  setSelectedProject: (path) => set({ selectedProjectPath: path }),
  setProjectPaths: (paths) => set({ projectPaths: paths }),
  setFileTree: (root, tree) => set((state) => ({ fileTrees: { ...state.fileTrees, [root]: tree } })),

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
      return {
        openFiles: newFiles,
        activeFilePath: newActive,
        pinnedPaths: state.pinnedPaths.filter((p) => p !== filePath),
      };
    });
  },

  // Bulk closes below never close pinned tabs. A stale or unknown anchor path is a no-op,
  // so a stale menu can never wipe every tab.
  closeAllFiles: () => closeWhere(get, set, () => true),

  // Keeps only keepPath (and activates it).
  closeOtherFiles: (keepPath) => closeWhere(get, set, (f) => f.path !== keepPath, { anchor: keepPath, keep: keepPath }),

  closeFilesToLeft: (filePath) =>
    closeWhere(get, set, (_f, i, all) => i < all.findIndex((x) => x.path === filePath), { anchor: filePath }),

  closeFilesToRight: (filePath) =>
    closeWhere(get, set, (_f, i, all) => i > all.findIndex((x) => x.path === filePath), { anchor: filePath }),

  // "Saved" = no edit waiting to be written. Autosave makes this the tabs that are not mid-edit.
  closeSavedFiles: () => closeWhere(get, set, (f) => !hasPendingSave(f.path)),

  togglePin: (filePath) =>
    set((state) => {
      const file = state.openFiles.find((f) => f.path === filePath);
      if (!file) return {};
      const pinned = new Set(state.pinnedPaths);
      if (pinned.has(filePath)) pinned.delete(filePath);
      else pinned.add(filePath);
      const rest = state.openFiles.filter((f) => f.path !== filePath);
      const pinnedFirst = rest.filter((f) => pinned.has(f.path));
      const others = rest.filter((f) => !pinned.has(f.path));
      // Pinned tabs come first. A newly pinned tab joins the end of that group; an unpinned one leads the rest.
      const openFiles = [...pinnedFirst, file, ...others];
      return { openFiles, pinnedPaths: openFiles.filter((f) => pinned.has(f.path)).map((f) => f.path) };
    }),

  setActiveFile: (path) => set({ activeFilePath: path }),

  updateFileContent: (filePath, content) =>
    set((state) => ({
      openFiles: state.openFiles.map((f) =>
        f.path === filePath ? { ...f, content } : f,
      ),
    })),

  setSidebarWidth: (width) => set({ sidebarWidth: width }),
}));
