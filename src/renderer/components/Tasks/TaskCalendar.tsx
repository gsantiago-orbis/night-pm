import { useMemo, useState } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { monthGrid, tasksByDueDay } from '../../../shared/task-views';
import type { Task } from '../../../shared/tasks';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CHIP: Record<Task['status'], string> = {
  todo: 'bg-secondary text-foreground',
  doing: 'bg-primary/15 text-primary',
  blocked: 'bg-tone-red/15 text-tone-red',
  done: 'bg-tone-green/15 text-tone-green line-through',
};
const MAX_PER_DAY = 3;

interface TaskCalendarProps {
  tasks: Task[];
  /** `YYYY-MM-DD`; the month shown first, and the day that is highlighted. */
  today: string;
  onOpen: (task: Task) => void;
}

/** Tasks laid out by due date, one month at a time. */
export function TaskCalendar({ tasks, today, onOpen }: TaskCalendarProps) {
  const [cursor, setCursor] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }));
  const [expanded, setExpanded] = useState<string | null>(null);
  const grid = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const byDay = useMemo(() => tasksByDueDay(tasks), [tasks]);
  const undated = tasks.filter((t) => !t.due).length;

  function shift(delta: number) {
    setExpanded(null);
    setCursor(({ year, month }) => {
      const index = year * 12 + (month - 1) + delta;
      return { year: Math.floor(index / 12), month: (index % 12) + 1 };
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col px-4 py-3">
      <div className="mb-2 flex items-center gap-2">
        <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Previous month" onClick={() => shift(-1)}><CaretLeft size={13} /></Button>
        <h3 className="min-w-36 text-center text-sm font-semibold text-foreground" aria-live="polite">{MONTHS[cursor.month - 1]} {cursor.year}</h3>
        <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Next month" onClick={() => shift(1)}><CaretRight size={13} /></Button>
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setExpanded(null); setCursor({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }); }}>Today</Button>
        {undated > 0 && <span className="ml-auto text-xs text-muted-foreground">{undated} task{undated === 1 ? '' : 's'} with no due date are not shown</span>}
      </div>

      <div role="grid" aria-label="Calendar" className="grid min-h-0 flex-1 grid-cols-7 overflow-auto rounded-lg border border-border" style={{ gridTemplateRows: `auto repeat(${grid.length}, minmax(5.5rem, 1fr))` }}>
        {WEEKDAYS.map((d) => <div key={d} role="columnheader" className="border-b border-border bg-muted/40 px-2 py-1 text-[11px] font-medium text-muted-foreground">{d}</div>)}
        {grid.flat().map(({ date, inMonth }) => {
          const list = byDay.get(date) ?? [];
          const open = expanded === date;
          const shown = open ? list : list.slice(0, MAX_PER_DAY);
          return (
            <div key={date} role="gridcell" aria-label={date} className={cn('min-w-0 space-y-1 border-b border-r border-border/60 p-1', !inMonth && 'bg-muted/30 text-muted-foreground')}>
              <span className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px]', date === today && 'bg-primary font-semibold text-primary-foreground')}>{Number(date.slice(8, 10))}</span>
              {shown.map((task) => (
                <button key={`${task.scope}:${task.id}`} type="button" onClick={() => onOpen(task)} title={task.title} className={cn('block w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium', CHIP[task.status])}>
                  {task.title}
                </button>
              ))}
              {list.length > MAX_PER_DAY && (
                <button type="button" onClick={() => setExpanded(open ? null : date)} className="block w-full px-1 text-left text-[11px] text-muted-foreground hover:text-foreground">
                  {open ? 'Show fewer' : `+${list.length - MAX_PER_DAY} more`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
