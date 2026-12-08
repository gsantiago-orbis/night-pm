import { PushPin, X } from '@phosphor-icons/react';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { FileIcon } from '@/components/ui/FileIcon';
import { Button } from '@/components/ui/button';
import { useAppStore } from '../../store';
import { cn } from '@/lib/utils';
import { copyText } from '../../lib/clipboard';
import { relativeToRoots } from '../../../shared/roots';
import { revealLabel } from '../../lib/platform';


export function TabBar() {
  const openFiles = useAppStore((s) => s.openFiles);
  const activeFilePath = useAppStore((s) => s.activeFilePath);
  const setActiveFile = useAppStore((s) => s.setActiveFile);
  const closeFile = useAppStore((s) => s.closeFile);
  const closeAllFiles = useAppStore((s) => s.closeAllFiles);
  const closeOtherFiles = useAppStore((s) => s.closeOtherFiles);
  const closeFilesToLeft = useAppStore((s) => s.closeFilesToLeft);
  const closeFilesToRight = useAppStore((s) => s.closeFilesToRight);
  const closeSavedFiles = useAppStore((s) => s.closeSavedFiles);
  const togglePin = useAppStore((s) => s.togglePin);
  const pinnedPaths = useAppStore((s) => s.pinnedPaths);
  const rootPaths = useAppStore((s) => s.rootPaths);

  return (
    <div role="tablist" className="flex bg-sidebar border-b border-border overflow-x-auto">
      {openFiles.map((file, index) => {
        const isActive = file.path === activeFilePath;
        const isPinned = pinnedPaths.includes(file.path);
        return (
          <ContextMenu key={file.path}>
            <ContextMenuTrigger asChild>
              <div
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                className={cn(
                  'group flex items-center gap-1.5 px-3 py-2 text-xs cursor-pointer border-r border-border select-none shrink-0 border-t-2',
                  isActive
                    ? 'bg-background text-foreground border-t-primary'
                    : 'bg-sidebar text-muted-foreground hover:bg-secondary/50 border-t-transparent',
                )}
                onClick={() => setActiveFile(file.path)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveFile(file.path);
                  }
                }}
                // Middle-click closes (VS Code / browser convention). mousedown is
                // suppressed so Windows does not start autoscroll.
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    closeFile(file.path);
                  }
                }}
              >
                <FileIcon name={file.name} size={13} />
                <span className="truncate max-w-[150px]">{file.name}</span>
                {isPinned && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Unpin ${file.name}`}
                    className="h-4 w-4 p-0 text-primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePin(file.path);
                    }}
                  >
                    <PushPin size={12} weight="fill" />
                  </Button>
                )}
                {!isPinned && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Close ${file.name}`}
                    className="h-4 w-4 p-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeFile(file.path);
                    }}
                  >
                    <X size={12} />
                  </Button>
                )}
              </div>
            </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onSelect={() => closeFile(file.path)}>
                  Close
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={openFiles.length < 2}
                  onSelect={() => closeOtherFiles(file.path)}
                >
                  Close Others
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index === 0}
                  onSelect={() => closeFilesToLeft(file.path)}
                >
                  Close to the Left
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index === openFiles.length - 1}
                  onSelect={() => closeFilesToRight(file.path)}
                >
                  Close to the Right
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => closeSavedFiles()}>
                  Close Saved
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => closeAllFiles()}>
                  Close All
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => void copyText(file.path)}>
                  Copy Path
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void copyText(relativeToRoots(rootPaths, file.path))}>
                  Copy Relative Path
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void window.appAPI.shell.showItemInFolder(file.path)}>
                  {revealLabel}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void window.appAPI.shell.openPath(file.path)}>
                  Open in Default App
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => togglePin(file.path)}>
                  {isPinned ? 'Unpin Tab' : 'Pin Tab'}
                </ContextMenuItem>
              </ContextMenuContent>
          </ContextMenu>
        );
      })}
    </div>
  );
}
