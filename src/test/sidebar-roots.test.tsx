// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { useAppStore } from '../renderer/store';
import { Sidebar } from '../renderer/components/Sidebar/Sidebar';
import type { DirEntry } from '../renderer/types';

const TEAM = '/sharepoint/FDE-Mission-Board';
const PERSONAL = '/laptop/Personal';

const dir = (root: string, name: string): DirEntry => ({ name, path: `${root}/${name}`, isDirectory: true }) as DirEntry;
const trees: Record<string, DirEntry[]> = {
  [TEAM]: [dir(TEAM, 'Team-Members')],
  [PERSONAL]: [dir(PERSONAL, 'My-Tasks')],
};

let changed: (dirPath: string) => void = () => undefined;
const unsubscribe = vi.fn();
const api = {
  settings: { get: vi.fn(), set: vi.fn(async (s: unknown) => s) },
  fs: {
    readDir: vi.fn(async (d: string) => {
      if (!(d in trees)) throw new Error('offline');
      return trees[d];
    }),
    watchDir: vi.fn(),
    unwatchDir: vi.fn(),
    onDirChanged: vi.fn((cb: (d: string) => void) => { changed = cb; return unsubscribe; }),
  },
  dialog: { openDirectory: vi.fn() },
  app: { setActiveProject: vi.fn(async () => true), onActiveProjectChanged: vi.fn(() => () => undefined) },
  project: { scaffold: vi.fn(async (parent: string, name: string) => `${parent}/${name}`) },
  tasks: { proposals: vi.fn(async () => []), onChanged: vi.fn(() => () => undefined) },
  inbox: { list: vi.fn(async () => ({ items: [], hasIdentity: true })), onChanged: vi.fn(() => () => undefined) },
};

function launch(saved: { rootPaths: string[]; selectedProjectPath?: string }) {
  api.settings.get.mockResolvedValue({ rootPaths: saved.rootPaths, lastProjectPath: '', selectedProjectPath: saved.selectedProjectPath ?? '' });
  return render(<Sidebar onOpenSettings={vi.fn()} onOpenConsole={vi.fn()} onOpenAllCalendars={vi.fn()} onOpenAllTodos={vi.fn()} onOpenAllThoughts={vi.fn()} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  (window as unknown as { appAPI: unknown }).appAPI = api;
  useAppStore.setState({ rootPaths: [], fileTrees: {}, selectedProjectPath: null });
});
afterEach(cleanup);

describe('Sidebar with several roots', () => {
  it('restores two saved roots on different paths and shows each as its own section with its own projects', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    const team = await screen.findByRole('region', { name: 'FDE-Mission-Board' });
    const personal = await screen.findByRole('region', { name: 'Personal' });
    expect(await within(team).findByText('Team-Members')).toBeTruthy();
    expect(await within(personal).findByText('My-Tasks')).toBeTruthy();
    expect(within(team).queryByText('My-Tasks')).toBeNull();
    expect(useAppStore.getState().rootPaths).toEqual([TEAM, PERSONAL]);
  });

  it('watches every root, and stops watching all of them on unmount', async () => {
    const { unmount } = launch({ rootPaths: [TEAM, PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    expect(api.fs.watchDir.mock.calls.map((c) => c[0])).toEqual([TEAM, PERSONAL]);
    unmount();
    expect(api.fs.unwatchDir.mock.calls.map((c) => c[0]).sort()).toEqual([PERSONAL, TEAM].sort());
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('re-reads only the root that changed', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    await waitFor(() => expect(api.fs.readDir).toHaveBeenCalledTimes(2));
    api.fs.readDir.mockClear();
    changed(`${PERSONAL}/My-Tasks/todos.json`);
    await waitFor(() => expect(api.fs.readDir).toHaveBeenCalledTimes(1));
    expect(api.fs.readDir).toHaveBeenCalledWith(PERSONAL);
  });

  it('a root that cannot be read (offline library) does not hide the other', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    launch({ rootPaths: ['/sharepoint/offline', PERSONAL] });
    expect(await within(await screen.findByRole('region', { name: 'Personal' })).findByText('My-Tasks')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'offline' })).toBeTruthy(); // still listed, so it can be removed
    quiet.mockRestore();
  });

  it('Add Folder adds a second root and keeps the first, saving both', async () => {
    launch({ rootPaths: [TEAM] });
    await screen.findByRole('region', { name: 'FDE-Mission-Board' });
    api.dialog.openDirectory.mockResolvedValueOnce(PERSONAL);
    fireEvent.click(screen.getByRole('button', { name: /Add Folder/ }));
    expect(await screen.findByRole('region', { name: 'Personal' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'FDE-Mission-Board' })).toBeTruthy();
    expect(useAppStore.getState().rootPaths).toEqual([TEAM, PERSONAL]);
    expect(api.settings.set).toHaveBeenCalledWith({ rootPaths: [TEAM, PERSONAL], lastProjectPath: PERSONAL });
  });

  it('adding a folder that is already a root does not list it twice or save again', async () => {
    launch({ rootPaths: [TEAM] });
    await screen.findByRole('region', { name: 'FDE-Mission-Board' });
    api.dialog.openDirectory.mockResolvedValueOnce(`${TEAM}/`);
    fireEvent.click(screen.getByRole('button', { name: /Add Folder/ }));
    await waitFor(() => expect(api.dialog.openDirectory).toHaveBeenCalled());
    await waitFor(() => expect(api.fs.readDir).toHaveBeenCalledWith(TEAM)); // the root as listed, refreshed
    expect(api.fs.readDir).not.toHaveBeenCalledWith(`${TEAM}/`);
    expect(useAppStore.getState().rootPaths).toEqual([TEAM]);
    expect(Object.keys(useAppStore.getState().fileTrees)).toEqual([TEAM]); // no second tree under the other spelling
    expect(api.settings.set).not.toHaveBeenCalled();
  });

  it('cancelling the folder dialog changes nothing', async () => {
    launch({ rootPaths: [TEAM] });
    await screen.findByRole('region', { name: 'FDE-Mission-Board' });
    api.dialog.openDirectory.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole('button', { name: /Add Folder/ }));
    await waitFor(() => expect(api.dialog.openDirectory).toHaveBeenCalled());
    expect(useAppStore.getState().rootPaths).toEqual([TEAM]);
    expect(api.settings.set).not.toHaveBeenCalled();
  });

  it('removing a root takes it out of the sidebar and the settings, and leaves the other', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove FDE-Mission-Board from the sidebar' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'FDE-Mission-Board' })).toBeNull());
    expect(screen.getByRole('region', { name: 'Personal' })).toBeTruthy();
    expect(useAppStore.getState().rootPaths).toEqual([PERSONAL]);
    expect(useAppStore.getState().fileTrees[TEAM]).toBeUndefined();
    expect(api.settings.set).toHaveBeenCalledWith({ rootPaths: [PERSONAL] });
  });

  it('removing the last root brings back the empty state', async () => {
    launch({ rootPaths: [PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Personal from the sidebar' }));
    expect(await screen.findByText('No directory open')).toBeTruthy();
    expect(api.settings.set).toHaveBeenCalledWith({ rootPaths: [] });
  });

  it('double-clicking a root heading makes it the active project when it is one', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    fireEvent.doubleClick(await screen.findByText('Personal', { selector: 'span' }));
    await waitFor(() => expect(api.app.setActiveProject).toHaveBeenCalledWith(PERSONAL));
    expect(useAppStore.getState().selectedProjectPath).toBe(PERSONAL);
  });
});

describe('highlighting the root that is the active project', () => {
  const heading = (name: string) => screen.getByRole('region', { name }).querySelector('[data-active-root], div')!;
  const isMarked = (name: string) => screen.getByRole('region', { name }).querySelector('[aria-current="true"]') !== null;

  it('marks no root heading when the active project is not a root', async () => {
    launch({ rootPaths: [TEAM, PERSONAL], selectedProjectPath: `${PERSONAL}/My-Tasks` });
    useAppStore.setState({ selectedProjectPath: `${PERSONAL}/My-Tasks` });
    await screen.findByRole('region', { name: 'Personal' });
    expect(isMarked('Personal')).toBe(false);
    expect(isMarked('FDE-Mission-Board')).toBe(false);
  });

  it('marks only the root that is the active project, and says so in its tooltip', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    useAppStore.setState({ selectedProjectPath: PERSONAL });
    await waitFor(() => expect(isMarked('Personal')).toBe(true));
    expect(isMarked('FDE-Mission-Board')).toBe(false);
    expect(within(screen.getByRole('region', { name: 'Personal' })).getByText('Personal', { selector: 'span' }).getAttribute('title')).toContain('Active project');
    expect(heading('Personal').className).toContain('bg-primary/10');
    expect(heading('FDE-Mission-Board').className).not.toContain('bg-primary/10');
  });

  it('moves the highlight when another root becomes the active project', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    useAppStore.setState({ selectedProjectPath: PERSONAL });
    await waitFor(() => expect(isMarked('Personal')).toBe(true));
    useAppStore.setState({ selectedProjectPath: TEAM });
    await waitFor(() => expect(isMarked('FDE-Mission-Board')).toBe(true));
    expect(isMarked('Personal')).toBe(false);
  });

  it('recognises the root when the active project path has a trailing slash', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    await screen.findByRole('region', { name: 'Personal' });
    useAppStore.setState({ selectedProjectPath: `${PERSONAL}/` });
    await waitFor(() => expect(isMarked('Personal')).toBe(true));
  });

  it('double-clicking a root heading highlights it', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    fireEvent.doubleClick(await screen.findByText('Personal', { selector: 'span' }));
    await waitFor(() => expect(isMarked('Personal')).toBe(true));
    expect(isMarked('FDE-Mission-Board')).toBe(false);
  });
});

describe('New Project with several roots', () => {
  async function openForm() {
    fireEvent.click(await screen.findByRole('button', { name: /New Project/ }));
    return screen.getByPlaceholderText('Project name...');
  }

  it('offers a folder choice only when there is more than one root', async () => {
    launch({ rootPaths: [TEAM] });
    await openForm();
    expect(screen.queryByLabelText('Folder for the new project')).toBeNull();
  });

  it('creates the project in the root picked in the form', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    const name = await openForm();
    fireEvent.change(screen.getByLabelText('Folder for the new project'), { target: { value: PERSONAL } });
    fireEvent.change(name, { target: { value: 'Side-Project' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.project.scaffold).toHaveBeenCalledWith(PERSONAL, 'Side-Project'));
  });

  it('defaults to the root of the active project', async () => {
    launch({ rootPaths: [TEAM, PERSONAL], selectedProjectPath: `${PERSONAL}/My-Tasks` });
    useAppStore.setState({ selectedProjectPath: `${PERSONAL}/My-Tasks` });
    const name = await openForm();
    expect((screen.getByLabelText('Folder for the new project') as HTMLSelectElement).value).toBe(PERSONAL);
    fireEvent.change(name, { target: { value: 'Next' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.project.scaffold).toHaveBeenCalledWith(PERSONAL, 'Next'));
  });

  it('defaults to the first root when no project is active', async () => {
    launch({ rootPaths: [TEAM, PERSONAL] });
    const name = await openForm();
    fireEvent.change(name, { target: { value: 'First' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.project.scaffold).toHaveBeenCalledWith(TEAM, 'First'));
  });
});
