import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { diffVersions, suggestPicks, type ConflictKey, type Pick, type TaskConflict } from '../../../shared/conflict';
import { wordDiff } from '../../../shared/word-diff';
import { trashLabel } from '../../lib/platform';
import { DiffText } from './DiffText';

interface ConflictDialogProps {
  conflicts: TaskConflict[];
  onClose: () => void;
}

const when = (iso: string) => (iso ? iso.slice(0, 16).replace('T', ' ') : 'unknown');
const shown = (text: string) => (text === '' ? '(empty)' : text);

/** Settle two copies of one task that a sync tool kept: choose per field, merge into one file, move the other to the Trash. */
export function ConflictDialog({ conflicts, onClose }: ConflictDialogProps) {
  const current = conflicts[0];
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sync conflict</DialogTitle>
          <DialogDescription>
            {current ? `${conflicts.length} ${conflicts.length === 1 ? 'task has' : 'tasks have'} two copies, usually because two people edited it at once.` : 'No conflicts left.'}
          </DialogDescription>
        </DialogHeader>
        {current ? (
          <ConflictForm key={`${current.scope}:${current.id}:${current.a.hash}:${current.b.hash}`} conflict={current} />
        ) : (
          <div className="flex justify-end"><Button onClick={onClose}>Done</Button></div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ConflictForm({ conflict }: { conflict: TaskConflict }) {
  const { a, b } = conflict;
  const diffs = diffVersions(a, b);
  const [picks, setPicks] = useState<Record<ConflictKey, Pick>>(() => suggestPicks(a, b));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Single-value and text fields mark the words that differ between the copies; lists show whole entries. */
  function inlineFor(d: (typeof diffs)[number], side: 'a' | 'b') {
    if (d.kind === 'list' || !d.a || !d.b) return shown(side === 'a' ? d.a : d.b);
    const w = wordDiff(d.a, d.b);
    return <DiffText segments={side === 'a' ? w.old : w.new} side={side === 'a' ? 'old' : 'new'} />;
  }

  async function resolve() {
    setBusy(true);
    setError(null);
    try {
      const result = await window.appAPI.tasks.resolveConflict({ scope: conflict.scope, id: conflict.id, fileA: a.file, fileB: b.file, hashA: a.hash, hashB: b.hash, picks });
      if (!result.ok) setError(result.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve the conflict.');
    } finally {
      setBusy(false);
    }
  }

  const column = (label: 'A' | 'B', task: typeof a) => (
    <div className="rounded-md border border-border p-2 text-xs">
      <div className="font-semibold">Version {label}{label === 'A' ? ' (kept file)' : ''}</div>
      <div className="font-mono text-[11px] text-foreground">{task.file}</div>
      <div className="text-muted-foreground">Last edited {when(task.updated)}</div>
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-foreground">{a.title}</p>
      <div className="grid grid-cols-2 gap-3">{column('A', a)}{column('B', b)}</div>

      {diffs.length === 0 ? (
        <p className="rounded-md bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">The two copies say exactly the same thing. Resolving keeps {a.file} and moves {b.file} to the {trashLabel.replace('Move to ', '')}.</p>
      ) : (
        <div className="space-y-2" role="group" aria-label="Differences">
          {diffs.map((d) => (
            <fieldset key={d.key} className="min-w-0 rounded-md border border-border p-2">
              <legend className="px-1 text-xs font-medium">{d.label}</legend>
              <div className={cn('grid gap-2', d.kind === 'list' ? 'grid-cols-3' : 'grid-cols-2')}>
                {(['a', 'b', ...(d.kind === 'list' ? (['both'] as const) : [])] as Pick[]).map((p) => (
                  <label key={p} className={cn('cursor-pointer rounded-md border p-2 text-xs', picks[d.key] === p ? 'border-primary bg-primary/5' : 'border-border')}>
                    <span className="mb-1 flex items-center gap-1.5 font-medium">
                      <input type="radio" name={`pick-${d.key}`} checked={picks[d.key] === p} onChange={() => setPicks((cur) => ({ ...cur, [d.key]: p }))} aria-label={`${d.label}: ${p === 'both' ? 'keep both' : `version ${p.toUpperCase()}`}`} />
                      {p === 'both' ? 'Keep both' : `Version ${p.toUpperCase()}`}
                    </span>
                    {p !== 'both' && <span className="block max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-muted-foreground">{inlineFor(d, p)}</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}

      {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] text-muted-foreground">{b.file} goes to the {trashLabel.replace('Move to ', '')}, so it can be restored.</span>
        <Button disabled={busy} onClick={() => void resolve()}>Merge into {a.file}</Button>
      </div>
    </div>
  );
}
