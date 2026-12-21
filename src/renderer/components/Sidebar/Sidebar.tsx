import { useState, useEffect, useCallback } from 'react';
import { FolderOpen, FolderPlus, Plus, ArrowsClockwise, GearSix, Crosshair, Terminal, CalendarBlank, CheckSquare, Kanban, At, Lightning, Sun, Moon, X } from '@phosphor-icons/react';
import { useProposalCount } from '../Tasks/useTasks';
import { useInbox } from '../Tasks/useInbox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '../../store';
import { FileTree } from './FileTree';
import { useTheme } from '../../hooks/useTheme';
import { BRAND } from '../../../brand';
import { cn } from '@/lib/utils';
import { addRoot, removeRoot, rootFor, rootLabel, rootsFromKey, rootsKey, samePath } from '../../../shared/roots';

interface SidebarProps {
  onOpenSettings: () => void;
  onOpenConsole: () => void;
  onOpenAllCalendars: () => void;
  onOpenAllTodos: () => void;
  onOpenTasks?: () => void;
  onOpenInbox?: () => void;
  onOpenAllThoughts: () => void;
}

export function Sidebar({ onOpenSettings, onOpenConsole, onOpenAllCalendars, onOpenAllTodos, onOpenTasks, onOpenInbox, onOpenAllThoughts }: SidebarProps) {
  const pendingProposals = useProposalCount();
  const { unread: unreadInbox } = useInbox();
  const rootPaths = useAppStore((s) => s.rootPaths);
  const setRootPaths = useAppStore((s) => s.setRootPaths);
  const selectedProjectPath = useAppStore((s) => s.selectedProjectPath);
  const setSelectedProject = useAppStore((s) => s.setSelectedProject);
  const fileTrees = useAppStore((s) => s.fileTrees);
  const setFileTree = useAppStore((s) => s.setFileTree);
  const [newProjectName, setNewProjectName] = useState('');
  // Which root a new project goes in, when there is more than one. Empty = the default choice.
  const [newProjectRoot, setNewProjectRoot] = useState('');
  const [showNewProject, setShowNewProject] = useState(false);
  const { theme, toggleTheme } = useTheme();

  // Re-reads the tree for the root `dirPath`, or for every root when called without one.
  // One root that cannot be read (a library that is offline) does not stop the others.
  const refreshTree = useCallback(
    async (dirPath?: string) => {
      const targets = dirPath ? [dirPath] : useAppStore.getState().rootPaths;
      await Promise.all(
        targets.map(async (root) => {
          try {
            setFileTree(root, await window.appAPI.fs.readDir(root));
          } catch (err) {
            console.error(`Failed to read directory ${root}:`, err);
          }
        }),
      );
    },
    [setFileTree],
  );

  // Restore the last session once on mount. The roots are read from the store when the
  // settings arrive, so a root added in the meantime is not overwritten.
  useEffect(() => {
    window.appAPI.settings.get().then((settings) => {
      if (settings.rootPaths.length > 0 && useAppStore.getState().rootPaths.length === 0) {
        setRootPaths(settings.rootPaths);
        void refreshTree();
      }
      if (settings.selectedProjectPath) {
        const restored = settings.selectedProjectPath;
        window.appAPI.app.setActiveProject(restored).then((accepted) => {
          if (accepted) setSelectedProject(restored);
        });
      }
    });
  }, [setRootPaths, setSelectedProject, refreshTree]);

  // Watch every root. A change event names the folder that changed, so only its root is re-read.
  // Keyed by the roots' text, so a new list with the same roots does not re-subscribe.
  const watchedRoots = rootsKey(rootPaths);
  useEffect(() => {
    const roots = rootsFromKey(watchedRoots);
    for (const root of roots) window.appAPI.fs.watchDir(root);
    const cleanup = window.appAPI.fs.onDirChanged((changed) => {
      const root = rootFor(roots, changed);
      void refreshTree(root ?? undefined);
    });
    return () => {
      for (const root of roots) window.appAPI.fs.unwatchDir(root);
      cleanup();
    };
  }, [watchedRoots, refreshTree]);

  // Sync store when active project changes from main (e.g. via MCP project_set_active)
  useEffect(() => {
    const unsubscribe = window.appAPI.app.onActiveProjectChanged((projectPath) => {
      setSelectedProject(projectPath);
    });
    return unsubscribe;
  }, [setSelectedProject]);

  // Adds a folder as another root. One already listed is only re-read.
  async function handleAddDirectory(): Promise<string | null> {
    const dirPath = await window.appAPI.dialog.openDirectory();
    if (!dirPath) return null;
    const next = addRoot(useAppStore.getState().rootPaths, dirPath);
    if (next.length !== useAppStore.getState().rootPaths.length) {
      setRootPaths(next);
      await window.appAPI.settings.set({ rootPaths: next, lastProjectPath: dirPath });
    }
    // Read and report the root as it is listed, so a folder added twice (one spelling with a trailing
    // slash) refreshes the root already there instead of filing a tree under a second name.
    const listed = rootFor(useAppStore.getState().rootPaths, dirPath) ?? dirPath;
    await refreshTree(listed);
    return listed;
  }

  // Takes a root out of the sidebar. Nothing on disk is touched.
  async function handleRemoveRoot(root: string) {
    const next = removeRoot(useAppStore.getState().rootPaths, root);
    setRootPaths(next);
    await window.appAPI.settings.set({ rootPaths: next });
  }

  // A new project goes in the root picked in the form; else the root of the active project; else the first.
  function projectRoot(): string | null {
    if (newProjectRoot && rootPaths.includes(newProjectRoot)) return newProjectRoot;
    return (selectedProjectPath && rootFor(rootPaths, selectedProjectPath)) || rootPaths[0] || null;
  }

  async function handleNewProject() {
    if (!newProjectName.trim()) return;
    let targetPath = projectRoot();
    if (!targetPath) {
      targetPath = await handleAddDirectory();
      if (!targetPath) return;
    }
    try {
      const projectPath = await window.appAPI.project.scaffold(targetPath, newProjectName.trim());
      setSelectedProject(projectPath);
      await window.appAPI.app.setActiveProject(projectPath);
      setNewProjectName('');
      setShowNewProject(false);
      await refreshTree(targetPath);
    } catch (err) {
      console.error('Failed to create project:', err);
    }
  }

  // The root folder is not a tree entry, so it can be picked here when it is itself a project.
  async function handleRootDoubleClick(root: string) {
    if (await window.appAPI.app.setActiveProject(root)) setSelectedProject(root);
  }

  const selectedName = selectedProjectPath?.split('/').pop() ?? null;

  return (
    <div className="h-full bg-sidebar flex flex-col border-r border-sidebar-border">
      <div className="p-3 flex items-center gap-2 border-b border-sidebar-border">
        <span className="text-sm font-semibold text-sidebar-foreground flex-1 truncate">
          {BRAND.displayName}
        </span>
        {rootPaths.length > 0 && (
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => refreshTree()} title={rootPaths.length > 1 ? 'Refresh all folders' : 'Refresh'}>
            <ArrowsClockwise size={14} />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onOpenConsole} title="AI Console">
          <Terminal size={14} />
        </Button>
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onOpenAllCalendars} title="All Calendars">
          <CalendarBlank size={14} />
        </Button>
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onOpenAllTodos} title="All To-Dos">
          <CheckSquare size={14} />
        </Button>
        {onOpenTasks && (
          <Button variant="ghost" size="icon" className="relative h-6 w-6" onClick={onOpenTasks} title={pendingProposals > 0 ? `Tasks board (${pendingProposals} proposed change${pendingProposals === 1 ? '' : 's'} waiting)` : 'Tasks board'} aria-label="Tasks board">
            <Kanban size={14} />
            {pendingProposals > 0 && (
              <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-semibold text-primary-foreground" aria-label={`${pendingProposals} waiting`}>{pendingProposals}</span>
            )}
        {onOpenInbox && (
          <Button variant="ghost" size="icon" className="relative h-6 w-6" onClick={onOpenInbox} title={unreadInbox > 0 ? `Inbox (${unreadInbox} unread) · ⌘⇧M` : 'Inbox · ⌘⇧M'} aria-label="Inbox">
            <At size={14} />
            {unreadInbox > 0 && (
              <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-tone-red px-0.5 text-[9px] font-semibold text-white" aria-label={`${unreadInbox} unread`}>{unreadInbox > 99 ? '99+' : unreadInbox}</span>
            )}
          </Button>
        )}
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onOpenAllThoughts} title="All Thoughts">
          <Lightning size={14} />
        </Button>
        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={onOpenSettings} title="Settings">
          <GearSix size={14} />
        </Button>
      </div>

      {selectedName && (
        <div className="px-3 py-2 border-b border-sidebar-border bg-primary/5 flex items-center gap-2">
          <Crosshair size={12} className="text-primary shrink-0" />
          <span className="text-[11px] text-primary truncate">
            Active: <span className="font-semibold">{selectedName}</span>
          </span>
        </div>
      )}

      <div className="p-2 flex gap-1">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1 text-xs gap-1.5"
          onClick={() => void handleAddDirectory()}
          title="Add a folder to scan for projects. Folders you already added stay."
        >
          {rootPaths.length > 0 ? <FolderPlus size={13} /> : <FolderOpen size={13} />}
          {rootPaths.length > 0 ? 'Add Folder' : 'Open'}
        </Button>
        <Button variant="outline" size="sm" className="flex-1 text-xs gap-1.5 text-primary border-primary/30 hover:bg-primary/10" onClick={() => setShowNewProject(!showNewProject)}>
          <Plus size={13} />
          New Project
        </Button>
      </div>

      {showNewProject && (
        <div className="px-2 pb-2 space-y-1">
          {rootPaths.length > 1 && (
            <select
              aria-label="Folder for the new project"
              value={projectRoot() ?? ''}
              onChange={(e) => setNewProjectRoot(e.target.value)}
              className="h-7 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              {rootPaths.map((root) => (
                <option key={root} value={root} title={root}>{rootLabel(root)}</option>
              ))}
            </select>
          )}
          <div className="flex gap-1">
            <Input
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleNewProject()}
              placeholder="Project name..."
              className="h-7 text-xs"
              autoFocus
            />
            <Button size="sm" className="h-7 text-xs" onClick={handleNewProject}>
              Create
            </Button>
          </div>
        </div>
      )}

      <ScrollArea className="flex-1">
        {rootPaths.length > 0 ? (
          rootPaths.map((root) => {
            // Same look as an active project in the tree: tinted row, accent edge, crosshair, bold name.
            const isActiveRoot = selectedProjectPath !== null && samePath(root, selectedProjectPath);
            return (
            <section key={root} aria-label={rootLabel(root)}>
              <div
                className={cn(
                  'group flex items-center gap-1 px-2 py-1 border-y border-sidebar-border first:border-t-0',
                  isActiveRoot ? 'bg-primary/10 border-l-2 border-l-primary' : 'bg-sidebar-accent/40',
                )}
                aria-current={isActiveRoot ? 'true' : undefined}
                data-active-root={isActiveRoot ? 'true' : undefined}
              >
                {isActiveRoot && <Crosshair size={11} className="text-primary shrink-0" weight="bold" />}
                <span
                  className={cn(
                    'flex-1 truncate text-[11px] uppercase tracking-wide',
                    isActiveRoot ? 'font-bold text-primary' : 'font-semibold text-sidebar-foreground/80',
                  )}
                  title={isActiveRoot ? `${root}\nActive project` : `${root}\nDouble-click to make this folder the active project (only if it contains ${BRAND.projectFile})`}
                  onDoubleClick={() => void handleRootDoubleClick(root)}
                >
                  {rootLabel(root)}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-5 w-5 opacity-60 hover:opacity-100"
                  onClick={() => void handleRemoveRoot(root)}
                  title={`Remove ${rootLabel(root)} from the sidebar (nothing is deleted)`}
                  aria-label={`Remove ${rootLabel(root)} from the sidebar`}
                >
                  <X size={11} />
                </Button>
              </div>
              <FileTree entries={fileTrees[root] ?? []} depth={0} basePath={root} onRefresh={() => refreshTree(root)} />
            </section>
            );
          })
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-4 px-5 py-10 text-center">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-muted/60 border border-border">
              <FolderOpen size={20} className="text-muted-foreground" weight="duotone" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">No directory open</p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Open a folder to browse and manage your projects.
              </p>
            </div>
            <Button
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => void handleAddDirectory()}
            >
              <FolderOpen size={13} />
              Open Directory
            </Button>
          </div>
        )}
      </ScrollArea>

      <div className="px-3 py-2 border-t border-sidebar-border">
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-2 text-xs text-muted-foreground h-7"
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun size={14} weight="duotone" /> : <Moon size={14} weight="duotone" />}
          {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </Button>
      </div>
    </div>
  );
}
