import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { StatusDef } from '../../../shared/tasks';
import { StatusesEditor, cleanStatuses, hasEmptyLabel } from './StatusesEditor';

interface StatusesDialogProps {
  statuses: readonly StatusDef[];
  onClose: () => void;
  /** Called after the file was written. */
  onSaved: (path: string) => void;
}

/** Edit the board's columns: names, colours and order. Saves to tasksConfig.json, which everyone sharing the folder then sees. */
export function StatusesDialog({ statuses, onClose, onSaved }: StatusesDialogProps) {
  const [rows, setRows] = useState<StatusDef[]>(() => statuses.map((s) => ({ ...s })));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await window.appAPI.tasks.saveConfig({ statuses: cleanStatuses(rows) });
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
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
          <StatusesEditor rows={rows} onChange={setRows} />
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={saving || hasEmptyLabel(rows)} onClick={() => void save()}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
