import { PushPin, X } from '@phosphor-icons/react';
import { ContextMenu } from 'radix-ui';
import { Button } from '@/components/ui/button';
import { useAppStore } from '../../store';
import { cn } from '@/lib/utils';
import { copyText } from '../../lib/clipboard';
import { relativePath } from '../../lib/paths';

const itemClass =
  'flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-xs outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

const revealLabel = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac') ? 'Reveal in Finder' : 'Show in File Explorer';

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
  const rootPath = useAppStore((s) => s.rootPath);

  return (
    <div role="tablist" className="flex bg-sidebar border-b border-border overflow-x-auto">
      {openFiles.map((file, index) => {
        const isActive = file.path === activeFilePath;
        const isPinned = pinnedPaths.includes(file.path);
        return (
          <ContextMenu.Root key={file.path}>
            <ContextMenu.Trigger asChild>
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
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className="z-50 min-w-[10rem] rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
                <ContextMenu.Item className={itemClass} onSelect={() => closeFile(file.path)}>
                  Close
                </ContextMenu.Item>
                <ContextMenu.Item
                  className={itemClass}
                  disabled={openFiles.length < 2}
                  onSelect={() => closeOtherFiles(file.path)}
                >
                  Close Others
                </ContextMenu.Item>
                <ContextMenu.Item
                  className={itemClass}
                  disabled={index === 0}
                  onSelect={() => closeFilesToLeft(file.path)}
                >
                  Close to the Left
                </ContextMenu.Item>
                <ContextMenu.Item
                  className={itemClass}
                  disabled={index === openFiles.length - 1}
                  onSelect={() => closeFilesToRight(file.path)}
                >
                  Close to the Right
                </ContextMenu.Item>
                <ContextMenu.Item className={itemClass} onSelect={() => closeSavedFiles()}>
                  Close Saved
                </ContextMenu.Item>
                <ContextMenu.Item className={itemClass} onSelect={() => closeAllFiles()}>
                  Close All
                </ContextMenu.Item>
                <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
                <ContextMenu.Item className={itemClass} onSelect={() => void copyText(file.path)}>
                  Copy Path
                </ContextMenu.Item>
                <ContextMenu.Item className={itemClass} onSelect={() => void copyText(relativePath(rootPath, file.path))}>
                  Copy Relative Path
                </ContextMenu.Item>
                <ContextMenu.Item className={itemClass} onSelect={() => void window.appAPI.shell.showItemInFolder(file.path)}>
                  {revealLabel}
                </ContextMenu.Item>
                <ContextMenu.Separator className="-mx-1 my-1 h-px bg-border" />
                <ContextMenu.Item className={itemClass} onSelect={() => togglePin(file.path)}>
                  {isPinned ? 'Unpin Tab' : 'Pin Tab'}
                </ContextMenu.Item>
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
        );
      })}
    </div>
  );
}
