import { describe, expect, it } from 'vitest';
import { createInboxNotifier, type SeenState } from '../main/inbox/notifier';
import type { InboxItem } from '../shared/inbox';

const item = (id: string, over: Partial<InboxItem> = {}): InboxItem => ({
  v: 1, id, kind: 'mention', recipient: 'Ana', by: 'Ben', at: '2026-12-21T06:00:00.000Z', taskId: 'T', taskTitle: 'Task', taskFile: 't.md', scope: 'project', read: false, archived: false, ...over,
});

function setup(boxes: Array<{ root: string; items: InboxItem[] }> | null, stored: SeenState | null = null, focused = false) {
  const shown: Array<{ title: string; body: string }> = [];
  let saved: SeenState | null = stored;
  const state = { boxes };
  const n = createInboxNotifier({
    list: async () => state.boxes,
    load: () => stored,
    save: (s) => { saved = s; },
    notify: (title, body) => shown.push({ title, body }),
    focused: () => focused,
  });
  return { n, shown, state, saved: () => saved };
}

describe('inbox notifications', () => {
  it('never replays what was already there the first time a folder is seen', async () => {
    const t = setup([{ root: '/p/.inbox', items: [item('a'), item('b')] }]);
    await t.n.check();
    expect(t.shown).toEqual([]);
    expect(t.saved()?.roots).toEqual(['/p/.inbox']);
    t.state.boxes = [{ root: '/p/.inbox', items: [item('a'), item('b'), item('c')] }, { root: '/team/.inbox', items: [item('old')] }];
    await t.n.check();
    expect(t.shown.map((s) => s.title)).toEqual(['Ben mentioned you in a comment']);
    await t.n.check();
    expect(t.shown).toHaveLength(1);
  });

  it('skips read or archived items, stays quiet while the window is in front, and waits when nothing is known yet', async () => {
    const t = setup([{ root: '/p', items: [] }], { roots: ['/p'], ids: [] }, true);
    t.state.boxes = [{ root: '/p', items: [item('x'), item('y', { read: true }), item('z', { archived: true })] }];
    await t.n.check();
    expect(t.shown).toEqual([]);
    const u = setup(null);
    await u.n.check();
    expect(u.saved()).toBeNull();
  });

  it('puts several new items in one notification', async () => {
    const t = setup([{ root: '/p', items: [item('1'), item('2', { kind: 'assigned' })] }], { roots: ['/p'], ids: [] });
    await t.n.check();
    expect(t.shown).toEqual([{ title: '2 new in your inbox', body: 'Ben mentioned you in a comment: Task\nBen assigned you a task: Task' }]);
  });
});
