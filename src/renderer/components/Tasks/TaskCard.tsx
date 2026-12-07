import { ArrowsClockwise, Bell, CalendarBlank, Hourglass, Link as LinkIcon, ListChecks, Trash, WarningCircle } from '@phosphor-icons/react';
import { format, parseISO } from 'date-fns';
import { cn } from '@/lib/utils';
import { STATUS_LABELS, initials, isOverdue, type Task } from '../../../shared/tasks';

const PRIORITY_DOT: Record<string, string> = { high: 'bg-tone-red', medium: 'bg-tone-yellow', low: 'bg-tone-accent2' };
const STATUS_TONE: Record<Task['status'], string> = {
  todo: 'bg-secondary text-muted-foreground',
  doing: 'bg-primary/15 text-primary',
  blocked: 'bg-tone-red/15 text-tone-red',
  done: 'bg-tone-green/15 text-tone-green',
};

/** Left edge colour and dot, so a card's status reads at a glance in the by-member view. */
const STATUS_EDGE: Record<Task['status'], string> = {
  todo: 'border-l-muted-foreground/40',
  doing: 'border-l-primary',
  blocked: 'border-l-tone-red',
  done: 'border-l-tone-green',
};
const STATUS_DOT: Record<Task['status'], string> = {
  todo: 'bg-muted-foreground/50',
  doing: 'bg-primary',
  blocked: 'bg-tone-red',
  done: 'bg-tone-green',
};

interface TaskCardProps {
  task: Task;
  today: string;
  /** Which secondary detail to show: who the task is for, or which status it is in. */
  show: 'assignee' | 'status';
  /** Subtasks finished / total, when this task has any. */
  progress?: { done: number; total: number };
  /** How many tasks it still waits for. */
  waitingFor?: number;
  onOpen: (task: Task) => void;
  /** Ask to delete (archive) this task; shows a trash button on the card. */
  onDelete?: (task: Task) => void;
  onDragStart: (task: Task) => void;
  /** Another card was dropped on this one. */
  onDropOn?: (target: Task) => void;
}

function dueLabel(due: string): string {
  try {
    return format(parseISO(due), 'MMM d');
  } catch {
    return due;
  }
}

export function TaskCard({ task, today, show, progress, waitingFor = 0, onOpen, onDelete, onDragStart, onDropOn }: TaskCardProps) {
  const overdue = isOverdue(task, today);
  return (
    <div className="group relative">
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', `${task.scope}:${task.id}`);
        onDragStart(task);
      }}
      onDragOver={(e) => { if (onDropOn) e.preventDefault(); }}
      onDrop={(e) => { if (onDropOn) { e.preventDefault(); e.stopPropagation(); onDropOn(task); } }}
      onClick={() => onOpen(task)}
      data-status={task.status}
      className={cn(
        'w-full cursor-grab rounded-lg border border-border bg-card p-2.5',
        show === 'status' && ['border-l-4', STATUS_EDGE[task.status]],
        'text-left shadow-sm transition-colors active:cursor-grabbing',
        'hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring',
        task.status === 'done' && 'opacity-60',
      )}
    >
      <div className={cn('flex items-start gap-2', onDelete && 'pr-6')}>
        {/* The slot is always reserved, so every title starts at the same left edge whether or not it has a priority. */}
        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', task.priority && PRIORITY_DOT[task.priority])} title={task.priority ? `${task.priority} priority` : undefined} aria-hidden={task.priority ? undefined : true} />
        <span className={cn('line-clamp-3 min-w-0 break-words text-[13px] font-medium leading-snug text-foreground', task.status === 'done' && 'line-through')}>{task.title}</span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
        {task.due && (
          <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-tone-red')} title={overdue ? 'Overdue' : 'Due date'}>
            {overdue ? <WarningCircle size={12} weight="fill" /> : <CalendarBlank size={12} />}
            {dueLabel(task.due)}
          </span>
        )}
        {progress && progress.total > 0 && (
          <span className="inline-flex items-center gap-1" title={`${progress.done} of ${progress.total} subtasks done`}>
            <ListChecks size={12} />
            {progress.done}/{progress.total}
          </span>
        )}
        {waitingFor > 0 && (
          <span className="inline-flex items-center gap-1 text-tone-yellow" title={`Waiting for ${waitingFor} unfinished task${waitingFor === 1 ? '' : 's'}`}>
            <Hourglass size={12} />
            waits for {waitingFor}
          </span>
        )}
        {task.remind && task.status !== 'done' && (
          <span className="inline-flex items-center gap-1" title={`Reminder ${task.remind.replace('T', ' ')}`}>
            <Bell size={12} />
            {task.remind.slice(5, 10)}
          </span>
        )}
        {task.repeat && (
          <span className="inline-flex items-center gap-1" title={`Repeats ${task.repeat}`}>
            <ArrowsClockwise size={12} />
            {task.repeat}
          </span>
        )}
        {task.links.length > 0 && (
          <span className="inline-flex items-center gap-1" title={`${task.links.length} attached link${task.links.length === 1 ? '' : 's'}`}>
            <LinkIcon size={12} />
            {task.links.length}
          </span>
        )}
        {task.scope === 'team' && <span className="rounded bg-secondary px-1 py-px text-[10px] uppercase tracking-wide">Team</span>}
        {task.tags.slice(0, 2).map((tag) => <span key={tag} className="text-primary/80">#{tag}</span>)}
        {task.tags.length > 2 && <span>+{task.tags.length - 2}</span>}
      </div>

      <div className="mt-2 flex items-center justify-between">
        {show === 'assignee' ? (
          task.assignee ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary" aria-hidden="true">{initials(task.assignee)}</span>
              {task.assignee}
            </span>
          ) : (
            <span className="text-[11px] italic text-muted-foreground/70">Unassigned</span>
          )
        ) : (
          <span className={cn('inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold', STATUS_TONE[task.status])}>
            <span className={cn('h-1.5 w-1.5 rounded-full', STATUS_DOT[task.status])} aria-hidden="true" />
            {STATUS_LABELS[task.status]}
          </span>
        )}
      </div>
    </button>
    {onDelete && (
      <button
        type="button"
        aria-label={`Delete ${task.title}`}
        title="Delete (moves to the archive)"
        onClick={() => onDelete(task)}
        className="absolute right-1.5 top-1.5 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring group-hover:opacity-100"
      >
        <Trash size={14} />
      </button>
    )}
    </div>
  );
}
