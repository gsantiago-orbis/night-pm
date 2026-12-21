// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { TasksView } from '../renderer/components/Tasks/TasksView';
import { describeResult } from '../renderer/components/Tasks/ProposalsDialog';
import type { TaskConflict } from '../shared/conflict';
import { blankTask, type ApplyResult, type Proposal, type Task } from '../shared/tasks';

const task = (over: Partial<Task> & { title: string }): Task => blankTask({
  id: over.title, status: 'todo', assignee: '', due: '', priority: '', tags: [], links: [], created: '', updated: '', body: '',
  file: `${over.title}.md`, scope: 'project', extra: {}, hash: `h-${over.title}`, ...over,
});

const TASKS: Task[] = [
  task({ title: 'Write spec', assignee: 'Ana', status: 'doing', due: '2000-01-01', priority: 'high', links: [{ url: 'https://sp.test/spec', title: 'Spec doc' }] }),
  task({ title: 'Review API', assignee: 'ana', status: 'blocked' }),
  task({ title: 'Plan offsite', assignee: 'Bo', scope: 'team' }),
  task({ title: 'Orphan' }),
  task({ title: 'Shipped', assignee: 'Cy', status: 'done' }),
];

const proposal = (over: Partial<Proposal>): Proposal => ({
  id: 'p-1', kind: 'update', scope: 'project', taskId: 'x', file: 'x.md', title: 'Write spec', summary: 's', proposedBy: 'claude-code',
  createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  changes: [{ field: 'Status', from: 'doing', to: 'done' }], ...over,
});

const api = {
  list: vi.fn(),
  proposals: vi.fn(),
  apply: vi.fn(),
  reject: vi.fn(async () => true),
  save: vi.fn(),
  delete: vi.fn(),
  importTodos: vi.fn(),
  listArchived: vi.fn(async (): Promise<unknown[]> => []),
  restore: vi.fn(),
  saveReport: vi.fn(),
  resolveConflict: vi.fn(),
  onChanged: vi.fn(() => () => undefined),
};

const settings = { get: vi.fn(), set: vi.fn(async () => undefined) };
const inbox = {
  list: vi.fn(async (): Promise<{ items: unknown[]; hasIdentity: boolean }> => ({ items: [], hasIdentity: true })),
  markRead: vi.fn(async () => ({ ok: true })),
  markUnread: vi.fn(async () => ({ ok: true })),
  archive: vi.fn(async () => ({ ok: true })),
  unarchive: vi.fn(async () => ({ ok: true })),
  onChanged: vi.fn(() => () => undefined),
};

function setup(opts: { conflicts?: TaskConflict[]; tasks?: Task[]; proposals?: Proposal[]; dirs?: { project: string | null; team: string | null }; problems?: Array<{ file: string; scope: 'project' | 'team'; error: string }> } = {}) {
  api.list.mockResolvedValue({ conflicts: opts.conflicts ?? [], tasks: opts.tasks ?? TASKS, problems: opts.problems ?? [], dirs: opts.dirs ?? { project: '/p/tasks', team: '/team' } });
  api.proposals.mockResolvedValue(opts.proposals ?? []);
  return render(<TasksView onClose={() => undefined} />);
}
const column = (name: string) => screen.getByRole('listitem', { name });
const titlesIn = (name: string) => within(column(name)).queryAllByRole('button').map((b) => b.textContent ?? '');

beforeEach(() => {
  vi.clearAllMocks();
  api.save.mockResolvedValue({ ok: true, task: TASKS[0] });
  api.delete.mockResolvedValue({ ok: true });
  api.apply.mockResolvedValue({ ok: true, commit: { status: 'committed', sha: 'abc1234' } });
  settings.get.mockResolvedValue({ myName: 'ana' });
  inbox.list.mockResolvedValue({ items: [], hasIdentity: true });
  (window as unknown as { appAPI: unknown }).appAPI = { tasks: api, settings, inbox };
});
afterEach(cleanup);

describe('board', () => {
  it('shows pending work per member, case-insensitively merged, with Unassigned and without finished work', async () => {
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    const names = screen.getAllByRole('listitem').map((c) => c.getAttribute('aria-label'));
    expect(names).toEqual(['Ana', 'Bo', 'Unassigned']);
    expect(titlesIn('Ana').join(' ')).toMatch(/Review API.*Write spec/s); // blocked first
    expect(screen.queryByText('Shipped')).toBeNull();
    expect(within(column('Ana')).getByText('1 blocked')).toBeTruthy();
  });
  it('switches to status columns and can reveal done work', async () => {
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    fireEvent.click(screen.getByRole('button', { name: 'By status' }));
    expect(screen.getAllByRole('listitem').map((c) => c.getAttribute('aria-label'))).toEqual(['To do', 'In progress', 'Blocked']);
    fireEvent.click(screen.getByLabelText('Show done'));
    expect(screen.getAllByRole('listitem').map((c) => c.getAttribute('aria-label'))).toEqual(['To do', 'In progress', 'Blocked', 'Done']);
    expect(within(column('Done')).getByText('Shipped')).toBeTruthy();
  });
  it('shows due dates, overdue state, attached links, priority and team badge on cards', async () => {
    setup();
    const card = (await screen.findByText('Write spec')).closest('button')!;
    expect(within(card).getByTitle('Overdue')).toBeTruthy();
    expect(within(card).getByTitle('1 attached link')).toBeTruthy();
    expect(within(card).getByTitle('high priority')).toBeTruthy();
    expect(within(screen.getByText('Plan offsite').closest('button')!).getByText('Team')).toBeTruthy();
  });
  it('searches across title, notes, tags and link text', async () => {
    setup();
    await screen.findByText('Write spec');
    fireEvent.change(screen.getByLabelText('Search tasks'), { target: { value: 'spec doc' } });
    expect(screen.getByText('Write spec')).toBeTruthy();
    expect(screen.queryByText('Orphan')).toBeNull();
  });
  it('explains an empty setup and lists unreadable files', async () => {
    setup({ tasks: [], dirs: { project: null, team: null } });
    expect(await screen.findByText(/Open a project, or set a shared team folder/)).toBeTruthy();
    cleanup();
    setup({ problems: [{ file: 'broken.md', scope: 'project', error: 'Front matter is not valid YAML' }] });
    fireEvent.click(await screen.findByRole('button', { name: /1 file could not be read/ }));
    expect(screen.getByText(/Front matter is not valid YAML/)).toBeTruthy();
  });
});

describe('moving cards', () => {
  function drag(from: string, to: string) {
    const card = screen.getByText(from).closest('button')!;
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' };
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(column(to), { dataTransfer });
    fireEvent.drop(column(to), { dataTransfer });
  }
  it('dropping on another member reassigns the task, sending the hash it was read with', async () => {
    setup();
    await screen.findByText('Orphan');
    drag('Orphan', 'Bo');
    await waitFor(() => expect(api.save).toHaveBeenCalledWith({ scope: 'project', id: 'Orphan', expectedHash: 'h-Orphan', fields: { assignee: 'Bo' } }));
  });
  it('dropping on Unassigned clears the assignee', async () => {
    setup();
    await screen.findByText('Plan offsite');
    drag('Plan offsite', 'Unassigned');
    await waitFor(() => expect(api.save).toHaveBeenCalledWith({ scope: 'team', id: 'Plan offsite', expectedHash: 'h-Plan offsite', fields: { assignee: '' } }));
  });
  it('dropping on the same member does nothing', async () => {
    setup();
    await screen.findByText('Write spec');
    drag('Write spec', 'Ana');
    expect(api.save).not.toHaveBeenCalled();
  });
  it('in status view a drop changes the status', async () => {
    setup();
    await screen.findByText('Orphan');
    fireEvent.click(screen.getByRole('button', { name: 'By status' }));
    drag('Orphan', 'In progress');
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'Orphan', fields: { status: 'doing' } })));
  });
  it('shows the reason when the task changed elsewhere', async () => {
    api.save.mockResolvedValue({ ok: false, error: 'This task was changed elsewhere. Reload and try again.' });
    setup();
    await screen.findByText('Orphan');
    drag('Orphan', 'Bo');
    expect((await screen.findByRole('alert')).textContent).toMatch(/changed elsewhere/);
  });
});

describe('editing a task and its links', () => {
  async function open(title: string) {
    setup();
    fireEvent.click((await screen.findByText(title)).closest('button')!);
    return screen.findByRole('dialog');
  }
  it('lists attached links as safe anchors and removes one', async () => {
    const dialog = await open('Write spec');
    const link = within(dialog).getByRole('link', { name: /Spec doc/ });
    expect(link.getAttribute('href')).toBe('https://sp.test/spec');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove link Spec doc' }));
    expect(within(dialog).queryByRole('link')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'Write spec', expectedHash: 'h-Write spec', fields: expect.objectContaining({ links: [] }) })));
  });
  it('attaches a link with a title, and saves it with the task', async () => {
    const dialog = await open('Orphan');
    fireEvent.change(within(dialog).getByLabelText('Link URL'), { target: { value: 'https://contoso.sharepoint.com/doc' } });
    fireEvent.change(within(dialog).getByLabelText('Link title'), { target: { value: 'Contract' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    expect(within(dialog).getByRole('link', { name: /Contract/ })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ fields: expect.objectContaining({ links: [{ url: 'https://contoso.sharepoint.com/doc', title: 'Contract' }] }) })));
  });
  it('saves a link that was typed but not added yet', async () => {
    const dialog = await open('Orphan');
    fireEvent.change(within(dialog).getByLabelText('Link URL'), { target: { value: 'https://typed.test' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ fields: expect.objectContaining({ links: [{ url: 'https://typed.test' }] }) })));
  });
  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'vscode://x', 'not a url'])('refuses the link %s', async (url) => {
    const dialog = await open('Orphan');
    fireEvent.change(within(dialog).getByLabelText('Link URL'), { target: { value: url } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/Only http, https and mailto/);
    expect(within(dialog).queryByRole('link')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(api.save).not.toHaveBeenCalled();
  });
  it('refuses a duplicate link', async () => {
    const dialog = await open('Write spec');
    fireEvent.change(within(dialog).getByLabelText('Link URL'), { target: { value: 'https://sp.test/spec' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add link' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/already attached/);
  });
  it('requires a title and shows a save error from the main process', async () => {
    const dialog = await open('Orphan');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: '  ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/title is required/);
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Orphan' } });
    api.save.mockResolvedValueOnce({ ok: false, error: 'This task was changed elsewhere. Reload and try again.' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toMatch(/changed elsewhere/));
  });
  it('creates a task in the chosen folder', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /New task/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Brand new' } });
    fireEvent.change(within(dialog).getByLabelText('Assignee'), { target: { value: 'Dee' } });
    fireEvent.click(within(dialog).getByLabelText('Shared team folder'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith({ scope: 'team', id: undefined, expectedHash: undefined, fields: expect.objectContaining({ title: 'Brand new', assignee: 'Dee', status: 'todo' }) }));
  });
  it('by member, each card shows its status (label and colour edge); by status, the column says it', async () => {
    setup({ tasks: [task({ title: 'Working', status: 'doing', assignee: 'Ana' }), task({ title: 'Stuck', status: 'blocked', assignee: 'Ana' })] });
    const working = (await screen.findByText('Working')).closest('[data-status]') as HTMLElement;
    expect(working.getAttribute('data-status')).toBe('doing');
    expect(within(working).getByText('In progress')).toBeTruthy();
    expect(working.className).toMatch(/border-l-4/);
    const stuck = screen.getByText('Stuck').closest('[data-status]') as HTMLElement;
    expect(within(stuck).getByText('Blocked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'By status' }));
    const again = (await screen.findAllByText('Working'))[0].closest('[data-status]') as HTMLElement;
    expect(again.className).not.toMatch(/border-l-4/);
  });
  it('reserves the priority dot slot so titles with and without a priority align', async () => {
    setup({ tasks: [task({ title: 'Urgent', priority: 'high', assignee: 'Ana' }), task({ title: 'Plain', assignee: 'Ana' })] });
    const rowOf = async (t: string) => (await screen.findByText(t)).parentElement as HTMLElement;
    for (const t of ['Urgent', 'Plain']) expect((await rowOf(t)).firstElementChild?.className).toMatch(/\bw-2\b/);
  });
  it('the task opens as a full page with a way back, and Escape or Back returns to the board', async () => {
    setup();
    fireEvent.click(await screen.findByText('Orphan'));
    const page = await screen.findByRole('dialog', { name: 'Edit task' });
    expect(within(page).getByRole('heading', { name: 'Edit task' })).toBeTruthy();
    expect(page.className).toMatch(/inset-0/);
    fireEvent.click(within(page).getByRole('button', { name: /Back to tasks/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByText('Orphan'));
    fireEvent.keyDown(await screen.findByLabelText('Title'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.save).not.toHaveBeenCalled();
  });
  it('a card has a delete button on the board that asks first, then deletes with confirmation', async () => {
    setup();
    await screen.findByText('Orphan');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Orphan' }));
    expect(api.delete).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/\.archive\/tasks/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Orphan' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete task' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith({ scope: 'project', id: 'Orphan', expectedHash: 'h-Orphan' }, true));
    expect((await screen.findByRole('status')).textContent).toMatch(/moved to \.archive\/tasks/);
  });
  it('shows why a board delete failed', async () => {
    api.delete.mockResolvedValueOnce({ ok: false, error: 'This task was changed elsewhere. Reload and try again.' });
    setup();
    await screen.findByText('Orphan');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Orphan' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete task' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/changed elsewhere/);
  });
  it('delete needs a second click, then sends the confirmation', async () => {
    const dialog = await open('Orphan');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete…' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(within(dialog).getByRole('button', { name: 'Delete…' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete…' }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Archive task/ }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith({ scope: 'project', id: 'Orphan', expectedHash: 'h-Orphan' }, true));
  });
});

describe('proposals inbox', () => {
  it('shows how many are waiting and what each would change', async () => {
    setup({ proposals: [proposal({}), proposal({ id: 'p-2', kind: 'create', title: 'New one', changes: [{ field: 'Title', from: '', to: 'New one' }] })] });
    const button = await screen.findByRole('button', { name: /Proposals/ });
    await waitFor(() => expect(within(button).getByLabelText('2 waiting')).toBeTruthy());
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Change')).toBeTruthy();
    expect(within(dialog).getByText('New task')).toBeTruthy();
    expect(within(dialog).getAllByText(/Claude Code/).length).toBe(2);
    expect(within(dialog).getByText('doing')).toBeTruthy();
    expect(within(dialog).getByText('done')).toBeTruthy();
  });
  it('groups proposals from one bulk request, collapsed, with one apply for the group', async () => {
    setup({ proposals: [
      proposal({ id: 'p-a', batch: 'b-1', title: 'First' }),
      proposal({ id: 'p-b', batch: 'b-1', title: 'Second', taskId: 'y', file: 'y.md' }),
      proposal({ id: 'p-c', title: 'Alone', taskId: 'z', file: 'z.md' }),
    ] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    const dialog = await screen.findByRole('dialog');
    const group = within(dialog).getByLabelText('2 changes from one request');
    expect(within(group).getByText('First')).toBeTruthy();
    expect(within(group).queryByText('doing')).toBeNull();
    fireEvent.click(within(group).getByRole('button', { name: 'Show details' }));
    expect(within(group).getAllByText('doing').length).toBe(2);
    fireEvent.click(within(group).getByRole('button', { name: /Apply these 2/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(2));
    expect(api.apply.mock.calls.map((c: unknown[]) => c[0])).toEqual(['p-a', 'p-b']);
  });
  it('shows when a proposal expires', async () => {
    setup({ proposals: [proposal({})] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    expect((await screen.findByRole('dialog')).textContent).toMatch(/expires in/);
  });
  it('apply sends only the id (no delete confirmation) and reports the commit', async () => {
    setup({ proposals: [proposal({})] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Apply/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledWith('p-1', undefined));
    expect((await screen.findByRole('status')).textContent).toMatch(/Applied and committed \(abc1234\)/);
  });
  it('reject discards it without applying', async () => {
    setup({ proposals: [proposal({})] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith('p-1'));
    expect(api.apply).not.toHaveBeenCalled();
  });
  it('a delete proposal cannot be applied in one click: it needs the second confirmation, which alone sends confirmDelete', async () => {
    setup({ proposals: [proposal({ id: 'p-9', kind: 'delete', title: 'Doomed', changes: [{ field: 'Title', from: 'Doomed', to: '' }] })] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    expect(screen.queryByRole('button', { name: /^Apply/ })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Review delete…' }));
    expect(api.apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(api.apply).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Review delete…' }));
    fireEvent.click(screen.getByRole('button', { name: /Archive task/ }));
    await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));
    expect(api.apply).toHaveBeenCalledWith('p-9', { confirmDelete: true });
  });
  it('shows why a stale proposal could not be applied', async () => {
    api.apply.mockResolvedValue({ ok: false, error: 'The task changed on disk after this was proposed. Nothing was written.' });
    setup({ proposals: [proposal({})] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Apply/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/changed on disk.*Nothing was written/);
  });
  describe('applying several at once', () => {
    const three = () => [
      proposal({ id: 'p-a', title: 'Alpha' }),
      proposal({ id: 'p-b', title: 'Bravo' }),
      proposal({ id: 'p-c', kind: 'delete', title: 'Doomed', changes: [{ field: 'Title', from: 'Doomed', to: '' }] }),
    ];
    const openInbox = async () => { fireEvent.click(await screen.findByRole('button', { name: /Proposals/ })); return screen.findByRole('dialog'); };

    it('has no bulk bar for a single proposal', async () => {
      setup({ proposals: [proposal({})] });
      const dialog = await openInbox();
      expect(within(dialog).queryByRole('button', { name: /Apply all/ })).toBeNull();
    });
    it('applies only the ticked proposals, one after another', async () => {
      setup({ proposals: three() });
      const dialog = await openInbox();
      fireEvent.click(within(dialog).getByLabelText('Select Alpha'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply selected (1)' }));
      await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(1));
      expect(api.apply).toHaveBeenCalledWith('p-a', undefined);
    });
    it('Apply all asks first, then applies everything except deletes', async () => {
      setup({ proposals: three() });
      const dialog = await openInbox();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply all (2)' }));
      expect(api.apply).not.toHaveBeenCalled();
      expect(within(dialog).getByRole('alertdialog').textContent).toMatch(/Deletes are not included/);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply 2' }));
      await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(2));
      expect(api.apply.mock.calls.map((c) => c[0])).toEqual(['p-a', 'p-b']);
      expect(api.apply).not.toHaveBeenCalledWith('p-c', expect.anything());
    });
    it('a failure on one does not stop the rest, and is reported', async () => {
      api.apply.mockResolvedValueOnce({ ok: false, error: 'The task changed on disk after this was proposed. Nothing was written.' });
      setup({ proposals: three() });
      const dialog = await openInbox();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply all (2)' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Apply 2' }));
      await waitFor(() => expect(api.apply).toHaveBeenCalledTimes(2));
      expect((await within(dialog).findByRole('alert')).textContent).toMatch(/changed on disk/);
    });
    it('rejects the ticked ones in bulk without applying', async () => {
      setup({ proposals: three() });
      const dialog = await openInbox();
      fireEvent.click(within(dialog).getByLabelText('Select all proposals'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reject selected' }));
      await waitFor(() => expect(api.reject).toHaveBeenCalledTimes(2));
      expect(api.apply).not.toHaveBeenCalled();
    });
    it('shows which project each change lands in', async () => {
      setup({ proposals: [proposal({ id: 'p-a', file: '/x/Team-Members/tasks/a.md' }), proposal({ id: 'p-b', file: '/x/Personal-Tasks/tasks/b.md' })] });
      const dialog = await openInbox();
      expect(within(dialog).getByText('In Team-Members')).toBeTruthy();
      expect(within(dialog).getByText('In Personal-Tasks')).toBeTruthy();
    });
  });
  it('says so when nothing is waiting', async () => {
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    expect(await screen.findByText(/No changes are waiting/)).toBeTruthy();
  });
});

describe('notification asked for the proposals', () => {
  it('opens the proposals list when the app was told to', async () => {
    const { useAppStore } = await import('../renderer/store');
    useAppStore.getState().requestProposals(true);
    setup({ proposals: [proposal({})] });
    expect(await screen.findByRole('dialog', { name: 'Proposed changes' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(useAppStore.getState().proposalsRequested).toBe(false));
  });
});

describe('list view', () => {
  const openList = async () => {
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    return screen.findByRole('table', { name: 'Tasks' });
  };
  const rowTitles = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].textContent);

  it('lists the open tasks soonest-due first, tasks without a date last', async () => {
    const table = await openList();
    expect(rowTitles(table)).toEqual(['Write spec', 'Orphan', 'Plan offsite', 'Review API']);
  });
  it('sorts by a column and flips the direction on a second click', async () => {
    const table = await openList();
    fireEvent.click(within(table).getByRole('button', { name: 'Title' }));
    expect(rowTitles(table)).toEqual(['Orphan', 'Plan offsite', 'Review API', 'Write spec']);
    expect(within(table).getByRole('columnheader', { name: 'Title' }).getAttribute('aria-sort')).toBe('ascending');
    fireEvent.click(within(table).getByRole('button', { name: 'Title' }));
    expect(rowTitles(table)).toEqual(['Write spec', 'Review API', 'Plan offsite', 'Orphan']);
    expect(within(table).getByRole('columnheader', { name: 'Title' }).getAttribute('aria-sort')).toBe('descending');
  });
  it('opens a task from its title', async () => {
    const table = await openList();
    fireEvent.click(within(table).getByRole('button', { name: 'Orphan' }));
    expect(await screen.findByRole('dialog', { name: 'Edit task' })).toBeTruthy();
  });
  it('changes the status and assignee of several selected tasks, one save each', async () => {
    const table = await openList();
    fireEvent.click(within(table).getByLabelText('Select Orphan'));
    fireEvent.click(within(table).getByLabelText('Select Plan offsite'));
    const bar = await screen.findByRole('region', { name: 'Selected tasks' });
    expect(within(bar).getByText('2 selected')).toBeTruthy();
    fireEvent.change(within(bar).getByLabelText('Assign to'), { target: { value: 'Dee' } });
    fireEvent.click(within(bar).getByRole('button', { name: /Apply to 2/ }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
    expect(api.save).toHaveBeenCalledWith({ scope: 'project', id: 'Orphan', expectedHash: 'h-Orphan', fields: { assignee: 'Dee' } });
    expect(api.save).toHaveBeenCalledWith({ scope: 'team', id: 'Plan offsite', expectedHash: 'h-Plan offsite', fields: { assignee: 'Dee' } });
    expect((await screen.findByRole('status')).textContent).toMatch(/Changed 2 tasks/);
  });
  it('select all, then archive asks first and deletes each with confirmation', async () => {
    const table = await openList();
    fireEvent.click(within(table).getByLabelText('Select all tasks'));
    const bar = await screen.findByRole('region', { name: 'Selected tasks' });
    expect(within(bar).getByText('4 selected')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: /Delete…/ }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(within(bar).getByRole('button', { name: 'Archive 4' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledTimes(4));
    expect(api.delete).toHaveBeenCalledWith({ scope: 'project', id: 'Orphan', expectedHash: 'h-Orphan' }, true);
  });
  it('reports how many could not be changed and keeps going', async () => {
    api.save.mockResolvedValueOnce({ ok: false, error: 'changed elsewhere' });
    const table = await openList();
    fireEvent.click(within(table).getByLabelText('Select all tasks'));
    const bar = await screen.findByRole('region', { name: 'Selected tasks' });
    fireEvent.change(within(bar).getByLabelText('Assign to'), { target: { value: 'Dee' } });
    fireEvent.click(within(bar).getByRole('button', { name: /Apply to 4/ }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(4));
    expect((await screen.findByRole('status')).textContent).toMatch(/1 of 4 could not be changed/);
  });
  it('Apply stays off until something is chosen', async () => {
    const table = await openList();
    fireEvent.click(within(table).getByLabelText('Select Orphan'));
    const bar = await screen.findByRole('region', { name: 'Selected tasks' });
    expect((within(bar).getByRole('button', { name: /Apply to 1/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('calendar view', () => {
  it('shows a task on its due day and says how many have no date', async () => {
    const day = new Date();
    const due = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-12`;
    setup({ tasks: [task({ title: 'Ship it', due }), task({ title: 'Someday' })] });
    await screen.findByText('Ship it');
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    const grid = await screen.findByRole('grid', { name: 'Calendar' });
    const cell = within(grid).getAllByRole('gridcell').find((c) => c.getAttribute('aria-label') === due) as HTMLElement;
    expect(within(cell).getByText('Ship it')).toBeTruthy();
    expect(screen.getByText(/1 task with no due date are not shown/)).toBeTruthy();
  });
  it('moves between months and opens a task from its day', async () => {
    const day = new Date();
    const due = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-15`;
    setup({ tasks: [task({ title: 'Mid-month', due })] });
    await screen.findByText('Mid-month');
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    const grid = await screen.findByRole('grid', { name: 'Calendar' });
    fireEvent.click(within(grid).getByRole('button', { name: 'Mid-month' }));
    expect(await screen.findByRole('dialog', { name: 'Edit task' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Back to tasks/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(within(await screen.findByRole('grid', { name: 'Calendar' })).queryByRole('button', { name: 'Mid-month' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(within(await screen.findByRole('grid', { name: 'Calendar' })).getByRole('button', { name: 'Mid-month' })).toBeTruthy();
  });
  it('folds a crowded day to three tasks and expands it on request', async () => {
    const day = new Date();
    const due = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-10`;
    setup({ tasks: ['A', 'B', 'C', 'D', 'E'].map((t) => task({ title: `Task ${t}`, due })) });
    await screen.findByText('Task A');
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    const grid = await screen.findByRole('grid', { name: 'Calendar' });
    expect(within(grid).queryByText('Task E')).toBeNull();
    fireEvent.click(within(grid).getByRole('button', { name: '+2 more' }));
    expect(within(grid).getByText('Task E')).toBeTruthy();
  });
});

describe('who are you', () => {
  it('asks for a name when none is set, and saving it enables Mine', async () => {
    settings.get.mockResolvedValue({ myName: '' });
    setup();
    const region = await screen.findByRole('region', { name: 'Who are you' });
    expect((screen.getByRole('button', { name: 'Mine' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(region).getByLabelText('Your name'), { target: { value: 'Ana' } });
    fireEvent.click(within(region).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(settings.set).toHaveBeenCalledWith({ myName: 'Ana' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Who are you' })).toBeNull());
    expect((screen.getByRole('button', { name: 'Mine' }) as HTMLButtonElement).disabled).toBe(false);
  });
  it('can be dismissed, and does not appear when a name is already set', async () => {
    settings.get.mockResolvedValue({ myName: '' });
    setup();
    fireEvent.click(within(await screen.findByRole('region', { name: 'Who are you' })).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'Who are you' })).toBeNull();
    cleanup();
    settings.get.mockResolvedValue({ myName: 'ana' });
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    expect(screen.queryByRole('region', { name: 'Who are you' })).toBeNull();
  });
});

describe('archived tasks', () => {
  const archived = (over = {}) => ({ file: 'gone_deleted.md', scope: 'project' as const, id: 'G', title: 'Gone task', assignee: 'Ana', due: '2026-12-08', archivedAt: new Date(Date.now() - 3600_000).toISOString(), ...over });
  it('lists what was deleted and says so when nothing was', async () => {
    api.listArchived.mockResolvedValueOnce([]);
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Archived/ }));
    expect(await screen.findByText('Nothing has been deleted.')).toBeTruthy();
  });
  it('restores a task and tells the board', async () => {
    api.listArchived.mockResolvedValue([archived()]);
    api.restore.mockResolvedValue({ ok: true, file: 'gone.md' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Archived/ }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Gone task')).toBeTruthy();
    expect(within(dialog).getByText(/Ana · due 2026-12-08 · deleted/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Restore/ }));
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith({ scope: 'project', file: 'gone_deleted.md' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Restored .Gone task. to the board/);
  });
  it('shows why a restore failed', async () => {
    api.listArchived.mockResolvedValue([archived()]);
    api.restore.mockResolvedValue({ ok: false, error: 'That folder is not available.' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Archived/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not available/);
  });
});

describe('describeResult', () => {
  it.each<[ApplyResult, RegExp]>([
    [{ ok: true, commit: { status: 'committed', sha: 'abc' } }, /Applied and committed \(abc\)/],
    [{ ok: true, commit: { status: 'skipped', reason: 'not a git repository' } }, /Applied\. Not committed: not a git repository/],
    [{ ok: true, commit: { status: 'failed', error: 'hook rejected' } }, /commit failed: hook rejected/],
    [{ ok: true }, /^Applied\.$/],
    [{ ok: false, error: 'nope' }, /^nope$/],
  ])('%j', (result, expected) => expect(describeResult(result)).toMatch(expected));
});

describe('my tasks, structure and reminders', () => {
  it('Mine shows only the tasks assigned to the identity from Settings', async () => {
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    fireEvent.click(await screen.findByRole('button', { name: 'Mine' }));
    await waitFor(() => expect(screen.getAllByRole('listitem').map((c) => c.getAttribute('aria-label'))).toEqual(['Ana']));
    fireEvent.click(screen.getByRole('button', { name: 'Mine' }));
    expect(screen.getAllByRole('listitem').length).toBe(3);
  });
  it('Mine is unavailable until a name is set', async () => {
    settings.get.mockResolvedValue({ myName: '' });
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    expect((screen.getByRole('button', { name: 'Mine' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('cards show subtask progress, what a task waits for, its reminder and repeat', async () => {
    const parent = task({ title: 'Launch', assignee: 'Ana', repeat: 'weekly', remind: '2030-05-06T09:00' });
    const kids = [task({ title: 'k1', assignee: 'Ana', parent: 'Launch', status: 'done' }), task({ title: 'k2', assignee: 'Ana', parent: 'Launch', blockedBy: ['Launch'] })];
    setup({ tasks: [parent, ...kids] });
    const card = (await screen.findByText('Launch')).closest('button')!;
    expect(within(card).getByTitle('1 of 2 subtasks done')).toBeTruthy();
    expect(within(card).getByTitle('Repeats weekly')).toBeTruthy();
    expect(within(card).getByTitle('Reminder 2030-05-06 09:00')).toBeTruthy();
    const k2 = screen.getByText('k2').closest('button')!;
    expect(within(k2).getByText('waits for 1')).toBeTruthy();
  });
  it('saves reminder, repeat and a comment (as me) from the editor', async () => {
    setup();
    fireEvent.click((await screen.findByText('Write spec')).closest('button')!);
    fireEvent.change(await screen.findByLabelText('Remind me'), { target: { value: '2030-01-02T08:15' } });
    fireEvent.change(screen.getByPlaceholderText(/Add a comment/), { target: { value: '  looks good  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    const req = api.save.mock.calls[0][0];
    expect(req.fields).toMatchObject({ remind: '2030-01-02T08:15', addComment: 'looks good', commentBy: 'ana' });
  });
});

describe('importing to-dos', () => {
  it('reports what was imported, and says so when there was nothing new', async () => {
    api.importTodos.mockResolvedValueOnce({ ok: true, imported: 3, skipped: 1 }).mockResolvedValueOnce({ ok: true, imported: 0, skipped: 3 });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Import to-dos/ }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Imported 3 to-dos as tasks \(1 skipped\)/);
    fireEvent.click(screen.getByRole('button', { name: /Import to-dos/ }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Nothing new to import/));
  });
  it('shows an error from the main process', async () => {
    api.importTodos.mockResolvedValueOnce({ ok: false, error: 'The to-do list could not be read.' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Import to-dos/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read/);
  });
});

describe('reordering by drag', () => {
  const dt = () => ({ setData: vi.fn(), getData: vi.fn(), effectAllowed: '' });
  it('dropping a card on another in the same column ranks it before that card', async () => {
    const tasks = [task({ title: 'one', assignee: 'Ana', rank: 10 }), task({ title: 'two', assignee: 'Ana', rank: 20 }), task({ title: 'three', assignee: 'Ana', rank: 30 })];
    setup({ tasks });
    const three = (await screen.findByText('three')).closest('button')!;
    const two = screen.getByText('two').closest('button')!;
    const dataTransfer = dt();
    fireEvent.dragStart(three, { dataTransfer });
    fireEvent.dragOver(two, { dataTransfer });
    fireEvent.drop(two, { dataTransfer });
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save).toHaveBeenCalledWith({ scope: 'project', id: 'three', expectedHash: 'h-three', fields: { rank: 15 } });
  });
  it('a card dropped on another column still moves instead of ranking', async () => {
    setup();
    const orphan = (await screen.findByText('Orphan')).closest('button')!;
    const dataTransfer = dt();
    fireEvent.dragStart(orphan, { dataTransfer });
    fireEvent.drop(within(column('Bo')).getByText('Plan offsite').closest('button')!, { dataTransfer });
    fireEvent.drop(column('Bo'), { dataTransfer });
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save.mock.calls[0][0].fields).toEqual({ assignee: 'Bo' });
  });
});

describe('status report', () => {
  it('shows the report, changes the period, and saves it into the project', async () => {
    api.saveReport.mockResolvedValue({ ok: true, path: '/p/reports/status-2026-03-04.md' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Report/ }));
    const report = await screen.findByLabelText('Report');
    expect(report.textContent).toMatch(/# Status report/);
    expect(report.textContent).toMatch(/\(7 days\)/);
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '14' } });
    expect(screen.getByLabelText('Report').textContent).toMatch(/\(14 days\)/);
    fireEvent.click(screen.getByRole('button', { name: /Save to project/ }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Saved to \/p\/reports\/status-/);
    expect(api.saveReport.mock.calls[0][0]).toMatch(/\(14 days\)/);
  });
  it('cannot save without a project, and reports a save failure', async () => {
    setup({ dirs: { project: null, team: '/team' } });
    fireEvent.click(await screen.findByRole('button', { name: /Report/ }));
    expect((screen.getByRole('button', { name: /Save to project/ }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    api.saveReport.mockResolvedValue({ ok: false, error: 'Disk full' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Report/ }));
    fireEvent.click(screen.getByRole('button', { name: /Save to project/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Disk full/);
  });
});

describe('sync conflicts', () => {
  const A = task({ title: 'Spec', id: 'T1', file: 'spec.md', hash: 'ha', status: 'doing', tags: ['a'], updated: '2026-02-01T00:00:00.000Z' });
  const B = task({ title: 'Spec', id: 'T1', file: 'spec-LAPTOP.md', hash: 'hb', status: 'done', tags: ['b'], updated: '2026-02-05T00:00:00.000Z' });
  const conflict: TaskConflict = { scope: 'project', id: 'T1', a: A, b: B };

  it('offers to resolve, shows only what differs, and defaults to the newer copy with lists kept together', async () => {
    setup({ conflicts: [conflict] });
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    const diffs = await screen.findByRole('group', { name: 'Differences' });
    expect(within(diffs).getAllByRole('group').map((g) => g.querySelector('legend')?.textContent)).toEqual(['Status', 'Tags']);
    expect((screen.getByLabelText('Status: version B') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Tags: keep both') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('spec-LAPTOP.md', { selector: 'div' })).toBeTruthy();
  });
  it('sends the files, the hashes it was shown and the user\'s choices', async () => {
    api.resolveConflict.mockResolvedValue({ ok: true, task: A });
    setup({ conflicts: [conflict] });
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    fireEvent.click(await screen.findByLabelText('Status: version A'));
    fireEvent.click(screen.getByRole('button', { name: /Merge into spec\.md/ }));
    await waitFor(() => expect(api.resolveConflict).toHaveBeenCalledTimes(1));
    const req = api.resolveConflict.mock.calls[0][0];
    expect(req).toMatchObject({ scope: 'project', id: 'T1', fileA: 'spec.md', fileB: 'spec-LAPTOP.md', hashA: 'ha', hashB: 'hb' });
    expect(req.picks).toMatchObject({ status: 'a', tags: 'both' });
  });
  it('shows why a merge was refused', async () => {
    api.resolveConflict.mockResolvedValue({ ok: false, error: 'One of the files changed after you opened this.' });
    setup({ conflicts: [conflict] });
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    fireEvent.click(await screen.findByRole('button', { name: /Merge into/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/changed after you opened/);
  });
  it('says so when the copies are identical, and shows no banner without conflicts', async () => {
    setup({ conflicts: [{ ...conflict, b: { ...A, file: 'spec-copy.md', hash: 'hc' } }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    expect((await screen.findByText(/say exactly the same thing/)).textContent).toMatch(/spec-copy\.md/);
    cleanup();
    setup();
    await screen.findByRole('listitem', { name: 'Ana' });
    expect(screen.queryByRole('button', { name: 'Resolve…' })).toBeNull();
  });
});

describe('word-level changes', () => {
  it('a proposed edit marks only the words that changed, on both sides', async () => {
    setup({ proposals: [proposal({ changes: [{ field: 'Notes', from: 'Ship the Q3 spec', to: 'Ship the Q4 spec' }] })] });
    fireEvent.click(await screen.findByRole('button', { name: /Proposals/ }));
    const dialog = await screen.findByRole('dialog');
    const marked = [...dialog.querySelectorAll('span[class*="/25"]')].map((s) => s.textContent);
    expect(marked).toEqual(['Q3', 'Q4']);
    expect(dialog.textContent).toContain('Ship the Q3 spec');
    expect(dialog.textContent).toContain('Ship the Q4 spec');
  });
  it('the conflict dialog marks differing words inside each copy', async () => {
    const A = task({ title: 'Spec', id: 'T1', file: 'a.md', hash: 'ha', body: 'Ship on Friday', updated: '2026-02-01T00:00:00.000Z' });
    const B = task({ title: 'Spec', id: 'T1', file: 'b.md', hash: 'hb', body: 'Ship on Monday', updated: '2026-02-05T00:00:00.000Z' });
    setup({ conflicts: [{ scope: 'project', id: 'T1', a: A, b: B }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Resolve…' }));
    const diffs = await screen.findByRole('group', { name: 'Differences' });
    expect([...diffs.querySelectorAll('span[class*="/25"]')].map((s) => s.textContent)).toEqual(['Friday', 'Monday']);
  });
});

describe('inbox', () => {
  const mention = (over: Record<string, unknown> = {}) => ({
    v: 1, id: 'a'.repeat(32), kind: 'mention', recipient: 'ana', by: 'Ben', at: '2026-03-01T09:00:00.000Z',
    taskId: TASKS[0].id, taskTitle: TASKS[0].title, taskFile: TASKS[0].file, scope: TASKS[0].scope, where: 'comment', excerpt: '@ana can you look?', read: false, ...over,
  });

  it('shows the unread count, and opening an item marks it read and opens its task', async () => {
    inbox.list.mockResolvedValue({ items: [mention(), mention({ id: 'b'.repeat(32), read: true, excerpt: 'older' })], hasIdentity: true });
    setup();
    const button = await screen.findByRole('button', { name: /Inbox/ });
    await waitFor(() => expect(within(button).getByLabelText('1 unread')).toBeTruthy());
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: 'Inbox' });
    expect(within(dialog).getByText('Ben mentioned you in a comment')).toBeTruthy();
    expect(within(dialog).queryByText('older')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: TASKS[0].title }));
    await waitFor(() => expect(inbox.markRead).toHaveBeenCalledWith([{ id: 'a'.repeat(32), scope: TASKS[0].scope, recipient: 'ana' }]));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Inbox' })).toBeNull());
  });

  it('asks for a name when none is set', async () => {
    inbox.list.mockResolvedValue({ items: [], hasIdentity: false });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: /Inbox/ }));
    expect(await screen.findByText(/to see your inbox/)).toBeTruthy();
  });
});
