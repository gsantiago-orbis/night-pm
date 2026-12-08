import { useState } from 'react';
import { cn } from '@/lib/utils';
import { DEFAULT_STATUSES, UNASSIGNED, groupByAssignee, groupByStatus, openDependencies, planReorder, subtaskProgress, type StatusDef, type Task, type TaskStatus } from '../../../shared/tasks';
import { statusDot } from './status-style';
import { TaskCard } from './TaskCard';

export type GroupBy = 'status' | 'member';

/** What a card dropped on a column changes: its status, or who it is assigned to. */
export type Move = { status: TaskStatus } | { assignee: string };

interface TaskBoardProps {
  tasks: Task[];
  /** Every task, including ones filtered out, so progress and dependencies stay correct. */
  allTasks?: Task[];
  groupBy: GroupBy;
  showDone: boolean;
  today: string;
  /** Board columns for the status view. Defaults to the built-in four. */
  statuses?: readonly StatusDef[];
  onOpen: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onMove: (task: Task, move: Move) => void;
  /** New ranks after a card was dropped into a new place in its own column. */
  onReorder: (changes: Array<{ task: Task; rank: number }>) => void;
}

interface Column {
  key: string;
  title: string;
  tone: string;
  toneStyle?: React.CSSProperties;
  move: Move;
  tasks: Task[];
  blocked: number;
}

function buildColumns(tasks: Task[], groupBy: GroupBy, showDone: boolean, statuses: readonly StatusDef[]): Column[] {
  if (groupBy === 'status') {
    const groups = groupByStatus(tasks, statuses);
    return statuses.filter((s) => showDone || s.id !== 'done').map((def) => {
      const dot = statusDot(def);
      return { key: def.id, title: def.label, tone: dot.className, toneStyle: dot.style, move: { status: def.id }, tasks: groups[def.id], blocked: 0 };
    });
  }
  return groupByAssignee(tasks, { includeDone: showDone }).map((c) => ({
    key: `member:${c.assignee}`,
    title: c.assignee,
    tone: c.assignee === UNASSIGNED ? 'bg-muted-foreground/50' : 'bg-primary',
    move: { assignee: c.assignee === UNASSIGNED ? '' : c.assignee },
    tasks: c.tasks,
    blocked: c.tasks.filter((t) => t.status === 'blocked').length,
  }));
}

export function TaskBoard({ tasks, allTasks = tasks, groupBy, showDone, today, statuses = DEFAULT_STATUSES, onOpen, onDelete, onMove, onReorder }: TaskBoardProps) {
  const [dragging, setDragging] = useState<Task | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const columns = buildColumns(tasks, groupBy, showDone, statuses);

  function reorder(column: Column, moved: Task, before: Task | null) {
    const plan = planReorder(column.tasks, moved.id, before?.id ?? null);
    const changes = plan.flatMap((p) => {
      const task = column.tasks.find((t) => t.id === p.id);
      return task ? [{ task, rank: p.rank }] : [];
    });
    if (changes.length > 0) onReorder(changes);
  }

  if (columns.length === 0 || (groupBy === 'member' && columns.every((c) => c.tasks.length === 0))) {
    return <p className="p-8 text-center text-sm text-muted-foreground">No open tasks match. Create one, or ask your agent to propose some.</p>;
  }

  return (
    <div className="flex h-full gap-3 overflow-x-auto p-4" role="list" aria-label={groupBy === 'status' ? 'Tasks by status' : 'Tasks by team member'}>
      {columns.map((column) => (
        <section
          key={column.key}
          role="listitem"
          aria-label={column.title}
          onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(column.key); } }}
          onDragLeave={() => setOver((current) => (current === column.key ? null : current))}
          onDrop={(e) => {
            e.preventDefault();
            setOver(null);
            if (dragging) {
              if (column.tasks.some((t) => t.id === dragging.id && t.scope === dragging.scope)) reorder(column, dragging, null);
              else onMove(dragging, column.move);
            }
            setDragging(null);
          }}
          className={cn(
            'flex w-[272px] shrink-0 flex-col rounded-xl border border-border bg-secondary/40 transition-colors',
            over === column.key && 'border-primary bg-primary/5',
          )}
        >
          <header className="flex items-center gap-2 px-3 py-2.5">
            <span className={cn('h-2 w-2 rounded-full', column.tone)} style={column.toneStyle} />
            <h3 className="truncate text-xs font-semibold text-foreground">{column.title}</h3>
            <span className="rounded-full bg-secondary px-1.5 text-[10px] text-muted-foreground" aria-label={`${column.tasks.length} tasks`}>{column.tasks.length}</span>
            {column.blocked > 0 && <span className="ml-auto rounded bg-tone-red/15 px-1.5 text-[10px] font-medium text-tone-red">{column.blocked} blocked</span>}
          </header>
          <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
            {column.tasks.map((task) => (
              <TaskCard
                statuses={statuses}
                key={`${task.scope}:${task.id}`}
                task={task}
                today={today}
                show={groupBy === 'status' ? 'assignee' : 'status'}
                progress={subtaskProgress(task, allTasks)}
                waitingFor={task.status === 'done' ? 0 : openDependencies(task, allTasks).length}
                onOpen={onOpen}
                onDelete={onDelete}
                onDragStart={setDragging}
                onDropOn={dragging && column.tasks.some((t) => t.id === dragging.id && t.scope === dragging.scope) ? (target) => { reorder(column, dragging, target); setDragging(null); setOver(null); } : undefined}
              />
            ))}
            {column.tasks.length === 0 && <p className="px-1 py-6 text-center text-[11px] text-muted-foreground/70">Drop a task here</p>}
          </div>
        </section>
      ))}
    </div>
  );
}
