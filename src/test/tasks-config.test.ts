import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_STATUSES, blankTask, groupByStatus, parseStatusColor, parseTasksConfig } from '../shared/tasks';
import { getConfigInfo, getStatusIds, refreshStatuses } from '../main/tasks/config';
import { normalizeStatus, validateTaskInput } from '../main/tasks/task-file';
import { resolveTaskDirs } from '../main/tasks';

const dirs: string[] = [];
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-config-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  refreshStatuses({ project: null, team: null });
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('parseTasksConfig', () => {
  it('gives the defaults when there is no file or no statuses key', () => {
    expect(parseTasksConfig(null)).toEqual({ statuses: DEFAULT_STATUSES, warnings: [] });
    expect(parseTasksConfig('{}').statuses).toEqual(DEFAULT_STATUSES);
  });

  it('reads custom statuses with labels and colours, in order', () => {
    const r = parseTasksConfig(JSON.stringify({ statuses: [
      { id: 'todo', label: 'Backlog', color: 'gray' },
      { id: 'review', label: 'In review', color: '#a5f' },
      { id: 'done', color: '#10B981' },
    ] }));
    expect(r.warnings).toEqual([]);
    expect(r.statuses).toEqual([
      { id: 'todo', label: 'Backlog', color: '#6b7280' },
      { id: 'review', label: 'In review', color: '#aa55ff' },
      { id: 'done', label: 'Done', color: '#10b981' },
    ]);
  });

  it('adds todo first and done last when they are missing', () => {
    const r = parseTasksConfig('{"statuses":[{"id":"review"}]}');
    expect(r.statuses.map((s) => s.id)).toEqual(['todo', 'review', 'done']);
    expect(r.statuses[1].label).toBe('review');
  });

  it('skips bad entries with a warning and keeps the good ones', () => {
    const r = parseTasksConfig(JSON.stringify({ statuses: [
      { id: 'Bad Id!' }, { id: 'ok', color: 'chartreuse' }, { id: 'ok' }, 'text', { label: 'no id' },
    ] }));
    expect(r.statuses.map((s) => s.id)).toEqual(['todo', 'ok', 'done']);
    expect(r.statuses[1].color).toBeUndefined();
    expect(r.warnings).toHaveLength(5);
  });

  it('falls back to the defaults, with a warning, for broken JSON or wrong shapes', () => {
    for (const text of ['{nope', '[]', '{"statuses":"x"}']) {
      const r = parseTasksConfig(text);
      expect(r.statuses).toEqual(DEFAULT_STATUSES);
      expect(r.warnings).toHaveLength(1);
    }
  });

  it('accepts only safe colours', () => {
    expect(parseStatusColor('red; background:url(x)')).toBeUndefined();
    expect(parseStatusColor('#12345')).toBeUndefined();
    expect(parseStatusColor(5)).toBeUndefined();
  });
});

describe('tasksConfig.json on disk', () => {
  const write = (dir: string, statuses: unknown) => fs.writeFileSync(path.join(dir, 'tasksConfig.json'), JSON.stringify({ statuses }));
  /** `<root>/tasks`, which is what resolveTaskDirs gives for a project at <root>. */
  const tasksOf = (root: string) => path.join(root, 'tasks');

  it('is read from the team folder first, then the project root', () => {
    const team = tmp();
    const root = tmp();
    const project = tasksOf(root);
    write(root, [{ id: 'p-only' }]);
    refreshStatuses({ project, team });
    expect(getStatusIds()).toEqual(['todo', 'p-only', 'done']);
    write(team, [{ id: 'team-only' }]);
    refreshStatuses({ project, team });
    expect(getStatusIds()).toEqual(['todo', 'team-only', 'done']);
    expect(getConfigInfo().source).toBe(path.join(team, 'tasksConfig.json'));
  });

  it('ignores a file inside the project tasks folder', () => {
    const root = tmp();
    fs.mkdirSync(tasksOf(root));
    write(tasksOf(root), [{ id: 'nested' }]);
    refreshStatuses({ project: tasksOf(root), team: null });
    expect(getStatusIds()).toEqual(['todo', 'doing', 'blocked', 'done']);
  });

  it('is reloaded by resolveTaskDirs, and edits apply without a restart', () => {
    const team = tmp();
    resolveTaskDirs(null, team);
    expect(getStatusIds()).toEqual(['todo', 'doing', 'blocked', 'done']);
    write(team, [{ id: 'todo' }, { id: 'review' }, { id: 'done' }]);
    resolveTaskDirs(null, team);
    expect(getStatusIds()).toEqual(['todo', 'review', 'done']);
    fs.rmSync(path.join(team, 'tasksConfig.json'));
    resolveTaskDirs(null, team);
    expect(getStatusIds()).toEqual(['todo', 'doing', 'blocked', 'done']);
  });

  it('reports a broken file as a warning and uses the defaults', () => {
    const team = tmp();
    fs.writeFileSync(path.join(team, 'tasksConfig.json'), '{oops');
    refreshStatuses({ project: null, team });
    expect(getStatusIds()).toEqual(['todo', 'doing', 'blocked', 'done']);
    expect(getConfigInfo().warnings).toHaveLength(1);
  });

  it('makes custom statuses valid for task input and file parsing', () => {
    const team = tmp();
    write(team, [{ id: 'review', label: 'In review' }]);
    refreshStatuses({ project: null, team });
    expect(validateTaskInput({ status: 'review' })).toBeNull();
    expect(validateTaskInput({ status: 'doing' })).toMatch(/must be one of: todo, review, done/);
    expect(normalizeStatus('review')).toBe('review');
    expect(normalizeStatus('In Review')).toBe('review');
    expect(normalizeStatus('finished')).toBe('done');
    expect(normalizeStatus('wip')).toBe('todo'); // 'doing' is not on this board
  });
});

describe('groupByStatus with custom statuses', () => {
  it('has a column per configured status and puts unknown statuses in todo', () => {
    const statuses = parseTasksConfig('{"statuses":[{"id":"review"}]}').statuses;
    const t = (status: string) => ({ ...blankTask(), id: status, title: status, status });
    const g = groupByStatus([t('review'), t('gone'), t('done')], statuses);
    expect(Object.keys(g)).toEqual(['todo', 'review', 'done']);
    expect(g.review).toHaveLength(1);
    expect(g.todo.map((x) => x.id)).toEqual(['gone']);
  });
});
