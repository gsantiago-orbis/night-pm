import * as React from 'react';
import { ContextMenu as Primitive } from 'radix-ui';
import { cn } from '@/lib/utils';

/** Right-click menu primitives shared by the tab bar and the file tree. */
const ContextMenu = Primitive.Root;
const ContextMenuTrigger = Primitive.Trigger;

function ContextMenuContent({ className, ...props }: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        className={cn('z-50 min-w-[11rem] rounded-md border bg-popover p-1 text-popover-foreground shadow-md', className)}
        {...props}
      />
    </Primitive.Portal>
  );
}

function ContextMenuItem({
  className,
  destructive,
  shortcut,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Item> & { destructive?: boolean; shortcut?: string }) {
  return (
    <Primitive.Item
      className={cn(
        'flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-xs outline-none',
        'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        destructive && 'text-destructive data-[highlighted]:text-destructive',
        className,
      )}
      {...props}
    >
      {children}
      {shortcut && <span className="ml-auto pl-6 text-[10px] text-muted-foreground">{shortcut}</span>}
    </Primitive.Item>
  );
}

function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof Primitive.Separator>) {
  return <Primitive.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />;
}

export { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator };
