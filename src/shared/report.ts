import { compareTasks, groupByAssignee, localDate, type Task } from './tasks';

export interface ReportLine {
  task: Task;
  /** Extra detail shown after the title, such as "3 days overdue". */
  note: string;
}

export interface ReportGroup {
  assignee: string;
  lines: ReportLine[];
}

export interface StatusReport {
  /** Local date the report was made for. */
  date: string;
  /** First day of the look-back window, inclusive. */
  since: string;
  days: number;
  done: ReportGroup[];
  doing: ReportGroup[];
  blocked: ReportGroup[];
  overdue: ReportGroup[];
  upcoming: ReportGroup[];
  counts: { done: number; doing: number; blocked: number; overdue: number; upcoming: number };
}

const DAY_MS = 86_400_000;
const utcDay = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

function group(tasks: Task[], note: (t: Task) => string): ReportGroup[] {
  return groupByAssignee(tasks, { includeDone: true }).map((c) => ({
    assignee: c.assignee,
    lines: [...c.tasks].sort(compareTasks).map((task) => ({ task, note: note(task) })),
  }));
}

/**
 * A weekly status or stand-up summary built only from the board: what each person finished in the
 * last `days` days (by completion date), what is in progress, what is blocked, what is overdue,
 * and what falls due in the next `days` days.
 */
export function buildStatusReport(tasks: Task[], now: Date, opts: { days?: number } = {}): StatusReport {
  const days = Math.max(1, Math.min(90, Math.floor(opts.days ?? 7)));
  const date = localDate(now);
  const since = localDate(new Date(now.getTime() - (days - 1) * DAY_MS));
  const until = localDate(new Date(now.getTime() + days * DAY_MS));
  const done = tasks.filter((t) => t.status === 'done' && t.completed !== '' && !Number.isNaN(Date.parse(t.completed)) && localDate(new Date(t.completed)) >= since && localDate(new Date(t.completed)) <= date);
  const open = tasks.filter((t) => t.status !== 'done');
  const doing = open.filter((t) => t.status === 'doing');
  const blocked = open.filter((t) => t.status === 'blocked');
  const overdue = open.filter((t) => t.due !== '' && t.due.slice(0, 10) < date);
  const upcoming = open.filter((t) => t.due !== '' && t.due.slice(0, 10) >= date && t.due.slice(0, 10) <= until);
  const titleOf = new Map(tasks.map((t) => [`${t.scope}:${t.id}`, t.title]));
  const waits = (t: Task) => {
    const names = t.blockedBy.map((id) => titleOf.get(`${t.scope}:${id}`)).filter((n): n is string => !!n);
    return names.length ? `waits for ${names.join(', ')}` : '';
  };
  const lateBy = (t: Task) => {
    const n = Math.round((utcDay(date) - utcDay(t.due)) / DAY_MS);
    return `due ${t.due.slice(0, 10)}, ${plural(n, 'day')} overdue`;
  };
  return {
    date, since, days,
    done: group(done, (t) => `completed ${localDate(new Date(t.completed))}`),
    doing: group(doing, (t) => (t.due ? `due ${t.due.slice(0, 10)}` : '')),
    blocked: group(blocked, waits),
    overdue: group(overdue, lateBy),
    upcoming: group(upcoming, (t) => `due ${t.due.slice(0, 10)}`),
    counts: { done: done.length, doing: doing.length, blocked: blocked.length, overdue: overdue.length, upcoming: upcoming.length },
  };
}

/** Markdown for pasting into an email or Teams message, or saving next to the project. Every count carries its unit. */
export function renderReportMarkdown(r: StatusReport): string {
  const { counts: c } = r;
  const out: string[] = [
    `# Status report, ${r.date}`,
    '',
    `Period: ${r.since} to ${r.date} (${plural(r.days, 'day')})`,
    '',
    `Summary: ${plural(c.done, 'task')} done, ${plural(c.doing, 'task')} in progress, ${plural(c.blocked, 'task')} blocked, ${plural(c.overdue, 'task')} overdue, ${plural(c.upcoming, 'task')} due in the next ${plural(r.days, 'day')}.`,
  ];
  const section = (title: string, groups: ReportGroup[], count: number) => {
    out.push('', `## ${title} (${plural(count, 'task')})`);
    if (count === 0) {
      out.push('', 'None.');
      return;
    }
    for (const g of groups) {
      out.push('', `### ${g.assignee} (${plural(g.lines.length, 'task')})`, '');
      for (const l of g.lines) out.push(`- ${l.task.title}${l.note ? ` (${l.note})` : ''}`);
    }
  };
  section(`Done since ${r.since}`, r.done, c.done);
  section('In progress', r.doing, c.doing);
  section('Blocked', r.blocked, c.blocked);
  section('Overdue', r.overdue, c.overdue);
  section(`Due in the next ${plural(r.days, 'day')}`, r.upcoming, c.upcoming);
  return out.join('\n') + '\n';
}
