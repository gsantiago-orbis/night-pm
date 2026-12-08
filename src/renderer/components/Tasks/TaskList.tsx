import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Trash, WarningCircle } from '@phosphor-icons/react';
import { format, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { DEFAULT_STATUSES, TASK_PRIORITIES, isOverdue, type StatusDef, type Task } from '../../../shared/tasks';
import { statusDef, statusDot } from './status-style';
import { sortTasks, type SortDir, type SortKey } from '../../../shared/task-views';
import type { TaskFields } from '../../types';

const COLUMNS: Array<{ key: SortKey; label: string; width: string }> = [
  { key: 'title', label: 'Title', width: 'minmax(0,1fr)' },
  { key: 'status', label: 'Status', width: '7rem' },
  { key: 'assignee', label: 'Assignee', width: '10rem' },
  { key: 'due', label: 'Due', width: '6.5rem' },
  { key: 'priority', label: 'Priority', width: '6rem' },
];
const GRID = `2rem ${COLUMNS.map((c) => c.width).join(' ')}`;
const KEEP = '__keep__';

const idOf = (t: Task) => `${t.scope}:${t.id}`;

interface TaskListProps {
  tasks: Task[];
  today: string;
  members: string[];
  statuses?: readonly StatusDef[];
  onOpen: (task: Task) => void;
  /** Apply the same change to every selected task; resolves with how many failed. */
  onBulkChange: (tasks: Task[], change: TaskFields) => Promise<number>;
  /** Archive (soft delete) every selected task; resolves with how many failed. */
  onBulkArchive: (tasks: Task[]) => Promise<number>;
}

/** Every task in one table, sortable by any column, with checkboxes to change or archive several at once. */
export function TaskList({ tasks, today, members, statuses = DEFAULT_STATUSES, onOpen, onBulkChange, onBulkArchive }: TaskListProps) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'due', dir: 'asc' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState(KEEP);
  const [priority, setPriority] = useState(KEEP);
  const [assignee, setAssignee] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const rows = useMemo(() => sortTasks(tasks, sort.key, sort.dir), [tasks, sort]);
  // Anything that left the list (applied, archived, filtered out) is no longer selected.
  const picked = rows.filter((t) => selected.has(idOf(t)));
  const allPicked = rows.length > 0 && picked.length === rows.length;

  function toggleSort(key: SortKey) {
    setSort((cur) => (cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }
  function toggle(task: Task) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idOf(task))) next.delete(idOf(task)); else next.add(idOf(task));
      return next;
    });
  }

  const change: TaskFields = {
    ...(status !== KEEP ? { status } : {}),
    ...(priority !== KEEP ? { priority: priority === 'none' ? '' : priority } : {}),
    ...(assignee.trim() ? { assignee: assignee.trim() } : {}),
  };
  const hasChange = Object.keys(change).length > 0;

  async function run(action: () => Promise<number>, done: (failed: number) => string) {
    setBusy(true);
    setMessage(null);
    try {
      const failed = await action();
      setMessage(done(failed));
      setSelected(new Set());
      setStatus(KEEP);
      setPriority(KEEP);
      setAssignee('');
    } finally {
      setBusy(false);
      setConfirmArchive(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {picked.length > 0 && (
        <div role="region" aria-label="Selected tasks" className="flex flex-wrap items-center gap-2 border-b border-border bg-primary/5 px-4 py-2 text-xs">
          <span className="font-medium text-foreground">{picked.length} selected</span>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Set status" className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={KEEP}>Status: keep</SelectItem>
              {statuses.map((s) => <SelectItem key={s.id} value={s.id}>Status: {s.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger aria-label="Set priority" className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={KEEP}>Priority: keep</SelectItem>
              <SelectItem value="none">Priority: none</SelectItem>
              {TASK_PRIORITIES.map((p) => <SelectItem key={p} value={p}>Priority: {p}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input value={assignee} onChange={(e) => setAssignee(e.target.value)} list="bulk-members" placeholder="Assign to…" aria-label="Assign to" className="h-7 w-36 text-xs" />
          <datalist id="bulk-members">{members.map((m) => <option key={m} value={m} />)}</datalist>
          <Button size="sm" className="h-7 text-xs" disabled={busy || !hasChange} onClick={() => void run(() => onBulkChange(picked, change), (failed) => (failed ? `${failed} of ${picked.length} could not be changed.` : `Changed ${picked.length} task${picked.length === 1 ? '' : 's'}.`))}>
            <Check size={13} /> Apply to {picked.length}
          </Button>
          <span className="ml-auto flex items-center gap-2">
            {confirmArchive ? (
              <>
                <span className="text-muted-foreground">Move {picked.length} to the archive?</span>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setConfirmArchive(false)}>Keep</Button>
                <Button variant="destructive" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void run(() => onBulkArchive(picked), (failed) => (failed ? `${failed} of ${picked.length} could not be archived.` : `Archived ${picked.length} task${picked.length === 1 ? '' : 's'}.`))}>Archive {picked.length}</Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" className="h-7 text-xs text-destructive" disabled={busy} onClick={() => setConfirmArchive(true)}><Trash size={13} /> Delete…</Button>
            )}
          </span>
        </div>
      )}
      {message && <p role="status" className="border-b border-border bg-secondary/50 px-4 py-1.5 text-xs text-foreground">{message}</p>}

      <div role="table" aria-label="Tasks" className="min-h-0 flex-1 overflow-auto px-4 py-2 text-sm">
        <div role="row" className="sticky top-0 z-10 grid items-center gap-2 border-b border-border bg-background py-1.5 text-xs font-medium text-muted-foreground" style={{ gridTemplateColumns: GRID }}>
          <span role="columnheader">
            <input type="checkbox" aria-label="Select all tasks" checked={allPicked} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map(idOf)) : new Set())} />
          </span>
          {COLUMNS.map((c) => (
            <span key={c.key} role="columnheader" aria-sort={sort.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 hover:text-foreground">
                {c.label}
                {sort.key === c.key && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
              </button>
            </span>
          ))}
        </div>
        {rows.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No tasks match.</p>}
        {rows.map((task) => {
          const overdue = isOverdue(task, today);
          const def = statusDef(statuses, task.status);
          const dot = statusDot(def, true);
          return (
            <div key={idOf(task)} role="row" aria-selected={selected.has(idOf(task))} className={cn('grid items-center gap-2 border-b border-border/60 py-1.5', selected.has(idOf(task)) && 'bg-primary/5', task.status === 'done' && 'opacity-60')} style={{ gridTemplateColumns: GRID }}>
              <span role="cell"><input type="checkbox" aria-label={`Select ${task.title}`} checked={selected.has(idOf(task))} onChange={() => toggle(task)} /></span>
              <span role="cell" className="min-w-0">
                <button type="button" onClick={() => onOpen(task)} className={cn('block w-full truncate text-left font-medium text-foreground hover:underline', task.status === 'done' && 'line-through')} title={task.title}>{task.title}</button>
              </span>
              <span role="cell" className="inline-flex items-center gap-1.5 text-xs">
                <span className={cn('h-2 w-2 rounded-full', dot.className)} style={dot.style} aria-hidden="true" />
                {def.label}
              </span>
              <span role="cell" className="truncate text-xs text-muted-foreground">{task.assignee || 'Unassigned'}</span>
              <span role="cell" className={cn('inline-flex items-center gap-1 text-xs', overdue ? 'font-medium text-tone-red' : 'text-muted-foreground')}>
                {overdue && <WarningCircle size={12} weight="fill" />}
                {task.due ? safeDate(task.due) : '—'}
              </span>
              <span role="cell" className="text-xs capitalize text-muted-foreground">{task.priority || '—'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function safeDate(due: string): string {
  try {
    return format(parseISO(due), 'MMM d, yyyy');
  } catch {
    return due;
  }
}
