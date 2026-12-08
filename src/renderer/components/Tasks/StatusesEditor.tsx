import { ArrowDown, ArrowUp, Plus, Trash } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { STATUS_ID_PATTERN, type StatusDef } from '../../../shared/tasks';
import { statusDot } from './status-style';

const REQUIRED = new Set(['todo', 'done']);

function slug(label: string, taken: Set<string>): string {
  const base = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20).replace(/-+$/, '') || 'status';
  let id = STATUS_ID_PATTERN.test(base) ? base : 'status';
  for (let n = 2; taken.has(id); n++) id = `${id.slice(0, 17)}-${n}`;
  return id;
}

export function hasEmptyLabel(rows: readonly StatusDef[]): boolean {
  return rows.some((r) => !r.label.trim());
}

/** The cleaned list to write: trimmed labels, no empty colours. */
export function cleanStatuses(rows: readonly StatusDef[]): StatusDef[] {
  return rows.map((r) => ({ id: r.id, label: r.label.trim(), ...(r.color ? { color: r.color } : {}) }));
}

interface StatusesEditorProps {
  rows: StatusDef[];
  onChange: (rows: StatusDef[]) => void;
}

/** Rows to rename, recolour, reorder, add and remove statuses. Controlled; used by the board dialog and the tasksConfig.json view. */
export function StatusesEditor({ rows, onChange }: StatusesEditorProps) {
  const patch = (i: number, change: Partial<StatusDef>) => onChange(rows.map((row, j) => (j === i ? { ...row, ...change } : row)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  function add() {
    const doneAt = rows.findIndex((x) => x.id === 'done');
    const added = { id: slug('New status', new Set(rows.map((x) => x.id))), label: 'New status' };
    onChange(doneAt < 0 ? [...rows, added] : [...rows.slice(0, doneAt), added, ...rows.slice(doneAt)]);
  }
  return (
    <>
      <ul className="min-h-0 space-y-1.5" aria-label="Statuses">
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
              <Button variant="ghost" size="icon" className="h-6 w-6" aria-label={`Remove ${row.label || row.id}`} disabled={REQUIRED.has(row.id)} title={REQUIRED.has(row.id) ? 'Required' : 'Remove (tasks in it move to To do)'} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash size={13} /></Button>
            </li>
          );
        })}
      </ul>
      <Button variant="outline" size="sm" className="h-7 w-fit gap-1.5 text-xs" disabled={rows.length >= 20} onClick={add}>
        <Plus size={13} /> Add status
      </Button>
    </>
  );
}
