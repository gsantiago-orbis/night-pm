import { useCallback, useEffect, useState } from 'react';
import { ArrowCounterClockwise } from '@phosphor-icons/react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ArchivedTask } from '../../types';

interface ArchivedDialogProps {
  onClose: () => void;
  /** Called after a task was put back, so the board can say so. */
  onRestored: (title: string) => void;
}

/** Tasks deleted from the board live in .archive/tasks; this lists them and puts them back. */
export function ArchivedDialog({ onClose, onRestored }: ArchivedDialogProps) {
  const [items, setItems] = useState<ArchivedTask[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState<string | null>(null);

  const load = useCallback(() => {
    window.appAPI.tasks.listArchived().then(setItems, (err: unknown) => setError(err instanceof Error ? err.message : 'Could not read the archive.'));
  }, []);
  useEffect(load, [load]);

  async function restore(item: ArchivedTask) {
    setBusy(`${item.scope}:${item.file}`);
    setError(null);
    setRestored(null);
    try {
      const result = await window.appAPI.tasks.restore({ scope: item.scope, file: item.file });
      if (!result.ok) setError(result.error);
      else {
        setRestored(item.title);
        onRestored(item.title);
        load();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore the task.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85vh] w-[calc(100vw-4rem)] overflow-y-auto sm:max-w-3xl [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Archived tasks</DialogTitle>
          <DialogDescription>Deleted tasks are kept in the .archive/tasks folder. Restore one to put it back on the board.</DialogDescription>
        </DialogHeader>

        {restored && <p role="status" className="rounded-md bg-tone-green/10 px-3 py-2 text-xs text-foreground">Restored “{restored}” to the board.</p>}
        {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}

        {items === null ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nothing has been deleted.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={`${item.scope}:${item.file}`} className="flex items-center gap-3 rounded-lg border border-border p-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium text-foreground">{item.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[item.assignee, item.due && `due ${item.due.slice(0, 10)}`, item.scope === 'team' ? 'Team' : '', `deleted ${formatDistanceToNow(parseISO(item.archivedAt), { addSuffix: true })}`].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void restore(item)}>
                  <ArrowCounterClockwise size={13} /> Restore
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
