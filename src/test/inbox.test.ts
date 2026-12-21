import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { findMentions, inboxEventsFor, recipientKey, rosterOf, type InboxDraft } from '../shared/inbox';
import { blankTask, type Task } from '../shared/tasks';
import { deliver, deliverAll, eventId, inboxRootFor, listInbox, markRead, markUnread, sweepTmp } from '../main/inbox/inbox-store';
import { TaskService, type ServiceDeps } from '../main/tasks/service';
import type { TaskDirs } from '../main/tasks/task-store';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((d) => fs.rm(d, { recursive: true, force: true }))); });
async function tempDir(prefix: string) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  roots.push(dir);
  return dir;
}

const ROSTER = ['Hanat Samatar', 'Gabriel S Santiago', 'Chris McKinney', 'Ana', 'Anabel Ruiz'];

describe('findMentions', () => {
  it('matches names with spaces, case-insensitively, as the roster spells them', () => {
    expect(findMentions('@hanat samatar and @Chris McKinney, please look', ROSTER)).toEqual(['Hanat Samatar', 'Chris McKinney']);
  });
  it('prefers the longest known name and needs a word boundary after it', () => {
    expect(findMentions('ping @Anabel Ruiz', ROSTER)).toEqual(['Anabel Ruiz']);
    expect(findMentions('ping @Ana.', ROSTER)).toEqual(['Ana']);
    expect(findMentions('ping @Anabelle', ROSTER)).toEqual(['Anabelle']);
  });
  it('ignores e-mail addresses, code and repeated mentions', () => {
    expect(findMentions('write to ana@contoso.com', ROSTER)).toEqual([]);
    expect(findMentions('run `npm i @types/node` and see\n```\n@Ana\n```', ROSTER)).toEqual([]);
    expect(findMentions('@Ana @ana @ANA', ROSTER)).toEqual(['Ana']);
  });
  it('keeps unknown handles and e-mail mentions as written', () => {
    expect(findMentions('cc @hsamatar-orbis and @ana@contoso.com', ROSTER)).toEqual(['hsamatar-orbis', 'ana@contoso.com']);
  });
});

describe('recipientKey', () => {
  it('makes a safe folder name, and the same one for every spelling', () => {
    expect(recipientKey('Hanat Samatar')).toBe('hanat-samatar');
    expect(recipientKey('  HANAT   samatar ')).toBe('hanat-samatar');
    expect(recipientKey('José Núñez')).toBe('jose-nunez');
    expect(recipientKey('../../etc')).toBe('etc');
    expect(recipientKey('ana@contoso.com')).toBe('ana-contoso-com');
    expect(recipientKey('  ')).toBe('');
  });
});

const task = (over: Partial<Task> = {}) => blankTask({ id: 'T1', title: 'Fix the units', file: 'fix-the-units-t1.md', scope: 'project', assignee: 'Hanat Samatar', ...over });

describe('inboxEventsFor', () => {
  const opts = { roster: ROSTER, actor: 'Gabriel S Santiago', at: '2026-12-19T09:00:00.000Z' };

  it('makes one mention per person named in a new comment, and none for the author', () => {
    const before = task();
    const after = task({ comments: [{ at: '2026-12-19T09:00:00.000Z', by: 'Gabriel S Santiago', text: '@Hanat Samatar and @Chris McKinney: can you confirm? cc @Gabriel S Santiago' }] });
    const events = inboxEventsFor(before, after, opts);
    expect(events.map((e) => [e.kind, e.recipient, e.by, e.where])).toEqual([
      ['mention', 'Hanat Samatar', 'Gabriel S Santiago', 'comment'],
      ['mention', 'Chris McKinney', 'Gabriel S Santiago', 'comment'],
    ]);
  });

  it('does not repeat mentions from comments that were already there', () => {
    const old = { at: '2026-12-18T09:00:00.000Z', by: 'Chris McKinney', text: '@Hanat Samatar ping' };
    expect(inboxEventsFor(task({ comments: [old] }), task({ comments: [old], status: 'doing' }), opts)).toEqual([]);
  });

  it('tells only people newly mentioned in the notes', () => {
    const before = task({ body: 'Ask @Chris McKinney.' });
    const after = task({ body: 'Ask @Chris McKinney. Also @Hanat Samatar.' });
    expect(inboxEventsFor(before, after, opts).map((e) => [e.recipient, e.where])).toEqual([['Hanat Samatar', 'notes']]);
  });

  it('tells the assignee about each new link, unless they added it themselves', () => {
    const before = task({ links: [{ url: 'https://a.example/old' }] });
    const after = task({ links: [{ url: 'https://a.example/old' }, { url: 'https://orbisops.sharepoint.com/x.docx', title: 'Spec' }] });
    const events = inboxEventsFor(before, after, opts);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'link', recipient: 'Hanat Samatar', link: { url: 'https://orbisops.sharepoint.com/x.docx', title: 'Spec' } });
    expect(inboxEventsFor(before, after, { ...opts, actor: 'hanat samatar' })).toEqual([]);
    expect(inboxEventsFor(before, task({ ...after, assignee: '' }), opts)).toEqual([]);
  });

  it('builds the roster from assignees, comment authors and the user', () => {
    const t = task({ comments: [{ at: '', by: 'Chris McKinney', text: 'x' }] });
    expect(rosterOf([t], ['Gabriel S Santiago', 'hanat samatar'])).toEqual(['Hanat Samatar', 'Chris McKinney', 'Gabriel S Santiago']);
  });
});

const draft = (over: Partial<InboxDraft> = {}): InboxDraft => ({
  kind: 'mention', recipient: 'Hanat Samatar', by: 'Gabriel S Santiago', at: '2026-12-19T09:00:00.000Z',
  taskId: 'T1', taskTitle: 'Fix the units', taskFile: 'fix-the-units-t1.md', scope: 'project', where: 'comment', excerpt: '@Hanat Samatar look', ...over,
});

describe('inbox store', () => {
  let root: string;
  beforeEach(async () => { root = path.join(await tempDir('inbox-'), '.inbox'); });
  const itemFiles = async () => fs.readdir(path.join(root, 'hanat-samatar', 'items'));
  const tmpFiles = async () => fs.readdir(path.join(root, 'hanat-samatar', 'tmp'));

  it('delivers one complete file and leaves nothing in tmp/', async () => {
    const r = await deliver(root, draft(), 'dev-a');
    expect(r).toEqual({ id: eventId(draft()), created: true });
    expect(await itemFiles()).toEqual([`${r.id}.json`]);
    expect(await tmpFiles()).toEqual([]);
    const items = await listInbox(root, ['hanat samatar']);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'mention', recipient: 'Hanat Samatar', read: false });
  });

  it('is idempotent: the same event from two devices at once is one file with the same bytes', async () => {
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => deliver(root, draft(), i % 2 ? 'dev-a' : 'dev-b')));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await itemFiles()).toHaveLength(1);
    expect(await tmpFiles()).toEqual([]);
  });

  it('keeps every one of many events delivered in the same instant', async () => {
    const drafts = Array.from({ length: 300 }, (_, i) => draft({ excerpt: `@Hanat Samatar note ${i}`, by: i % 3 ? 'Chris McKinney' : 'Gabriel S Santiago' }));
    await Promise.all(drafts.map((d, i) => deliver(root, d, `dev-${i % 4}`)));
    expect(await itemFiles()).toHaveLength(300);
    expect(await tmpFiles()).toEqual([]);
    expect(await listInbox(root, ['Hanat Samatar'])).toHaveLength(300);
  });

  it('never shows a reader a partial file while writers are busy', async () => {
    const dir = path.join(root, 'hanat-samatar', 'items');
    let writing = true;
    let reads = 0;
    const reader = (async () => {
      while (writing) {
        const names = await fs.readdir(dir).catch(() => [] as string[]);
        for (const n of names) {
          const raw = await fs.readFile(path.join(dir, n), 'utf-8');
          expect(() => JSON.parse(raw)).not.toThrow();
          reads++;
        }
        await new Promise((r) => setImmediate(r));
      }
    })();
    await Promise.all(Array.from({ length: 200 }, (_, i) => deliver(root, draft({ excerpt: `x${i}`.repeat(200) }), 'dev-a')));
    writing = false;
    await reader;
    expect(reads).toBeGreaterThan(0);
    expect(await itemFiles()).toHaveLength(200);
  });

  it('read state is per device: either device marks it read, unread clears all', async () => {
    const { id } = await deliver(root, draft(), 'dev-a');
    await Promise.all([markRead(root, 'Hanat Samatar', [id], 'dev-a'), markRead(root, 'hanat samatar', [id], 'dev-b'), markRead(root, 'Hanat Samatar', [id], 'dev-a')]);
    expect((await listInbox(root, ['Hanat Samatar']))[0].read).toBe(true);
    expect((await fs.readdir(path.join(root, 'hanat-samatar', 'read'))).sort()).toEqual([`${id}~dev-a`, `${id}~dev-b`]);
    await markUnread(root, 'Hanat Samatar', [id]);
    expect((await listInbox(root, ['Hanat Samatar']))[0].read).toBe(false);
  });

  it('ignores ids that are not event ids, and files that are not events', async () => {
    const { id } = await deliver(root, draft(), 'dev-a');
    expect(await markRead(root, 'Hanat Samatar', ['../../x', 'nothex'], 'dev-a')).toBe(0);
    const items = path.join(root, 'hanat-samatar', 'items');
    await fs.writeFile(path.join(items, `${id} (1).json`), 'conflicted copy');
    await fs.writeFile(path.join(items, `${'a'.repeat(32)}.json`), '{"v":1,"id":"wrong"}');
    await fs.writeFile(path.join(items, `${'b'.repeat(32)}.json`), '{ not json');
    await fs.writeFile(path.join(root, 'hanat-samatar', 'tmp', `${'c'.repeat(32)}.dev.1.x`), '{"half":');
    expect((await listInbox(root, ['Hanat Samatar'])).map((i) => i.id)).toEqual([id]);
  });

  it('only shows the inbox of the given person', async () => {
    await deliver(root, draft(), 'dev-a');
    await deliver(root, draft({ recipient: 'Chris McKinney' }), 'dev-a');
    expect((await listInbox(root, ['Chris McKinney'])).map((i) => i.recipient)).toEqual(['Chris McKinney']);
    expect(await listInbox(root, [])).toEqual([]);
  });

  it('sweeps only old files from tmp/', async () => {
    await deliver(root, draft(), 'dev-a');
    const tmp = path.join(root, 'hanat-samatar', 'tmp');
    await fs.writeFile(path.join(tmp, 'old'), 'x');
    await fs.writeFile(path.join(tmp, 'fresh'), 'x');
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await fs.utimes(path.join(tmp, 'old'), old, old);
    expect(await sweepTmp(root)).toBe(1);
    expect(await fs.readdir(tmp)).toEqual(['fresh']);
  });

  it('refuses names that leave no folder, and reports failures without stopping the rest', async () => {
    const r = await deliverAll(root, [draft({ recipient: '!!!' }), draft()], 'dev-a');
    expect(r.created).toBe(1);
    expect(r.errors).toHaveLength(1);
  });

  it('puts project inboxes in the project and team inboxes in the team folder', () => {
    expect(inboxRootFor('/p/proj/tasks', 'project')).toBe(path.join('/p/proj', '.inbox'));
    expect(inboxRootFor('/shared/team', 'team')).toBe(path.join('/shared/team', '.inbox'));
  });
});

describe('the task service fills the inbox', () => {
  let dirs: TaskDirs;
  let svc: TaskService;
  let delivered = 0;
  let failures: string[] = [];
  const deps = (over: Partial<ServiceDeps['inbox']> = {}): ServiceDeps => ({
    trash: async () => undefined,
    commit: async () => ({ status: 'skipped', reason: 'test' }),
    now: () => new Date('2026-12-19T09:00:00.000Z'),
    inbox: { device: () => 'dev-a', me: () => 'Gabriel S Santiago, g.santiago@orbisops.com', delivered: () => { delivered++; }, failed: (m) => { failures.push(m); }, ...over },
  });
  beforeEach(async () => {
    const base = await tempDir('svc-inbox-');
    dirs = { project: path.join(base, 'proj', 'tasks'), team: null };
    await fs.mkdir(dirs.project!, { recursive: true });
    await fs.writeFile(path.join(dirs.project!, 'a.md'), '---\nid: A\ntitle: Units\nstatus: todo\nassignee: Hanat Samatar\n---\n');
    await fs.writeFile(path.join(dirs.project!, 'b.md'), '---\nid: B\ntitle: Slant range\nstatus: todo\nassignee: Chris McKinney\n---\n');
    delivered = 0;
    failures = [];
    svc = new TaskService(deps());
  });
  const root = () => inboxRootFor(dirs.project!, 'project');

  it('a comment from the board reaches the person mentioned', async () => {
    const r = await svc.userSave(dirs, { scope: 'project', id: 'A', fields: { addComment: '@Chris McKinney can you check the slant range?', commentBy: 'Gabriel S Santiago' } });
    expect(r.ok).toBe(true);
    expect((await listInbox(root(), ['Chris McKinney'])).map((i) => i.excerpt)).toEqual(['@Chris McKinney can you check the slant range?']);
    expect(delivered).toBe(1);
  });

  it('a link added from the board reaches the assignee', async () => {
    await svc.userSave(dirs, { scope: 'project', id: 'A', fields: { addLinks: [{ url: 'https://github.com/orbisoperations/cdp-falcon/issues/54', title: 'cdp-falcon #54' }] } });
    const items = await listInbox(root(), ['Hanat Samatar']);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'link', by: 'Gabriel S Santiago', link: { title: 'cdp-falcon #54' } });
  });

  it('an applied proposal tells people too, as coming from the agent', async () => {
    const p = await svc.proposeUpdate(dirs, 'A', undefined, { addComment: '@Hanat Samatar please confirm', commentBy: 'claude' }, 'claude');
    if (!p.ok) throw new Error(p.error);
    expect(await listInbox(root(), ['Hanat Samatar'])).toEqual([]);
    expect((await svc.apply(p.proposal.id)).ok).toBe(true);
    expect((await listInbox(root(), ['Hanat Samatar'])).map((i) => i.by)).toEqual(['claude']);
  });

  it('someone the board does not know yet is matched by the first word, as a handle', async () => {
    await svc.userSave(dirs, { scope: 'project', id: 'A', fields: { addComment: '@Tyler Lewis FYI', commentBy: 'Gabriel S Santiago' } });
    expect((await listInbox(root(), ['Tyler'])).length).toBe(1);
  });

  it('a broken inbox never fails the save', async () => {
    svc = new TaskService(deps({ device: () => 'NOT VALID' }));
    const r = await svc.userSave(dirs, { scope: 'project', id: 'A', fields: { addComment: '@Hanat Samatar hi', commentBy: 'Gabriel S Santiago' } });
    expect(r.ok).toBe(true);
    expect(failures.length).toBeGreaterThan(0);
  });
});

describe('createdBy', () => {
  let dirs: TaskDirs;
  const mk = (me: string) => new TaskService({
    trash: async () => undefined,
    commit: async () => ({ status: 'skipped', reason: 'test' }),
    now: () => new Date('2026-12-21T06:00:00.000Z'),
    me: () => me,
  });
  beforeEach(async () => {
    dirs = { project: path.join(await tempDir('created-by-'), 'proj', 'tasks'), team: null };
    await fs.mkdir(dirs.project!, { recursive: true });
  });
  const read = async (file: string) => fs.readFile(path.join(dirs.project!, file), 'utf-8');

  it('a task made on the board is created by the first name in "My name"', async () => {
    const r = await mk('Gabriel S Santiago, g.santiago@orbisops.com').userSave(dirs, { scope: 'project', fields: { title: 'Board task' } });
    if (!r.ok) throw new Error(r.error);
    expect(r.task.createdBy).toBe('Gabriel S Santiago');
    expect(await read(r.task.file)).toContain('createdBy: Gabriel S Santiago');
  });

  it('a task an agent proposes is created by the user, not the agent', async () => {
    const svc = mk('Gabriel S Santiago');
    const p = await svc.proposeCreate(dirs, 'project', { title: 'Agent task' }, 'claude-code');
    if (!p.ok) throw new Error(p.error);
    expect(p.proposal.changes.find((c) => c.field === 'Created by')?.to).toBe('Gabriel S Santiago');
    expect((await svc.apply(p.proposal.id)).ok).toBe(true);
    expect(await read(p.proposal.file)).toContain('createdBy: Gabriel S Santiago');
  });

  it('a named creator wins over the default, on the board and in a proposal', async () => {
    const svc = mk('Gabriel S Santiago');
    const r = await svc.userSave(dirs, { scope: 'project', fields: { title: 'For Hanat', createdBy: ' Hanat Samatar ' } });
    if (!r.ok) throw new Error(r.error);
    expect(r.task.createdBy).toBe('Hanat Samatar');
    const p = await svc.proposeCreate(dirs, 'project', { title: 'Asked by Chris', createdBy: 'Chris McKinney' }, 'claude-code');
    if (!p.ok) throw new Error(p.error);
    expect(p.proposal.changes.find((c) => c.field === 'Created by')?.to).toBe('Chris McKinney');
  });

  it('can be corrected later, and is refused when it is not one line', async () => {
    const svc = mk('Gabriel S Santiago');
    const r = await svc.userSave(dirs, { scope: 'project', fields: { title: 'T' } });
    if (!r.ok) throw new Error(r.error);
    const fixed = await svc.userSave(dirs, { scope: 'project', id: r.task.id, fields: { createdBy: 'Hanat Samatar' } });
    expect(fixed.ok && fixed.task.createdBy).toBe('Hanat Samatar');
    const bad = await svc.userSave(dirs, { scope: 'project', id: r.task.id, fields: { createdBy: 'a\nb' } });
    expect(bad.ok).toBe(false);
  });

  it('is empty, not invented, for older tasks and when "My name" is not set', async () => {
    await fs.writeFile(path.join(dirs.project!, 'old.md'), '---\nid: OLD\ntitle: Old\nstatus: todo\n---\n');
    const svc = mk('');
    const { tasks } = await svc.list(dirs);
    expect(tasks[0].createdBy).toBe('');
    const edited = await svc.userSave(dirs, { scope: 'project', id: 'OLD', fields: { status: 'doing' } });
    expect(edited.ok && edited.task.createdBy).toBe('');
    expect(await read('old.md')).not.toContain('createdBy');
    const r = await svc.userSave(dirs, { scope: 'project', fields: { title: 'Nobody' } });
    expect(r.ok && r.task.createdBy).toBe('');
  });
});

describe('more inbox events', () => {
  const opts = { roster: ROSTER, actor: 'Gabriel S Santiago', at: '2026-12-21T06:30:00.000Z' };

  it('tells the new assignee, on create and on hand-over, but not someone who assigns themselves', () => {
    expect(inboxEventsFor(null, task(), opts).map((e) => [e.kind, e.recipient])).toEqual([['assigned', 'Hanat Samatar']]);
    expect(inboxEventsFor(task(), task({ assignee: 'Chris McKinney' }), opts).map((e) => [e.kind, e.recipient])).toEqual([['assigned', 'Chris McKinney']]);
    expect(inboxEventsFor(task(), task({ status: 'doing' }), opts)).toEqual([]);
    expect(inboxEventsFor(null, task({ assignee: 'Gabriel S Santiago' }), opts)).toEqual([]);
  });

  it('tells the assignee and the creator about a new comment, once, and never its author', () => {
    const c = { at: '2026-12-21T06:30:00.000Z', by: 'Chris McKinney', text: 'Looks done to me.' };
    const after = task({ createdBy: 'Gabriel S Santiago', comments: [c] });
    const events = inboxEventsFor(task({ createdBy: 'Gabriel S Santiago' }), after, { ...opts, actor: 'Chris McKinney' });
    expect(events.map((e) => [e.kind, e.recipient, e.by, e.commentAt])).toEqual([
      ['comment', 'Hanat Samatar', 'Chris McKinney', c.at],
      ['comment', 'Gabriel S Santiago', 'Chris McKinney', c.at],
    ]);
    const mentioning = task({ createdBy: 'Gabriel S Santiago', comments: [{ ...c, text: '@Hanat Samatar done?' }] });
    expect(inboxEventsFor(task({ createdBy: 'Gabriel S Santiago' }), mentioning, opts).map((e) => [e.kind, e.recipient])).toEqual([
      ['mention', 'Hanat Samatar'],
      ['comment', 'Gabriel S Santiago'],
    ]);
  });

  it('names agents readably', async () => {
    const { displayActor, describeNewInboxItems } = await import('../shared/inbox');
    expect(displayActor('local-agent-mode-falcon-pm (via mcp-remote 0.19.0)')).toBe('Agent (falcon-pm)');
    expect(displayActor('claude-code')).toBe('Claude Code');
    expect(displayActor('Hanat Samatar')).toBe('Hanat Samatar');
    expect(displayActor('')).toBe('Someone');
    const one = describeNewInboxItems([{ ...draft(), v: 1, id: 'x', excerpt: '@Hanat Samatar look' }]);
    expect(one).toEqual({ title: 'Gabriel S Santiago mentioned you in a comment', body: 'Fix the units: @Hanat Samatar look' });
    const many = describeNewInboxItems(Array.from({ length: 5 }, (_, i) => ({ ...draft({ kind: 'assigned', taskTitle: `T${i}` }), v: 1 as const, id: `${i}` })));
    expect(many.title).toBe('5 new in your inbox');
    expect(many.body.split('\n')).toEqual(['Gabriel S Santiago assigned you a task: T0', 'Gabriel S Santiago assigned you a task: T1', 'Gabriel S Santiago assigned you a task: T2', 'and 2 more']);
  });
});

describe('archive', () => {
  it('takes items out of the inbox on every device, counts as read, and can be undone', async () => {
    const root = path.join(await tempDir('arch-'), '.inbox');
    const { markArchived, unarchive } = await import('../main/inbox/inbox-store');
    const { id } = await deliver(root, draft(), 'dev-a');
    await markArchived(root, 'Hanat Samatar', [id], 'dev-b');
    expect((await listInbox(root, ['Hanat Samatar']))[0]).toMatchObject({ archived: true, read: true });
    await unarchive(root, 'Hanat Samatar', [id]);
    expect((await listInbox(root, ['Hanat Samatar']))[0]).toMatchObject({ archived: false, read: true });
  });
});

describe('approving your own proposals', () => {
  let dirs: TaskDirs;
  let svc: TaskService;
  beforeEach(async () => {
    const base = await tempDir('approve-');
    dirs = { project: path.join(base, 'proj', 'tasks'), team: null };
    await fs.mkdir(dirs.project!, { recursive: true });
    await fs.writeFile(path.join(dirs.project!, 'z.md'), '---\nid: Z\ntitle: Mine\nstatus: todo\nassignee: Gabriel S Santiago\n---\n');
    svc = new TaskService({
      trash: async () => undefined,
      commit: async () => ({ status: 'skipped', reason: 'test' }),
      now: () => new Date('2026-12-21T06:30:00.000Z'),
      me: () => 'Gabriel S Santiago',
      inbox: { device: () => 'dev-a', me: () => 'Gabriel S Santiago' },
    });
  });

  it('a link or comment you just approved arrives read; a mention of you stays unread', async () => {
    const p = await svc.proposeUpdate(dirs, 'Z', undefined, { addLinks: [{ url: 'https://example.com/doc' }], addComment: 'Updated the notes', commentBy: 'claude' }, 'claude');
    if (!p.ok) throw new Error(p.error);
    expect((await svc.apply(p.proposal.id)).ok).toBe(true);
    const items = await listInbox(inboxRootFor(dirs.project!, 'project'), ['Gabriel S Santiago']);
    expect(items.map((i) => [i.kind, i.read]).sort()).toEqual([['comment', true], ['link', true]]);
    const m = await svc.proposeUpdate(dirs, 'Z', undefined, { addComment: '@Gabriel S Santiago please check', commentBy: 'claude' }, 'claude');
    if (!m.ok) throw new Error(m.error);
    await svc.apply(m.proposal.id);
    const after = await listInbox(inboxRootFor(dirs.project!, 'project'), ['Gabriel S Santiago']);
    expect(after.find((i) => i.kind === 'mention')?.read).toBe(false);
  });
});

describe('bulk proposals are grouped', () => {
  it('marks proposals from one call with the same batch, and a single one with none', async () => {
    const base = await tempDir('batch-');
    const dirs = { project: path.join(base, 'proj', 'tasks'), team: null };
    await fs.mkdir(dirs.project, { recursive: true });
    const svc = new TaskService({ trash: async () => undefined, commit: async () => ({ status: 'skipped', reason: 't' }), now: () => new Date() });
    const two = await svc.proposeCreateMany(dirs, [{ input: { title: 'A' } }, { input: { title: 'B' } }], 'claude');
    if (!two.ok) throw new Error(two.error);
    expect(two.proposals[0].batch).toMatch(/^b-/);
    expect(new Set(two.proposals.map((p) => p.batch)).size).toBe(1);
    const one = await svc.proposeCreateMany(dirs, [{ input: { title: 'C' } }], 'claude');
    expect(one.ok && one.proposals[0].batch).toBeUndefined();
    const { groupProposals } = await import('../renderer/components/Tasks/ProposalsDialog');
    const groups = groupProposals(svc.listProposals());
    expect(groups.map((g) => g.items.length)).toEqual([2, 1]);
  });
});
