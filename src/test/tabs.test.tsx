// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useAppStore } from '../renderer/store';
import { TabBar } from '../renderer/components/TabBar/TabBar';
import { registerPendingSave, flushPendingSaves, hasPendingSave } from '../renderer/pendingSaves';
import { relativePath } from '../renderer/lib/paths';
import * as clipboard from '../renderer/lib/clipboard';

const f = (n: string) => ({ path: `/p/${n}.md`, name: `${n}.md`, content: n });
const paths = () => useAppStore.getState().openFiles.map((x) => x.path);
const active = () => useAppStore.getState().activeFilePath;

function seed(names: string[], activeName: string | null) {
  useAppStore.setState({
    openFiles: names.map(f),
    activeFilePath: activeName ? `/p/${activeName}.md` : null,
    pinnedPaths: [],
    rootPaths: ['/p'],
  });
}

beforeEach(() => seed([], null));
afterEach(cleanup);

describe('closeAllFiles', () => {
  it('clears tabs and active file', () => {
    seed(['a', 'b'], 'a');
    useAppStore.getState().closeAllFiles();
    expect(paths()).toEqual([]);
    expect(active()).toBeNull();
  });
  it('is safe on an empty list', () => {
    useAppStore.getState().closeAllFiles();
    expect(paths()).toEqual([]);
    expect(active()).toBeNull();
  });
});

describe('closeOtherFiles', () => {
  it('keeps and activates the given tab', () => {
    seed(['a', 'b', 'c'], 'a');
    useAppStore.getState().closeOtherFiles('/p/c.md');
    expect(paths()).toEqual(['/p/c.md']);
    expect(active()).toBe('/p/c.md');
  });
  it('is a no-op for a single tab', () => {
    seed(['a'], 'a');
    useAppStore.getState().closeOtherFiles('/p/a.md');
    expect(paths()).toEqual(['/p/a.md']);
    expect(active()).toBe('/p/a.md');
  });
  it('is a no-op for an unknown path (never wipes tabs)', () => {
    seed(['a', 'b'], 'b');
    useAppStore.getState().closeOtherFiles('/nope.md');
    expect(paths()).toEqual(['/p/a.md', '/p/b.md']);
    expect(active()).toBe('/p/b.md');
  });
  it('is a no-op on an empty list', () => {
    useAppStore.getState().closeOtherFiles('/p/a.md');
    expect(paths()).toEqual([]);
    expect(active()).toBeNull();
  });
});

describe('closeFilesToRight', () => {
  it('closes tabs after the given one and keeps a surviving active tab', () => {
    seed(['a', 'b', 'c', 'd'], 'a');
    useAppStore.getState().closeFilesToRight('/p/b.md');
    expect(paths()).toEqual(['/p/a.md', '/p/b.md']);
    expect(active()).toBe('/p/a.md');
  });
  it('activates the anchor tab when the active tab was closed', () => {
    seed(['a', 'b', 'c'], 'c');
    useAppStore.getState().closeFilesToRight('/p/a.md');
    expect(paths()).toEqual(['/p/a.md']);
    expect(active()).toBe('/p/a.md');
  });
  it('is a no-op for the last tab, unknown path and empty list', () => {
    seed(['a', 'b'], 'a');
    useAppStore.getState().closeFilesToRight('/p/b.md');
    useAppStore.getState().closeFilesToRight('/nope.md');
    expect(paths()).toEqual(['/p/a.md', '/p/b.md']);
    seed([], null);
    useAppStore.getState().closeFilesToRight('/p/a.md');
    expect(paths()).toEqual([]);
  });
});

describe('closeFile (existing behaviour preserved)', () => {
  it('activates the neighbour when the active tab closes', () => {
    seed(['a', 'b', 'c'], 'b');
    useAppStore.getState().closeFile('/p/b.md');
    expect(active()).toBe('/p/c.md');
    useAppStore.getState().closeFile('/p/c.md');
    expect(active()).toBe('/p/a.md');
  });
  it('ignores unknown paths', () => {
    seed(['a'], 'a');
    useAppStore.getState().closeFile('/nope.md');
    expect(paths()).toEqual(['/p/a.md']);
  });
});

describe('pending-save flushing on close', () => {
  it('flushes only the tabs being closed', () => {
    const flushA = vi.fn();
    const flushB = vi.fn();
    const offA = registerPendingSave('/p/a.md', flushA);
    const offB = registerPendingSave('/p/b.md', flushB);
    seed(['a', 'b'], 'a');
    useAppStore.getState().closeOtherFiles('/p/a.md');
    expect(flushB).toHaveBeenCalledTimes(1);
    expect(flushA).not.toHaveBeenCalled();
    useAppStore.getState().closeAllFiles();
    expect(flushA).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });
  it('unregister stops flushing and a throwing flusher does not reject', async () => {
    const bad = vi.fn(() => { throw new Error('x'); });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const off = registerPendingSave('/p/z.md', bad);
    await expect(flushPendingSaves(['/p/z.md'])).resolves.toBeUndefined();
    off();
    await flushPendingSaves(['/p/z.md']);
    expect(bad).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
});

describe('TabBar menu', () => {
  function openMenu(name: string) {
    fireEvent.contextMenu(screen.getByRole('tab', { name: new RegExp(name) }));
  }
  it('exposes menu items and Close Others keeps the clicked tab', async () => {
    seed(['a', 'b', 'c'], 'a');
    render(<TabBar />);
    openMenu('b.md');
    expect(await screen.findByRole('menu')).toBeTruthy();
    expect(screen.getAllByRole('menuitem').map((e) => e.textContent)).toEqual([
      'Close', 'Close Others', 'Close to the Left', 'Close to the Right', 'Close Saved', 'Close All',
      'Copy Path', 'Copy Relative Path', expect.stringMatching(/Reveal in Finder|Show in File Explorer/), 'Open in Default App', 'Pin Tab',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Close Others' }));
    expect(paths()).toEqual(['/p/b.md']);
    expect(active()).toBe('/p/b.md');
  });
  it('Close All empties the bar', async () => {
    seed(['a', 'b'], 'a');
    render(<TabBar />);
    openMenu('a.md');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close All' }));
    expect(paths()).toEqual([]);
  });
  it('disables Close Others for a single tab and Close to the Right for the last tab', async () => {
    seed(['a'], 'a');
    render(<TabBar />);
    openMenu('a.md');
    expect((await screen.findByRole('menuitem', { name: 'Close Others' })).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitem', { name: 'Close to the Right' }).getAttribute('aria-disabled')).toBe('true');
  });
  it('Copy Relative Path is relative to the root the file lives in, whichever root that is', async () => {
    const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    useAppStore.setState({
      rootPaths: ['/sharepoint/Board', '/laptop/Personal'],
      openFiles: [
        { path: '/sharepoint/Board/Team-Members/info.md', name: 'info.md', content: '' },
        { path: '/laptop/Personal/My-Tasks/todos.json', name: 'todos.json', content: '' },
      ],
      activeFilePath: '/sharepoint/Board/Team-Members/info.md',
      pinnedPaths: [],
    });
    render(<TabBar />);
    for (const [tab, want] of [['info.md', 'Team-Members/info.md'], ['todos.json', 'My-Tasks/todos.json']] as const) {
      openMenu(tab);
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy Relative Path' }));
      expect(copy).toHaveBeenLastCalledWith(want);
    }
    copy.mockRestore();
  });
  it('middle-click closes a tab; double-click does not', () => {
    seed(['a', 'b'], 'a');
    render(<TabBar />);
    const tab = screen.getByRole('tab', { name: /b\.md/ });
    fireEvent.doubleClick(tab);
    expect(paths()).toHaveLength(2);
    fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    expect(paths()).toEqual(['/p/a.md']);
  });
});

describe('closeFilesToLeft', () => {
  it('closes tabs before the given one and keeps a surviving active tab', () => {
    seed(['a', 'b', 'c', 'd'], 'd');
    useAppStore.getState().closeFilesToLeft('/p/c.md');
    expect(paths()).toEqual(['/p/c.md', '/p/d.md']);
    expect(active()).toBe('/p/d.md');
  });
  it('activates the anchor when the active tab was closed', () => {
    seed(['a', 'b', 'c'], 'a');
    useAppStore.getState().closeFilesToLeft('/p/c.md');
    expect(paths()).toEqual(['/p/c.md']);
    expect(active()).toBe('/p/c.md');
  });
  it('is a no-op for the first tab and for an unknown path', () => {
    seed(['a', 'b'], 'b');
    useAppStore.getState().closeFilesToLeft('/p/a.md');
    useAppStore.getState().closeFilesToLeft('/p/missing.md');
    expect(paths()).toEqual(['/p/a.md', '/p/b.md']);
  });
});

describe('pinned tabs', () => {
  it('pinning moves a tab to the end of the pinned group; unpinning puts it first among the rest', () => {
    seed(['a', 'b', 'c', 'd'], 'a');
    const { togglePin } = useAppStore.getState();
    togglePin('/p/c.md');
    expect(paths()).toEqual(['/p/c.md', '/p/a.md', '/p/b.md', '/p/d.md']);
    togglePin('/p/d.md');
    expect(paths()).toEqual(['/p/c.md', '/p/d.md', '/p/a.md', '/p/b.md']);
    expect(useAppStore.getState().pinnedPaths).toEqual(['/p/c.md', '/p/d.md']);
    togglePin('/p/c.md');
    expect(paths()).toEqual(['/p/d.md', '/p/c.md', '/p/a.md', '/p/b.md']);
    expect(useAppStore.getState().pinnedPaths).toEqual(['/p/d.md']);
  });
  it('ignores an unknown path', () => {
    seed(['a'], 'a');
    useAppStore.getState().togglePin('/p/missing.md');
    expect(useAppStore.getState().pinnedPaths).toEqual([]);
  });
  it('survives Close All, Close Others, Close to the Left and Close to the Right', () => {
    for (const close of [
      () => useAppStore.getState().closeAllFiles(),
      () => useAppStore.getState().closeOtherFiles('/p/c.md'),
      () => useAppStore.getState().closeFilesToLeft('/p/d.md'),
      () => useAppStore.getState().closeFilesToRight('/p/b.md'),
    ]) {
      seed(['a', 'b', 'c', 'd'], 'a');
      useAppStore.getState().togglePin('/p/b.md');
      close();
      expect(paths()).toContain('/p/b.md');
    }
  });
  it('Close All leaves the pinned tab active; closing it explicitly unpins it', () => {
    seed(['a', 'b'], 'a');
    useAppStore.getState().togglePin('/p/b.md');
    useAppStore.getState().closeAllFiles();
    expect(paths()).toEqual(['/p/b.md']);
    expect(active()).toBe('/p/b.md');
    useAppStore.getState().closeFile('/p/b.md');
    expect(paths()).toEqual([]);
    expect(useAppStore.getState().pinnedPaths).toEqual([]);
    expect(active()).toBeNull();
  });
});

describe('closeSavedFiles', () => {
  it('keeps tabs with an edit waiting to be written and closes the rest', () => {
    seed(['a', 'b', 'c'], 'a');
    const off = registerPendingSave('/p/b.md', () => undefined, () => true);
    const idle = registerPendingSave('/p/c.md', () => undefined, () => false);
    expect(hasPendingSave('/p/b.md')).toBe(true);
    expect(hasPendingSave('/p/c.md')).toBe(false);
    expect(hasPendingSave('/p/a.md')).toBe(false);
    useAppStore.getState().closeSavedFiles();
    expect(paths()).toEqual(['/p/b.md']);
    expect(active()).toBe('/p/b.md');
    off();
    idle();
    expect(hasPendingSave('/p/b.md')).toBe(false);
  });
});

describe('relativePath', () => {
  it.each([
    ['/p', '/p/notes/a.md', 'notes/a.md'],
    ['/p/', '/p/a.md', 'a.md'],
    ['C:\\work\\p', 'C:\\work\\p\\docs\\a.md', 'docs/a.md'],
  ])('%s + %s -> %s', (root, target, expected) => {
    expect(relativePath(root, target)).toBe(expected);
  });
  it('returns the full path outside the root, a sibling with the same prefix, or without a root', () => {
    expect(relativePath('/p', '/q/a.md')).toBe('/q/a.md');
    expect(relativePath('/p', '/pp/a.md')).toBe('/pp/a.md');
    expect(relativePath(null, '/p/a.md')).toBe('/p/a.md');
  });
});

describe('TabBar menu: copy, reveal and pin', () => {
  const openMenu = (name: string) => fireEvent.contextMenu(screen.getByRole('tab', { name: new RegExp(name) }));
  const showItemInFolder = vi.fn(async () => true);
  beforeEach(() => {
    showItemInFolder.mockClear();
    (window as unknown as { appAPI: unknown }).appAPI = { shell: { showItemInFolder } };
  });

  it('copies the absolute and the relative path', async () => {
    const copy = vi.spyOn(clipboard, 'copyText').mockResolvedValue(true);
    seed(['a'], 'a');
    useAppStore.setState({ openFiles: [{ path: '/p/notes/a.md', name: 'a.md', content: '' }], activeFilePath: '/p/notes/a.md' });
    render(<TabBar />);
    openMenu('a.md');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy Path' }));
    expect(copy).toHaveBeenLastCalledWith('/p/notes/a.md');
    openMenu('a.md');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy Relative Path' }));
    expect(copy).toHaveBeenLastCalledWith('notes/a.md');
    copy.mockRestore();
  });

  it('reveals the file in the file manager', async () => {
    seed(['a'], 'a');
    render(<TabBar />);
    openMenu('a.md');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Reveal in Finder|Show in File Explorer/ }));
    expect(showItemInFolder).toHaveBeenCalledWith('/p/a.md');
  });

  it('pins a tab, shows an unpin button instead of close, and unpins', async () => {
    seed(['a', 'b'], 'a');
    render(<TabBar />);
    openMenu('b.md');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin Tab' }));
    expect(paths()).toEqual(['/p/b.md', '/p/a.md']);
    expect(screen.queryByRole('button', { name: 'Close b.md' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unpin b.md' }));
    expect(useAppStore.getState().pinnedPaths).toEqual([]);
    expect(screen.getByRole('button', { name: 'Close b.md' })).toBeTruthy();
  });

  it('disables Close to the Left on the first tab', async () => {
    seed(['a', 'b'], 'a');
    render(<TabBar />);
    openMenu('a.md');
    expect((await screen.findByRole('menuitem', { name: 'Close to the Left' })).getAttribute('aria-disabled')).toBe('true');
  });
});
