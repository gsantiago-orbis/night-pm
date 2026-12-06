// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useAppStore } from '../renderer/store';
import { TabBar } from '../renderer/components/TabBar/TabBar';
import { registerPendingSave, flushPendingSaves } from '../renderer/pendingSaves';

const f = (n: string) => ({ path: `/p/${n}.md`, name: `${n}.md`, content: n });
const paths = () => useAppStore.getState().openFiles.map((x) => x.path);
const active = () => useAppStore.getState().activeFilePath;

function seed(names: string[], activeName: string | null) {
  useAppStore.setState({
    openFiles: names.map(f),
    activeFilePath: activeName ? `/p/${activeName}.md` : null,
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
      'Close', 'Close Others', 'Close to the Right', 'Close All',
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
