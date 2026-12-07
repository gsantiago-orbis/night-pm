import { useState, useEffect, useCallback } from 'react';
import { FolderOpen, Plus, ArrowsClockwise, GearSix, Crosshair, Terminal, CalendarBlank, CheckSquare, Kanban, Lightning, Sun, Moon } from '@phosphor-icons/react';
import { useProposalCount } from '../Tasks/useTasks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '../../store';
import { FileTree } from './FileTree';
import { useTheme } from '../../hooks/useTheme';
import { BRAND } from '../../../brand';

interface SidebarProps {
  onOpenSettings: () => void;
  onOpenConsole: () => void;
  onOpenAllCalendars: () => void;
  onOpenAllTodos: () => void;
  onOpenTasks?: () => void;
  onOpenAllThoughts: () => void;
}

export function Sidebar({ onOpenSettings, onOpenConsole, onOpenAllCalendars, onOpenAllTodos, onOpenTasks, onOpenAllThoughts }: SidebarProps) {
  const pendingProposals = useProposalCount();
  const rootPath = useAppStore((s) => s.rootPath);
  const setRootPath = useAppStore((s) => s.setRootPath);
  const selectedProjectPath = useAppStore((s) => s.selectedProjectPath);
  const setSelectedProject = useAppStore((s) => s.setSelectedProject);
  const fileTree = useAppStore((s) => s.fileTree);
  const setFileTree = useAppStore((s) => s.setFileTree);
  const [newProjectName, setNewProjectName] = useState('');
  const [showNewProject, setShowNewProject] = useState(false);
  const { theme, toggleTheme } = useTheme();

  // Re-reads the tree for `dirPath`, or for the current root when called without one.
  const refreshTree = useCallback(
    async (dirPath?: string) => {
      const target = dirPath || useAppStore.getState().rootPath;
      if (!target) return;
      try {
        const entries = await window.appAPI.fs.readDir(target);
        setFileTree(entries);
      } catch (err) {
        console.error('Failed to read directory:', err);
      }
    },
    [setFileTree],
  );

  // Restore the last session once on mount. The root is read from the store when the
  // settings arrive, so a root opened in the meantime is not overwritten.
  useEffect(() => {
    window.appAPI.settings.get().then((settings) => {
      if (settings.lastProjectPath && !useAppStore.getState().rootPath) {
        setRootPath(settings.lastProjectPath);
        refreshTree(settings.lastProjectPath);
      }
      if (settings.selectedProjectPath) {
        const restored = settings.selectedProjectPath;
        window.appAPI.app.setActiveProject(restored).then((accepted) => {
          if (accepted) setSelectedProject(restored);
        });
      }
    });
  }, [setRootPath, setSelectedProject, refreshTree]);

  useEffect(() => {
    if (!rootPath) return;
    window.appAPI.fs.watchDir(rootPath);
    const cleanup = window.appAPI.fs.onDirChanged(() => {
      refreshTree(rootPath);
    });
    return () => {
      window.appAPI.fs.unwatchDir(rootPath);
      cleanup();
    };
  }, [rootPath, refreshTree]);

  // Sync store when active project changes from main (e.g. via MCP project_set_active)
  useEffect(() => {
    const unsubscribe = window.appAPI.app.onActiveProjectChanged((projectPath) => {
      setSelectedProject(projectPath);
    });
    return unsubscribe;
  }, [setSelectedProject]);

  async function handleOpenDirectory() {
    const dirPath = await window.appAPI.dialog.openDirectory();
    if (dirPath) {
      setRootPath(dirPath);
      await window.appAPI.settings.set({ lastProjectPath: dirPath });
      await refreshTree(dirPath);
    }
  }

  async function handleNewProject() {
    if (!newProjectName.trim()) return;
    let targetPath = rootPath;
    if (!targetPath) {
      const dirPath = await window.appAPI.dialog.openDirectory();
      if (!dirPath) return;
      targetPath = dirPath;
      setRootPath(dirPath);
      await window.appAPI.settings.set({ lastProjectPath: dirPath });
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
  async function handleRootDoubleClick() {
    if (!rootPath) return;
    if (await window.appAPI.app.setActiveProject(rootPath)) setSelectedProject(rootPath);
  }

  const selectedName = selectedProjectPath?.split('/').pop() ?? null;

  return (
    <div className="h-full bg-sidebar flex flex-col border-r border-sidebar-border">
      <div className="p-3 flex items-center gap-2 border-b border-sidebar-border">
        <span
          className="text-sm font-semibold text-sidebar-foreground flex-1 truncate"
          title={rootPath ? `Double-click to make this folder the active project (only if it contains ${BRAND.projectFile})` : undefined}
          onDoubleClick={handleRootDoubleClick}
        >
          {rootPath ? rootPath.split('/').pop() : BRAND.displayName}
        </span>
        {rootPath && (
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => refreshTree()} title="Refresh">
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
        <Button variant="secondary" size="sm" className="flex-1 text-xs gap-1.5" onClick={handleOpenDirectory}>
          <FolderOpen size={13} />
          Open
        </Button>
        <Button variant="outline" size="sm" className="flex-1 text-xs gap-1.5 text-primary border-primary/30 hover:bg-primary/10" onClick={() => setShowNewProject(!showNewProject)}>
          <Plus size={13} />
          New Project
        </Button>
      </div>

      {showNewProject && (
        <div className="px-2 pb-2">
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
        {rootPath ? (
          <FileTree entries={fileTree} depth={0} basePath={rootPath} onRefresh={refreshTree} />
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
              onClick={handleOpenDirectory}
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
