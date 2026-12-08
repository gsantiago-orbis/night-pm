import { useState, useCallback } from 'react';
import { CaretRight, CaretDown, File, Folder, FolderOpen, FileText, Crosshair, X } from '@phosphor-icons/react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { FileIcon } from '@/components/ui/FileIcon';
import { Input } from '@/components/ui/input';
import { useAppStore } from '../../store';
import { cn } from '@/lib/utils';
import { copyText } from '../../lib/clipboard';
import { opensExternally } from '../../lib/file-types';
import { dirname, isSameOrInside, joinPath } from '../../lib/paths';
import { relativeToRoots } from '../../../shared/roots';
import { revealLabel, trashLabel } from '../../lib/platform';
import type { DirEntry } from '../../types';
import { BRAND } from '../../../brand';

interface FileTreeProps {
  entries: DirEntry[];
  depth: number;
  basePath: string;
  onRefresh: () => void;
}

export function FileTree({ entries, depth, onRefresh }: FileTreeProps) {
  return (
    <div>
      {entries.map((entry) => (
        <FileTreeItem key={entry.path} entry={entry} depth={depth} onRefresh={onRefresh} />
      ))}
    </div>
  );
}

interface FileTreeItemProps {
  entry: DirEntry;
  depth: number;
  onRefresh: () => void;
}

function FileTreeItem({ entry, depth, onRefresh }: FileTreeItemProps) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<DirEntry[]>([]);
  const [renaming, setRenaming] = useState(false);
  const [renameTo, setRenameTo] = useState(entry.name);
  const [menuIsProject, setMenuIsProject] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState<'file' | 'doc' | 'folder' | 'project' | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const openFile = useAppStore((s) => s.openFile);
  const activeFilePath = useAppStore((s) => s.activeFilePath);
  const selectedProjectPath = useAppStore((s) => s.selectedProjectPath);
  const setSelectedProject = useAppStore((s) => s.setSelectedProject);
  const rootPaths = useAppStore((s) => s.rootPaths);

  const isSelectedProject = entry.isDirectory && entry.path === selectedProjectPath;

  const toggleExpand = useCallback(async () => {
    if (!entry.isDirectory) return;
    if (!expanded) {
      try {
        const entries = await window.appAPI.fs.readDir(entry.path);
        setChildren(entries);
      } catch (err) {
        console.error('Failed to read dir:', err);
      }
    }
    setExpanded(!expanded);
  }, [entry, expanded]);

  async function handleClick(e: React.MouseEvent) {
    if (entry.isDirectory) {
      // The second click of a double-click must not toggle again (it would undo the first).
      if (e.detail > 1) return;
      await toggleExpand();
    } else if (opensExternally(entry.name)) {
      await openWithDefaultApp();
    } else {
      try {
        const content = await window.appAPI.fs.readFile(entry.path);
        openFile({ path: entry.path, name: entry.name, content });
      } catch (err) {
        console.error('Failed to read file:', err);
      }
    }
  }

  // Only project folders can become active; for any other folder the double-click is just the
  // expand/collapse already performed by the first click. The main process validates as well.
  async function activateProject() {
    try {
      if (await window.appAPI.app.setActiveProject(entry.path)) setSelectedProject(entry.path);
    } catch (err) {
      console.error('Failed to set active project:', err);
    }
  }

  async function handleDoubleClick() {
    if (entry.isDirectory) await activateProject();
  }

  /** Run an IPC call that reports `{ ok, error }`; show the message under the row when it fails. */
  async function report(action: Promise<{ ok: boolean; error?: string }>) {
    try {
      const result = await action;
      setNotice(result.ok ? null : (result.error ?? 'The action failed.'));
      return result.ok;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'The action failed.');
      return false;
    }
  }

  const openWithDefaultApp = () => report(window.appAPI.shell.openPath(entry.path));

  // Radix opens the menu on its own; resolve whether a folder is a project as it opens.
  async function handleMenuOpenChange(open: boolean) {
    if (!open || !entry.isDirectory) return;
    try {
      setMenuIsProject(await window.appAPI.project.isProject(entry.path));
    } catch {
      setMenuIsProject(false);
    }
  }

  /** Close tabs for the item (and, for a folder, everything below it) first: closing flushes pending edits, so nothing is written back afterwards. */
  function closeTabsFor(target: string) {
    const { openFiles, closeFile } = useAppStore.getState();
    for (const file of openFiles) if (isSameOrInside(target, file.path)) closeFile(file.path);
  }

  async function handleDelete() {
    setConfirmingDelete(false);
    closeTabsFor(entry.path);
    if (await report(window.appAPI.shell.trashItem(entry.path))) onRefresh();
  }

  async function handleDuplicate() {
    try {
      const result = await window.appAPI.fs.duplicate(entry.path);
      setNotice(result.ok ? null : (result.error ?? 'Could not duplicate the file.'));
      if (result.ok) onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not duplicate the file.');
    }
  }

  async function copyPath(relative: boolean) {
    const ok = await copyText(relative ? relativeToRoots(rootPaths, entry.path) : entry.path);
    setNotice(ok ? null : 'Could not copy to the clipboard.');
  }

  function startRename() {
    setRenameTo(entry.name);
    setRenaming(true);
  }

  async function handleRename() {
    const name = renameTo.trim();
    if (!name || name === entry.name) { setRenaming(false); return; }
    if (/[\\/]/.test(name)) { setNotice('A name cannot contain / or \\.'); return; }
    // The old path would be written again by an open editor's autosave, leaving a stray copy.
    closeTabsFor(entry.path);
    try {
      await window.appAPI.fs.rename(entry.path, joinPath(dirname(entry.path), name));
      setRenaming(false);
      setNotice(null);
      onRefresh();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to rename.');
    }
  }

  function handleRowKeyDown(e: React.KeyboardEvent) {
    if (e.target !== e.currentTarget || renaming) return;
    if (e.key === 'F2') { e.preventDefault(); startRename(); }
    else if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) { e.preventDefault(); setConfirmingDelete(true); }
    else if (e.key === 'Enter') { e.preventDefault(); void handleClick(e as unknown as React.MouseEvent); }
  }

  async function startCreating(type: 'file' | 'doc' | 'folder' | 'project') {
    if (!entry.isDirectory) return;
    setCreating(type);
    setNewItemName('');
    if (!expanded) {
      try {
        const entries = await window.appAPI.fs.readDir(entry.path);
        setChildren(entries);
      } catch (err) {
        console.error('Failed to read dir:', err);
      }
      setExpanded(true);
    }
  }

  async function commitCreate() {
    if (!newItemName.trim() || !creating) { setCreating(null); return; }
    try {
      if (creating === 'file') {
        await window.appAPI.fs.createFile(`${entry.path}/${newItemName}`, '');
      } else if (creating === 'doc') {
        const docName = newItemName.endsWith('.md') ? newItemName : `${newItemName}.md`;
        const title = newItemName.replace(/\.md$/, '');
        await window.appAPI.fs.createFile(`${entry.path}/${docName}`, `# ${title}\n\n`);
      } else if (creating === 'folder') {
        await window.appAPI.fs.createDir(`${entry.path}/${newItemName}`);
      } else if (creating === 'project') {
        const projectPath = await window.appAPI.project.scaffold(entry.path, newItemName);
        if (await window.appAPI.app.setActiveProject(projectPath)) setSelectedProject(projectPath);
      }
      setChildren(await window.appAPI.fs.readDir(entry.path));
    } catch (err) {
      console.error(`Failed to create ${creating}:`, err);
    }
    setCreating(null);
  }

  const refreshChildren = useCallback(async () => {
    if (entry.isDirectory && expanded) {
      try {
        const entries = await window.appAPI.fs.readDir(entry.path);
        setChildren(entries);
      } catch (err) {
        console.error('Failed to refresh children:', err);
      }
    }
    onRefresh();
  }, [entry.isDirectory, entry.path, expanded, onRefresh]);

  const isActive = activeFilePath === entry.path;
  const paddingLeft = 12 + depth * 16;

  return (
    <div>
      <ContextMenu onOpenChange={(open) => void handleMenuOpenChange(open)}>
        <ContextMenuTrigger asChild>
          <div
            role="treeitem"
            aria-selected={isActive}
            aria-expanded={entry.isDirectory ? expanded : undefined}
            tabIndex={0}
            className={cn(
              'flex items-center gap-1 py-0.5 pr-2 cursor-pointer select-none text-[13px] hover:bg-accent/50 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring',
              isSelectedProject && 'bg-primary/10 text-primary border-l-2 border-l-primary',
              !isSelectedProject && isActive && 'bg-accent text-accent-foreground',
              !isSelectedProject && !isActive && 'text-muted-foreground',
            )}
            style={{ paddingLeft: isSelectedProject ? paddingLeft - 2 : paddingLeft }}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
            onKeyDown={handleRowKeyDown}
          >
            {entry.isDirectory ? (
              <>
                {expanded ? <CaretDown size={14} className="shrink-0" /> : <CaretRight size={14} className="shrink-0" />}
                {isSelectedProject ? (
                  <Crosshair size={14} className="text-primary shrink-0" weight="bold" />
                ) : expanded ? (
                  <FolderOpen size={14} className="text-tone-yellow shrink-0" weight="duotone" />
                ) : (
                  <Folder size={14} className="text-tone-yellow shrink-0" weight="duotone" />
                )}
              </>
            ) : (
              <>
                <span className="w-[14px] shrink-0" />
                <FileIcon name={entry.name} />
              </>
            )}
            {renaming ? (
              <Input
                value={renameTo}
                onChange={(e) => setRenameTo(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleRename(); if (e.key === 'Escape') setRenaming(false); }}
                onBlur={() => void handleRename()}
                onFocus={(e) => {
                  // Select the name without its extension, as VS Code does.
                  const dot = entry.isDirectory ? -1 : entry.name.lastIndexOf('.');
                  e.currentTarget.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
                }}
                className="h-5 text-xs flex-1 px-1"
                autoFocus
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span className={cn('truncate', isSelectedProject && 'font-semibold')}>{entry.name}</span>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {entry.isDirectory && !isSelectedProject && (
            <>
              <ContextMenuItem
                disabled={!menuIsProject}
                title={menuIsProject ? undefined : `Not a project: this folder has no ${BRAND.projectFile}. Use New Project to create one.`}
                onSelect={() => void activateProject()}
              >
                <Crosshair size={14} /> Set as Active Project
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          {entry.isDirectory ? (
            <>
              <ContextMenuItem onSelect={() => void startCreating('doc')}>New Doc</ContextMenuItem>
              <ContextMenuItem onSelect={() => void startCreating('file')}>New File</ContextMenuItem>
              <ContextMenuItem onSelect={() => void startCreating('folder')}>New Folder</ContextMenuItem>
              <ContextMenuItem onSelect={() => void startCreating('project')}>New Project</ContextMenuItem>
            </>
          ) : (
            <>
              {!opensExternally(entry.name) && <ContextMenuItem onSelect={() => void handleClick({ detail: 1 } as React.MouseEvent)}>Open</ContextMenuItem>}
              <ContextMenuItem onSelect={() => void openWithDefaultApp()}>Open in Default App</ContextMenuItem>
            </>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => void report(window.appAPI.shell.showItemInFolder(entry.path).then((ok) => ({ ok, error: 'Could not reveal the item.' })))}>
            {revealLabel}
          </ContextMenuItem>
          {!entry.isDirectory && <ContextMenuItem onSelect={() => void handleDuplicate()}>Duplicate</ContextMenuItem>}
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => void copyPath(false)}>Copy Path</ContextMenuItem>
          <ContextMenuItem onSelect={() => void copyPath(true)}>Copy Relative Path</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem shortcut="F2" onSelect={startRename}>Rename</ContextMenuItem>
          <ContextMenuItem destructive shortcut="Del" onSelect={() => setConfirmingDelete(true)}>Delete</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <Dialog open={confirmingDelete} onOpenChange={setConfirmingDelete}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete {entry.isDirectory ? 'folder' : 'file'}?</DialogTitle>
            <DialogDescription>
              {entry.isDirectory
                ? `"${entry.name}" and everything inside it will be moved to the ${trashLabel.replace('Move to ', '')}.`
                : `"${entry.name}" will be moved to the ${trashLabel.replace('Move to ', '')}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setConfirmingDelete(false)}>Cancel</Button>
            <Button variant="destructive" size="sm" onClick={() => void handleDelete()} autoFocus>{trashLabel}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {notice && (
        <button
          type="button"
          role="alert"
          title="Dismiss"
          onClick={() => setNotice(null)}
          className="flex w-full items-start gap-1 py-1 pr-2 text-left text-[11px] text-destructive hover:bg-destructive/10"
          style={{ paddingLeft: paddingLeft + 18 }}
        >
          <span className="flex-1">{notice}</span>
          <X size={10} className="mt-0.5 shrink-0" />
        </button>
      )}

      {expanded && (
        <>
          {creating && (
            <div
              className="flex items-center gap-1 py-0.5 pr-2"
              style={{ paddingLeft: 12 + (depth + 1) * 16 }}
            >
              <span className="w-[14px] shrink-0" />
              {creating === 'doc' ? (
                <FileText size={14} className="text-muted-foreground shrink-0" />
              ) : creating === 'file' ? (
                <File size={14} className="text-muted-foreground shrink-0" />
              ) : (
                <Folder size={14} className="text-tone-yellow shrink-0" weight="duotone" />
              )}
              <Input
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') commitCreate(); if (e.key === 'Escape') setCreating(null); }}
                onBlur={commitCreate}
                className="h-5 text-xs flex-1 px-1"
                autoFocus
                placeholder={creating === 'doc' ? 'doc name' : creating === 'file' ? 'filename' : creating === 'folder' ? 'folder name' : 'project name'}
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          )}
          {children.length > 0 && (
            <FileTree entries={children} depth={depth + 1} basePath={entry.path} onRefresh={refreshChildren} />
          )}
        </>
      )}
    </div>
  );
}
