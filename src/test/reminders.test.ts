import { describe, it, expect, vi } from 'vitest';
import { blankTask, parseIdentities, type Task } from '../shared/tasks';
import { describeReminders, dueReminders, pruneSeen } from '../shared/reminders';
import { createReminderChecker } from '../main/tasks/reminders';

const ME = parseIdentities('Ana');
const t = (over: Partial<Task>) => blankTask({ id: over.title ?? 'x', title: 'T', assignee: 'Ana', ...over });
const at = (s: string) => new Date(s); // local-time strings, no Z
const opts = (seen: string[] = [], hour = 9) => ({ identities: ME, hour, seen: new Set(seen) });

describe('dueReminders', () => {
  it('fires a task reminder once its time has passed, at any hour', () => {
    const task = t({ title: 'a', remind: '2026-03-04T07:30' });
    expect(dueReminders([task], at('2026-03-04T07:29:00'), opts())).toEqual([]);
    const r = dueReminders([task], at('2026-03-04T07:31:00'), opts());
    expect(r.map((x) => x.kind)).toEqual(['remind']);
  });
  it('due-today and overdue wait for the configured hour', () => {
    const today = t({ title: 'a', due: '2026-03-04' });
    const late = t({ title: 'b', due: '2026-03-01' });
    expect(dueReminders([today, late], at('2026-03-04T08:59:00'), opts())).toEqual([]);
    expect(dueReminders([today, late], at('2026-03-04T09:00:00'), opts()).map((x) => x.kind).sort()).toEqual(['due-today', 'overdue']);
    expect(dueReminders([today], at('2026-03-04T05:00:00'), opts([], 4)).map((x) => x.kind)).toEqual(['due-today']);
  });
  it('is quiet for done tasks, other people, and future dates', () => {
    const tasks = [t({ title: 'd', due: '2026-03-01', status: 'done' }), t({ title: 'o', due: '2026-03-01', assignee: 'Bo' }), t({ title: 'f', due: '2026-03-09' }), t({ title: 'n' })];
    expect(dueReminders(tasks, at('2026-03-04T10:00:00'), opts())).toEqual([]);
  });
  it('does not repeat what was already shown, but overdue returns the next day', () => {
    const task = t({ title: 'a', due: '2026-03-01' });
    const first = dueReminders([task], at('2026-03-04T10:00:00'), opts());
    const again = dueReminders([task], at('2026-03-04T11:00:00'), opts(first.map((r) => r.token)));
    expect(again).toEqual([]);
    expect(dueReminders([task], at('2026-03-05T10:00:00'), opts(first.map((r) => r.token)))).toHaveLength(1);
  });
  it('moving the reminder time makes it fire again', () => {
    const a = dueReminders([t({ title: 'a', remind: '2026-03-04T07:00' })], at('2026-03-04T08:00:00'), opts());
    const moved = dueReminders([t({ title: 'a', remind: '2026-03-04T07:45' })], at('2026-03-04T08:00:00'), opts(a.map((r) => r.token)));
    expect(moved).toHaveLength(1);
  });
});

describe('describeReminders', () => {
  it('names a single task and digests many', () => {
    const one = dueReminders([t({ title: 'Ship it', due: '2026-03-04' })], at('2026-03-04T10:00:00'), opts());
    expect(describeReminders(one)).toMatchObject({ title: 'Due today: Ship it' });
    const many = dueReminders(['a', 'b', 'c', 'd'].map((n) => t({ title: n, due: '2026-03-01' })), at('2026-03-04T10:00:00'), opts());
    expect(describeReminders(many)).toMatchObject({ title: '4 tasks need attention' });
    expect(describeReminders([])).toBeNull();
  });
});

describe('pruneSeen', () => {
  it('drops old dated tokens and keeps recent ones', () => {
    const kept = pruneSeen(['overdue:p:a:2026-03-01', 'overdue:p:a:2025-01-01', 'remind:p:a:2025-01-01T09:00', 'remind:p:a:2026-03-02T09:00'], at('2026-03-04T10:00:00'));
    expect(kept).toEqual(['overdue:p:a:2026-03-01', 'remind:p:a:2026-03-02T09:00']);
  });
});

describe('reminder checker', () => {
  function setup(over: { name?: string; enabled?: boolean } = {}) {
    const state: { seen: string[] } = { seen: [] };
    const notify = vi.fn();
    const checker = createReminderChecker({
      listTasks: async () => [t({ title: 'a', due: '2026-03-01' })],
      settings: () => ({ myName: over.name ?? 'Ana', enabled: over.enabled ?? true, hour: 9 }),
      notify,
      loadSeen: () => state.seen,
      saveSeen: (s) => { state.seen = s; },
      now: () => at('2026-03-04T10:00:00'),
    });
    return { checker, notify, state };
  }
  it('notifies once, persists state, and stays quiet on the next check', async () => {
    const { checker, notify, state } = setup();
    expect(await checker.check()).toBe(1);
    expect(await checker.check()).toBe(0);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(state.seen).toHaveLength(1);
  });
  it('does nothing when disabled or when no identity is set', async () => {
    for (const o of [{ enabled: false }, { name: '' }]) {
      const { checker, notify } = setup(o);
      expect(await checker.check()).toBe(0);
      expect(notify).not.toHaveBeenCalled();
    }
  });
  it('does not repeat after a restart (state is reloaded)', async () => {
    const a = setup();
    await a.checker.check();
    const notify = vi.fn();
    const b = createReminderChecker({ listTasks: async () => [t({ title: 'a', due: '2026-03-01' })], settings: () => ({ myName: 'Ana', enabled: true, hour: 9 }), notify, loadSeen: () => a.state.seen, saveSeen: () => undefined, now: () => at('2026-03-04T10:05:00') });
    expect(await b.check()).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });
  it('a failing notification is not retried every minute', async () => {
    const { state } = setup();
    const checker = createReminderChecker({ listTasks: async () => [t({ title: 'a', due: '2026-03-01' })], settings: () => ({ myName: 'Ana', enabled: true, hour: 9 }), notify: () => { throw new Error('no display'); }, loadSeen: () => state.seen, saveSeen: (s) => { state.seen = s; }, now: () => at('2026-03-04T10:00:00') });
    await expect(checker.check()).rejects.toThrow();
    expect(await checker.check()).toBe(0);
  });
});
