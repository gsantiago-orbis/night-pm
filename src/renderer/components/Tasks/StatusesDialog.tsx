import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { STATUS_ID_PATTERN, type StatusDef } from '../../../shared/tasks';
import { statusDot } from './status-style';

interface StatusesDialogProps {
  statuses: readonly StatusDef[];
  onClose: () => void;
  /** Called after the file was written. */
  onSaved: (path: string) => void;
}

const REQUIRED = new Set(['todo', 'done']);

function slug(label: string, taken: Set<string>): string {
  const base = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20).replace(/-+$/, '') || 'status';
  let id = STATUS_ID_PATTERN.test(base) ? base : 'status';
  for (let n = 2; taken.has(id); n++) id = `${id.slice(0, 17)}-${n}`;
  return id;
}

/** Edit the board's columns: names, colours and order. Saves to tasksConfig.json, which everyone sharing the folder then sees. */
export function StatusesDialog({ statuses, onClose, onSaved }: StatusesDialogProps) {
  const [rows, setRows] = useState<StatusDef[]>(() => statuses.map((s) => ({ ...s })));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const patch = (i: number, change: Partial<StatusDef>) => setRows((r) => r.map((row, j) => (j === i ? { ...row, ...change } : row)));
  const move = (i: number, by: -1 | 1) => setRows((r) => {
    const j = i + by;
    if (j < 0 || j >= r.length) return r;
    const next = [...r];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const emptyLabel = rows.some((r) => !r.label.trim());

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const clean = rows.map((r) => ({ id: r.id, label: r.label.trim(), ...(r.color ? { color: r.color } : {}) }));
      const result = await window.appAPI.tasks.saveConfig({ statuses: clean });
      if (result.ok) {
        onSaved(result.path);
        onClose();
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] max-w-xl flex-col">
        <DialogHeader>
          <DialogTitle>Board statuses</DialogTitle>
          <DialogDescription>The columns of the board, in order. Saved to tasksConfig.json, so everyone sharing the folder sees the same columns. To do and Done cannot be removed.</DialogDescription>
        </DialogHeader>
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-auto" aria-label="Statuses">
          {rows.map((row, i) => {
            const dot = statusDot(row);
            return (
              <li key={row.id} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5">
                <label className="relative flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center" title="Colour">
                  <span className={cn('h-4 w-4 rounded-full ring-1 ring-border', dot.className)} style={dot.style} aria-hidden="true" />
                  <input type="color" aria-label={`Colour of ${row.label || row.id}`} value={row.color ?? '#6b7280'} onChange={(e) => patch(i, { color: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" />
                </label>
                <Input aria-label={`Name of ${row.id}`} value={row.label} maxLength={40} onChange={(e) => patch(i, { label: e.target.value })} className="h-7 flex-1 text-xs" />
                <code className="w-20 shrink-0 truncate text-[10px] text-muted-foreground" title="Stored in task files and used by agents">{row.id}</code>
                <Button variant="ghost" size="sm" className="h-6 px-1 text-[11px]" disabled={!row.color} title="Use the theme colour" onClick={() => patch(i, { color: undefined })}>Reset</Button>
                <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Move ${row.label || row.id} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></Button>
                <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Move ${row.label || row.id} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></Button>
                <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Remove ${row.label || row.id}`} disabled={REQUIRED.has(row.id)} title={REQUIRED.has(row.id) ? 'Required' : 'Remove (tasks in it move to To do)'} onClick={() => setRows((r) => r.filter((_, j) => j !== i))}><Trash size={13} /></Button>
              </li>
            );
          })}
        </ul>
        <Button variant="outline" size="sm" className="h-7 w-fit gap-1.5 text-xs" disabled={rows.length >= 20} onClick={() => setRows((r) => {
          const doneAt = r.findIndex((x) => x.id === 'done');
          const added = { id: slug('New status', new Set(r.map((x) => x.id))), label: 'New status' };
          return doneAt < 0 ? [...r, added] : [...r.slice(0, doneAt), added, ...r.slice(doneAt)];
        })}>
          <Plus size={13} /> Add status
        </Button>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={saving || emptyLabel} onClick={() => void save()}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
