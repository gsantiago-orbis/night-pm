import { describe, it, expect } from 'vitest';
import { parseTaskFile, serializeTask, validateTaskInput, normalizeStatus } from '../main/tasks/task-file';
import { blankTask, type Task } from '../shared/tasks';

const ok = (raw: string, file = 'a-1.md') => {
  const r = parseTaskFile(raw, file, 'project');
  if (!r.ok) throw new Error(r.error);
  return r.task;
};

describe('parseTaskFile', () => {
  it('reads every field', () => {
    const t = ok('---\nid: t1\ntitle: Write spec\nstatus: doing\nassignee: ana\ndue: 2026-03-31\npriority: high\ntags: [a, b]\nlinks:\n  - url: https://x.test/a\n    title: Spec\n  - https://y.test\ncreated: 2026-01-01T00:00:00.000Z\nupdated: 2026-01-02T00:00:00.000Z\n---\n\nSome *notes*.\n');
    expect(t).toMatchObject({ id: 't1', title: 'Write spec', status: 'doing', assignee: 'ana', due: '2026-03-31', priority: 'high', tags: ['a', 'b'] });
    expect(t.links).toEqual([{ url: 'https://x.test/a', title: 'Spec' }, { url: 'https://y.test' }]);
    expect(t.body).toBe('Some *notes*.');
  });
  it('keeps dates as text instead of turning them into Date objects', () => {
    expect(ok('---\ntitle: x\ndue: 2026-03-31\n---\n').due).toBe('2026-03-31');
  });
  it('accepts CRLF files and a byte-order mark (what Windows and SharePoint produce)', () => {
    const t = ok('\uFEFF---\r\ntitle: Win\r\nstatus: done\r\n---\r\n\r\nbody\r\n');
    expect(t).toMatchObject({ title: 'Win', status: 'done' });
    expect(t.body).toBe('body');
  });
  it('maps status synonyms and falls back to todo', () => {
    for (const [v, s] of [['In Progress', 'doing'], ['created', 'todo'], ['Complete', 'done'], ['waiting', 'blocked'], ['???', 'todo'], ['', 'todo']] as const) expect(normalizeStatus(v)).toBe(s);
  });
  it('takes tags written as a comma list and strips #', () => {
    expect(ok('---\ntitle: x\ntags: "#a, b, a"\n---\n').tags).toEqual(['a', 'b']);
  });
  it('shows a plain markdown note too: id from the file name, title from the first heading', () => {
    const t = ok('# Call the vendor\n\nRing them.\n', 'call-vendor.md');
    expect(t).toMatchObject({ id: 'call-vendor', title: 'Call the vendor', status: 'todo' });
    expect(t.body).toContain('Ring them.');
  });
  it('reports invalid YAML instead of throwing', () => {
    const r = parseTaskFile('---\ntitle: [unclosed\n---\n', 'bad.md', 'project');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/not valid YAML/);
  });
  it('rejects front matter that is not a mapping', () => {
    expect(parseTaskFile('---\n- a\n- b\n---\n', 'l.md', 'project').ok).toBe(false);
  });
  it('does not end the front matter at a --- inside a value', () => {
    expect(ok('---\ntitle: a---b\nstatus: done\n---\n').title).toBe('a---b');
  });
  it('handles empty front matter', () => {
    expect(ok('---\n---\n\nhello\n', 'e.md')).toMatchObject({ id: 'e', title: 'e', body: 'hello' });
  });
});

describe('serializeTask', () => {
  const base: Task = blankTask({ id: 't1', title: 'Write spec', status: 'doing', assignee: 'ana', due: '2026-03-31', priority: 'high', tags: ['a'], links: [{ url: 'https://x.test', title: 'X' }], created: '2026-01-01T00:00:00.000Z', updated: '2026-01-02T00:00:00.000Z', body: 'Notes\n\n- one', file: 'w.md', scope: 'project', extra: {}, hash: '' });

  it('round-trips and is stable (parse → serialize → parse → serialize is the same text)', () => {
    const once = serializeTask(base);
    const again = serializeTask(ok(once, 'w.md'));
    expect(again).toBe(once);
    expect(ok(once, 'w.md')).toMatchObject({ ...base, hash: '' });
  });
  it('keeps keys it does not know', () => {
    const raw = '---\nid: t1\ntitle: x\nstatus: todo\nestimate: 3h\nsharepoint:\n  site: ops\n  item: 42\ncreated: a\nupdated: b\n---\n';
    const t = ok(raw);
    expect(t.extra).toEqual({ estimate: '3h', sharepoint: { site: 'ops', item: 42 } });
    const out = serializeTask({ ...t, status: 'done' });
    expect(out).toContain('estimate: 3h');
    expect(out).toContain('item: 42');
    expect(out).toContain('status: done');
  });
  it('leaves out empty optional fields and writes LF only', () => {
    const out = serializeTask({ ...base, assignee: '', due: '', priority: '', tags: [], links: [], body: '' });
    expect(out).not.toMatch(/assignee|due|priority|tags|links/);
    expect(out).not.toContain('\r');
    expect(out.endsWith('---\n')).toBe(true);
  });
  it('quotes values that would otherwise change meaning', () => {
    const tricky = { ...base, title: 'Fix: the "thing" #3', assignee: 'yes', tags: ['null', '123'] };
    const back = ok(serializeTask(tricky), 'w.md');
    expect(back.title).toBe('Fix: the "thing" #3');
    expect(back.assignee).toBe('yes');
    expect(back.tags).toEqual(['null', '123']);
  });
});

describe('validateTaskInput', () => {
  it('accepts a good input', () => {
    expect(validateTaskInput({ title: 'x', status: 'doing', due: '2026-03-31', priority: 'low', assignee: 'ana', tags: ['a'], links: [{ url: 'https://a.test' }, { url: 'mailto:a@b.test' }] })).toBeNull();
    expect(validateTaskInput({ due: '2026-03-31T10:00:00Z' })).toBeNull();
    expect(validateTaskInput({ due: '', priority: '' })).toBeNull();
  });
  it.each([
    [{ title: '  ' }, /Title/], [{ title: 'x'.repeat(301) }, /300/], [{ status: 'finished' }, /Status/], [{ priority: 'urgent' }, /Priority/],
    [{ due: 'tomorrow' }, /Due/], [{ due: '31/03/2026' }, /Due/], [{ assignee: 'a\nb' }, /single line/], [{ tags: ['a,b'] }, /Tags/], [{ tags: [''] }, /Tags/],
  ])('rejects %j', (input, message) => expect(validateTaskInput(input)).toMatch(message));
  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'vscode://x', 'not a url', '//evil.test', 'C:\\Windows\\system32'])(
    'refuses the link %s',
    (url) => expect(validateTaskInput({ links: [{ url }] })).toMatch(/not allowed/),
  );
});
