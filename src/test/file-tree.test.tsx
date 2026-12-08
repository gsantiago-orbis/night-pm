// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { FileDoc, FileXls, FilePpt, FilePdf, FileJsx, File as FileGeneric } from '@phosphor-icons/react';
import { useAppStore } from '../renderer/store';
import { FileTree } from '../renderer/components/Sidebar/FileTree';
import { fileLook } from '../renderer/components/ui/FileIcon';
import * as clipboard from '../renderer/lib/clipboard';
import type { DirEntry } from '../renderer/types';

const entry = (name: string, isDirectory = false): DirEntry => ({ name, path: `/p/${name}`, isDirectory }) as DirEntry;

const api = {
  shell: {
    showItemInFolder: vi.fn(async () => true),
    openPath: vi.fn(async () => ({ ok: true })),
    trashItem: vi.fn(async () => ({ ok: true })),
  },
  fs: {
    readFile: vi.fn(async () => 'text'),
    rename: vi.fn(async () => undefined),
    duplicate: vi.fn(async () => ({ ok: true, path: '/p/x copy.md' })),
    readDir: vi.fn(async () => []),
  },
  project: { isProject: vi.fn(async () => false) },
  app: { setActiveProject: vi.fn(async () => true) },
};

const onRefresh = vi.fn();
const mount = (...names: string[]) => render(<FileTree entries={names.map((n) => entry(n))} depth={0} basePath="/p" onRefresh={onRefresh} />);
const row = (name: string) => screen.getByRole('treeitem', { name: new RegExp(name.replace('.', '\\.')) });
const menuLabels = () => screen.getAllByRole('menuitem').map((m) => m.textContent?.replace(/F2|Del$/, '').trim());

beforeEach(() => {
  vi.clearAllMocks();
  (window as unknown as { appAPI: unknown }).appAPI = api;
  useAppStore.setState({ openFiles: [], activeFilePath: null, pinnedPaths: [], rootPaths: ['/p'] });
});
afterEach(cleanup);

describe('file icons', () => {
  it('gives Office documents their application icon', () => {
    expect(fileLook('plan.docx').Icon).toBe(FileDoc);
    expect(fileLook('budget.xlsx').Icon).toBe(FileXls);
    expect(fileLook('deck.pptx').Icon).toBe(FilePpt);
    expect(fileLook('spec.pdf').Icon).toBe(FilePdf);
    expect(fileLook('App.jsx').Icon).toBe(FileJsx);
    expect(fileLook('mystery.zzz').Icon).toBe(FileGeneric);
  });
  it('colours the three Office applications differently', () => {
    const tones = new Set(['a.docx', 'a.xlsx', 'a.pptx'].map((n) => fileLook(n).tone));
    expect(tones.size).toBe(3);
  });
  it('FalconPM data files keep their own icon over the extension rule', () => {
    expect(fileLook('todos.json').Icon).not.toBe(fileLook('other.json').Icon);
  });
});

describe('opening files from the tree', () => {
  it('hands Office documents, PDFs and media to the default app instead of reading them as text', async () => {
    mount('plan.docx', 'deck.pptx', 'spec.pdf');
    for (const name of ['plan.docx', 'deck.pptx', 'spec.pdf']) fireEvent.click(row(name));
    await waitFor(() => expect(api.shell.openPath).toHaveBeenCalledTimes(3));
    expect(api.shell.openPath).toHaveBeenCalledWith('/p/plan.docx');
    expect(api.fs.readFile).not.toHaveBeenCalled();
    expect(useAppStore.getState().openFiles).toEqual([]);
  });
  it('opens text files in a tab', async () => {
    mount('notes.md', 'data.csv');
    fireEvent.click(row('notes.md'));
    await waitFor(() => expect(useAppStore.getState().openFiles.map((f) => f.name)).toEqual(['notes.md']));
    expect(api.shell.openPath).not.toHaveBeenCalled();
  });
  it('shows the reason when the default app cannot be opened, and lets the user dismiss it', async () => {
    api.shell.openPath.mockResolvedValueOnce({ ok: false, error: 'The file no longer exists.' } as never);
    mount('gone.docx');
    fireEvent.click(row('gone.docx'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('no longer exists');
    fireEvent.click(alert);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('file context menu', () => {
  it('offers the VS Code-style file actions in order', async () => {
    mount('plan.docx');
    fireEvent.contextMenu(row('plan.docx'));
    await screen.findByRole('menuitem', { name: /Open in Default App/ });
    expect(menuLabels()).toEqual([
      'Open in Default App', expect.stringMatching(/Reveal in Finder|Show in File Explorer/), 'Duplicate',
      'Copy Path', 'Copy Relative Path', 'Rename', 'Delete',
    ]);
  });
  it('adds Open for text files', async () => {
    mount('notes.md');
    fireEvent.contextMenu(row('notes.md'));
    expect((await screen.findAllByRole('menuitem'))[0].textContent).toBe('Open');
  });
  it('offers folder actions for a folder', async () => {
    render(<FileTree entries={[entry('docs', true)]} depth={0} basePath="/p" onRefresh={onRefresh} />);
    fireEvent.contextMenu(row('docs'));
    await screen.findByRole('menuitem', { name: 'New Doc' });
    const labels = menuLabels();
    expect(labels).toEqual(expect.arrayContaining(['Set as Active Project', 'New Doc', 'New File', 'New Folder', 'New Project', 'Copy Path', 'Rename', 'Delete']));
    expect(labels).not.toContain('Duplicate');
    expect(labels).not.toContain('Open in Default App');
  });
  it('reveals, opens externally and duplicates', async () => {
    mount('plan.docx');
    fireEvent.contextMenu(row('plan.docx'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Reveal in Finder|Show in File Explorer/ }));
    expect(api.shell.showItemInFolder).toHaveBeenCalledWith('/p/plan.docx');

    fireEvent.contextMenu(row('plan.docx'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open in Default App' }));
    expect(api.shell.openPath).toHaveBeenCalledWith('/p/plan.docx');

    fireEvent.contextMenu(row('plan.docx'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() => expect(api.fs.duplicate).toHaveBeenCalledWith('/p/plan.docx'));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
  });
  it('copies the absolute and the relative path', async () => {
    const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    render(<FileTree entries={[{ name: 'a.md', path: '/p/notes/a.md', isDirectory: false } as DirEntry]} depth={0} basePath="/p" onRefresh={onRefresh} />);
    fireEvent.contextMenu(row('a.md'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy Path' }));
    expect(copy).toHaveBeenLastCalledWith('/p/notes/a.md');
    fireEvent.contextMenu(row('a.md'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy Relative Path' }));
    expect(copy).toHaveBeenLastCalledWith('notes/a.md');
    copy.mockRestore();
  });
});

describe('delete', () => {
  it('asks first, and cancelling touches nothing', async () => {
    mount('a.md');
    fireEvent.contextMenu(row('a.md'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Delete/ }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(api.shell.trashItem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.shell.trashItem).not.toHaveBeenCalled();
  });
  it('moves the item to the Trash, closes its tab first and refreshes', async () => {
    useAppStore.setState({ openFiles: [{ path: '/p/a.md', name: 'a.md', content: '' }, { path: '/p/b.md', name: 'b.md', content: '' }], activeFilePath: '/p/a.md' });
    mount('a.md');
    fireEvent.keyDown(row('a.md'), { key: 'Delete' });
    fireEvent.click(await screen.findByRole('button', { name: /Move to (Trash|Recycle Bin)/ }));
    await waitFor(() => expect(api.shell.trashItem).toHaveBeenCalledWith('/p/a.md'));
    expect(useAppStore.getState().openFiles.map((f) => f.path)).toEqual(['/p/b.md']);
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
  });
  it('closes every tab below a deleted folder, but not a sibling with the same prefix', async () => {
    useAppStore.setState({
      openFiles: [
        { path: '/p/docs/a.md', name: 'a.md', content: '' },
        { path: '/p/docs/sub/b.md', name: 'b.md', content: '' },
        { path: '/p/docs-old/c.md', name: 'c.md', content: '' },
      ],
      activeFilePath: '/p/docs/a.md',
    });
    render(<FileTree entries={[entry('docs', true)]} depth={0} basePath="/p" onRefresh={onRefresh} />);
    fireEvent.keyDown(row('docs'), { key: 'Delete' });
    fireEvent.click(await screen.findByRole('button', { name: /Move to (Trash|Recycle Bin)/ }));
    await waitFor(() => expect(api.shell.trashItem).toHaveBeenCalledWith('/p/docs'));
    expect(useAppStore.getState().openFiles.map((f) => f.path)).toEqual(['/p/docs-old/c.md']);
  });
  it('keeps the row and shows the error when the Trash fails', async () => {
    api.shell.trashItem.mockResolvedValueOnce({ ok: false, error: 'Permission denied' } as never);
    mount('a.md');
    fireEvent.keyDown(row('a.md'), { key: 'Delete' });
    fireEvent.click(await screen.findByRole('button', { name: /Move to (Trash|Recycle Bin)/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Permission denied');
    expect(onRefresh).not.toHaveBeenCalled();
  });
});

describe('rename', () => {
  it('F2 renames in place and closes the old path first so autosave cannot recreate it', async () => {
    useAppStore.setState({ openFiles: [{ path: '/p/a.md', name: 'a.md', content: '' }], activeFilePath: '/p/a.md' });
    mount('a.md');
    fireEvent.keyDown(row('a.md'), { key: 'F2' });
    const input = (await screen.findByDisplayValue('a.md')) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'b.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.fs.rename).toHaveBeenCalledWith('/p/a.md', '/p/b.md'));
    expect(useAppStore.getState().openFiles).toEqual([]);
  });
  it('rejects a name containing a path separator', async () => {
    mount('a.md');
    fireEvent.keyDown(row('a.md'), { key: 'F2' });
    const input = await screen.findByDisplayValue('a.md');
    fireEvent.change(input, { target: { value: 'sub/b.md' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect((await screen.findByRole('alert')).textContent).toMatch(/cannot contain/);
    expect(api.fs.rename).not.toHaveBeenCalled();
  });
});

describe('FileTree double-click', () => {
  const dir = (name: string) => ({ name, path: `/root/${name}`, isDirectory: true, isFile: false }) as DirEntry;

  it('does not change the active project when the main process rejects a non-project folder', async () => {
    useAppStore.setState({ selectedProjectPath: null });
    api.app.setActiveProject.mockResolvedValueOnce(false);
    render(<FileTree entries={[dir('docs')]} depth={0} basePath="/root" onRefresh={() => {}} />);
    fireEvent.doubleClick(screen.getByText('docs'));
    await waitFor(() => expect(api.app.setActiveProject).toHaveBeenCalledWith('/root/docs'));
    expect(useAppStore.getState().selectedProjectPath).toBeNull();
  });

  it('selects the folder once the main process accepts it as a project', async () => {
    useAppStore.setState({ selectedProjectPath: null });
    api.app.setActiveProject.mockResolvedValueOnce(true);
    render(<FileTree entries={[dir('MyProject')]} depth={0} basePath="/root" onRefresh={() => {}} />);
    fireEvent.doubleClick(screen.getByText('MyProject'));
    await waitFor(() => expect(useAppStore.getState().selectedProjectPath).toBe('/root/MyProject'));
  });
});
