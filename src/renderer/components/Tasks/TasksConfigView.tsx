import { useState } from 'react';
import { Kanban, WarningCircle } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { parseTasksConfig, type StatusDef } from '../../../shared/tasks';
import type { OpenFile } from '../../types';
import { StatusesEditor, cleanStatuses, hasEmptyLabel } from './StatusesEditor';
import { statusBadge, statusDot } from './status-style';

/** Keep every key of the file except `statuses`, so settings added later survive a save here. */
export function withStatuses(content: string | undefined, statuses: StatusDef[]): string {
  let base: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(content || '{}');
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) base = parsed as Record<string, unknown>;
  } catch {
    // An unreadable file is replaced by a valid one.
  }
  return `${JSON.stringify({ ...base, statuses }, null, 2)}\n`;
}

/**
 * The view for tasksConfig.json: edit the board's statuses (name, colour, order) with a live preview of the columns.
 * The file stays the source of truth; an outside edit replaces what is shown here.
 */
export function TasksConfigView({ file }: { file: OpenFile }) {
  const parsed = parseTasksConfig(file.content ?? null);
  // Edits belong to the content they started from; when the file changes on disk the file wins again.
  const [draft, setDraft] = useState<{ base: string | undefined; rows: StatusDef[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const editing = draft !== null && draft.base === file.content;
  const rows = editing ? draft.rows : parsed.statuses;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await window.appAPI.fs.writeFile(file.path, withStatuses(file.content, cleanStatuses(rows)));
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the file.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Kanban size={20} className="text-primary" weight="duotone" />
          <h2 className="text-lg font-semibold text-foreground">Task board settings</h2>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="h-7 text-xs" aria-pressed={showJson} onClick={() => setShowJson((v) => !v)}>{showJson ? 'Hide JSON' : 'Show JSON'}</Button>
          <Button variant="outline" size="sm" className="h-7 text-xs" disabled={!editing} onClick={() => setDraft(null)}>Revert</Button>
          <Button size="sm" className="h-7 text-xs" disabled={!editing || saving || hasEmptyLabel(rows)} onClick={() => void save()}>Save</Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Statuses are the columns of the Tasks board, in this order. This file is shared by everyone who opens this project or team folder. To do and Done cannot be removed.
      </p>

      {parsed.warnings.length > 0 && (
        <div role="status" className="rounded-md border border-border bg-tone-yellow/10 px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium text-foreground"><WarningCircle size={14} className="text-tone-yellow" weight="fill" /> The file has problems. Saving writes a clean copy.</div>
          <ul className="mt-1 space-y-0.5 pl-5 text-muted-foreground">{parsed.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <section aria-label="Preview" className="flex gap-2 overflow-x-auto rounded-md border border-border bg-secondary/30 p-2">
        {rows.map((row) => {
          const dot = statusDot(row);
          const badge = statusBadge(row);
          return (
            <div key={row.id} className="flex min-w-28 flex-col gap-1.5 rounded-md border border-border bg-card px-2 py-1.5">
              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground"><span className={cn('h-2 w-2 rounded-full', dot.className)} style={dot.style} aria-hidden="true" />{row.label || row.id}</span>
              <span className={cn('w-fit rounded px-1.5 py-0.5 text-[11px] font-semibold', badge.className)} style={badge.style}>{row.label || row.id}</span>
            </div>
          );
        })}
      </section>

      <StatusesEditor rows={rows} onChange={(next) => setDraft({ base: file.content, rows: next })} />
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {showJson && <pre aria-label="File contents" className="overflow-auto rounded-md border border-border bg-secondary/40 p-3 text-xs">{file.content}</pre>}
    </div>
  );
}
