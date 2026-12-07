import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { buildStatusReport, renderReportMarkdown } from '../shared/report';
import { blankTask, type Task } from '../shared/tasks';
import { writeReportFile } from '../main/tasks/task-store';

const NOW = new Date('2026-03-04T12:00:00');
const t = (over: Partial<Task>) => blankTask({ id: over.title ?? 'x', title: 'T', assignee: 'Ana', ...over });

const TASKS = [
  t({ title: 'Shipped A', status: 'done', completed: new Date('2026-03-02T10:00:00').toISOString() }),
  t({ title: 'Shipped B', status: 'done', assignee: 'Bo', completed: new Date('2026-03-04T08:00:00').toISOString() }),
  t({ title: 'Shipped long ago', status: 'done', completed: new Date('2026-01-01T10:00:00').toISOString() }),
  t({ title: 'Done, no date', status: 'done' }),
  t({ title: 'Building', status: 'doing', due: '2026-03-06' }),
  t({ title: 'Stuck', status: 'blocked', blockedBy: ['Building'] }),
  t({ title: 'Late', due: '2026-03-01', assignee: '' }),
  t({ title: 'Soon', due: '2026-03-09' }),
  t({ title: 'Far', due: '2026-04-30' }),
];

describe('buildStatusReport', () => {
  const r = buildStatusReport(TASKS, NOW);
  const titles = (g: Array<{ lines: Array<{ task: Task }> }>) => g.flatMap((x) => x.lines.map((l) => l.task.title));
  it('counts only what finished inside the period, using the completion date', () => {
    expect(titles(r.done).sort()).toEqual(['Shipped A', 'Shipped B']);
    expect(r.counts).toMatchObject({ done: 2, doing: 1, blocked: 1, overdue: 1, upcoming: 2 });
  });
  it('sorts the sections by what is true now', () => {
    expect(titles(r.doing)).toEqual(['Building']);
    expect(titles(r.blocked)).toEqual(['Stuck']);
    expect(titles(r.overdue)).toEqual(['Late']);
    expect(titles(r.upcoming).sort()).toEqual(['Building', 'Soon']);
  });
  it('says how late something is, and what a blocked task waits for', () => {
    expect(r.overdue[0].lines[0].note).toBe('due 2026-03-01, 3 days overdue');
    expect(r.blocked[0].lines[0].note).toBe('waits for Building');
  });
  it('widens or narrows the window', () => {
    expect(buildStatusReport(TASKS, NOW, { days: 1 }).counts.done).toBe(1);
    expect(buildStatusReport(TASKS, NOW, { days: 90 }).counts.done).toBe(3);
    expect(buildStatusReport(TASKS, NOW, { days: 0 }).days).toBe(1);
    expect(buildStatusReport(TASKS, NOW, { days: 500 }).days).toBe(90);
  });
  it('groups by person and puts people without one under Unassigned', () => {
    expect(r.overdue[0].assignee).toBe('Unassigned');
    expect(r.done.map((g) => g.assignee).sort()).toEqual(['Ana', 'Bo']);
  });
});

describe('renderReportMarkdown', () => {
  const md = renderReportMarkdown(buildStatusReport(TASKS, NOW));
  it('has a heading, a summary and every section', () => {
    expect(md).toMatch(/^# Status report, 2026-03-04/);
    expect(md).toContain('Period: 2026-02-26 to 2026-03-04 (7 days)');
    for (const h of ['## Done since 2026-02-26 (2 tasks)', '## In progress (1 task)', '## Blocked (1 task)', '## Overdue (1 task)']) expect(md).toContain(h);
    expect(md).toContain('- Late (due 2026-03-01, 3 days overdue)');
  });
  it('gives every count a unit', () => {
    // Any "(N)" or "N <word>" count must be followed by a unit word; a bare "(2)" would fail this.
    expect(md).not.toMatch(/\(\d+\)/);
    expect(md).toMatch(/Summary: 2 tasks done, 1 task in progress/);
  });
  it('says None for an empty section', () => {
    expect(renderReportMarkdown(buildStatusReport([], NOW))).toContain('None.');
  });
});

const dirs: string[] = [];
afterAll(async () => { await Promise.all(dirs.map((d) => fs.rm(d, { recursive: true, force: true }))); });

describe('writeReportFile', () => {
  it('never replaces an earlier report', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'rep-'));
    dirs.push(base);
    const dir = path.join(base, 'reports');
    const a = await writeReportFile(dir, '2026-03-04', 'first');
    const b = await writeReportFile(dir, '2026-03-04', 'second');
    expect(path.basename(a)).toBe('status-2026-03-04.md');
    expect(path.basename(b)).toBe('status-2026-03-04-2.md');
    expect(await fs.readFile(a, 'utf-8')).toBe('first');
  });
  it('refuses a date that could escape the folder', async () => {
    await expect(writeReportFile('/tmp/never', '../../etc/x', 'x')).rejects.toThrow(/Invalid/);
  });
});
