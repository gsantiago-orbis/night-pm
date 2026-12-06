// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { parseJsonList, useJsonList } from '../renderer/hooks/useJsonFile';
import { useAsyncData } from '../renderer/hooks/useAsyncData';
import { useToggledNames } from '../renderer/hooks/useToggledNames';
import { useChildProjectData } from '../renderer/hooks/useChildProjectData';
import { BRAND } from '../brand';

const writeFile = vi.fn().mockResolvedValue(undefined);
beforeEach(() => {
  writeFile.mockClear();
  (globalThis as unknown as { window: { appAPI: unknown } }).window.appAPI = { fs: { writeFile } };
});

describe('parseJsonList', () => {
  it('parses arrays and treats anything else as empty', () => {
    expect(parseJsonList('[1,2]')).toEqual([1, 2]);
    expect(parseJsonList(undefined)).toEqual([]);
    expect(parseJsonList('')).toEqual([]);
    expect(parseJsonList('{"a":1}')).toEqual([]);
    expect(parseJsonList('not json')).toEqual([]);
  });
});

describe('useJsonList', () => {
  const file = (content?: string) => ({ path: '/p/todos.json', name: 'todos.json', content });

  it('derives its value from file.content and follows later changes', () => {
    const { result, rerender } = renderHook(({ f }) => useJsonList<number>(f), { initialProps: { f: file('[1]') } });
    expect(result.current[0]).toEqual([1]);
    rerender({ f: file('[1,2]') });
    expect(result.current[0]).toEqual([1, 2]);
  });

  it('shows a saved value immediately and writes it to disk', async () => {
    const { result } = renderHook(({ f }) => useJsonList<number>(f), { initialProps: { f: file('[1]') } });
    await act(async () => { await result.current[1]([1, 2, 3]); });
    expect(result.current[0]).toEqual([1, 2, 3]);
    expect(writeFile).toHaveBeenCalledWith('/p/todos.json', JSON.stringify([1, 2, 3], null, 2));
  });

  it('lets a later file.content (echo or external edit) win over the optimistic value', async () => {
    const { result, rerender } = renderHook(({ f }) => useJsonList<number>(f), { initialProps: { f: file('[1]') } });
    await act(async () => { await result.current[1]([9]); });
    expect(result.current[0]).toEqual([9]);
    rerender({ f: file('[7]') });
    expect(result.current[0]).toEqual([7]);
  });

  it('keeps the optimistic value while file.content is unchanged', async () => {
    const { result, rerender } = renderHook(({ f }) => useJsonList<number>(f), { initialProps: { f: file('[1]') } });
    await act(async () => { await result.current[1]([9]); });
    rerender({ f: file('[1]') });
    expect(result.current[0]).toEqual([9]);
  });
});

describe('useAsyncData', () => {
  it('has nothing to load or show for a null request', () => {
    const load = vi.fn();
    const { result } = renderHook(() => useAsyncData<string, number>(null, load));
    expect(result.current).toEqual({ data: undefined, loading: false });
    expect(load).not.toHaveBeenCalled();
  });

  it('is loading until the data arrives, then not', async () => {
    const load = vi.fn().mockResolvedValue(42);
    const { result } = renderHook(() => useAsyncData('a', load));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current).toEqual({ data: 42, loading: false }));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('ignores a late result for a superseded request', async () => {
    let resolveA!: (v: string) => void;
    const load = vi.fn((k: string) => (k === 'a' ? new Promise<string>((r) => { resolveA = r; }) : Promise.resolve('B')));
    const { result, rerender } = renderHook(({ k }) => useAsyncData(k, load), { initialProps: { k: 'a' } });
    rerender({ k: 'b' });
    await waitFor(() => expect(result.current.data).toBe('B'));
    await act(async () => { resolveA('A'); });
    expect(result.current.data).toBe('B');
  });

  it('does not load while disabled and does not reload once a result exists', async () => {
    const load = vi.fn().mockResolvedValue('x');
    const { result, rerender } = renderHook(({ on }) => useAsyncData('a', load, on), { initialProps: { on: false } });
    expect(load).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    rerender({ on: true });
    await waitFor(() => expect(result.current.data).toBe('x'));
    rerender({ on: false });
    rerender({ on: true });
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.data).toBe('x');
  });

  it('resolves a failed load to undefined instead of loading forever', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.fn().mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAsyncData('a', load));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeUndefined();
    spy.mockRestore();
  });
});

describe('useToggledNames', () => {
  it('toggles names on and off', () => {
    const { result } = renderHook(() => useToggledNames('k'));
    expect([...result.current[0]]).toEqual([]);
    act(() => result.current[1]('a'));
    act(() => result.current[1]('b'));
    expect([...result.current[0]].sort()).toEqual(['a', 'b']);
    act(() => result.current[1]('a'));
    expect([...result.current[0]]).toEqual(['b']);
  });

  it('starts over when the key changes', () => {
    const { result, rerender } = renderHook(({ k }) => useToggledNames(k), { initialProps: { k: 'one' } });
    act(() => result.current[1]('a'));
    expect(result.current[0].has('a')).toBe(true);
    rerender({ k: 'two' });
    expect(result.current[0].size).toBe(0);
  });
});

describe('useChildProjectData', () => {
  const dir = (name: string, path: string) => ({ name, path, isDirectory: true, isFile: false });
  const fsMock = {
    readDir: vi.fn(async (d: string) => (d === '/root/proj' ? [dir('child', '/root/proj/child')] : [])),
    exists: vi.fn(async () => true),
    readFile: vi.fn(async (f: string) =>
      f.endsWith(BRAND.projectFile) ? '{"name":"Child One"}' : '[{"id":"1"},{"id":"2"}]'),
  };
  beforeEach(() => {
    Object.values(fsMock).forEach((m) => m.mockClear());
    (globalThis as unknown as { window: { appAPI: unknown } }).window.appAPI = { fs: fsMock };
  });

  it('scans nothing until child projects are shown', () => {
    const { result } = renderHook(() => useChildProjectData('/root/proj/todos.json', 'todos.json'));
    expect(result.current.hasProject).toBe(true);
    expect(result.current.childDisplayItems).toEqual([]);
    expect(fsMock.readDir).not.toHaveBeenCalled();
  });

  it('loads child projects once shown and exposes their items with a colour and project name', async () => {
    const { result } = renderHook(() => useChildProjectData<{ id: string }>('/root/proj/todos.json', 'todos.json'));
    act(() => result.current.toggleChildren());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.childProjects.map((c) => [c.name, c.visible])).toEqual([['Child One', true]]);
    expect(result.current.childDisplayItems.map((d) => [d.item.id, d._projectName])).toEqual([['1', 'Child One'], ['2', 'Child One']]);
  });

  it('hides and shows a child project without rescanning', async () => {
    const { result } = renderHook(() => useChildProjectData('/root/proj/todos.json', 'todos.json'));
    act(() => result.current.toggleChildren());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    const scans = fsMock.readDir.mock.calls.length;
    act(() => result.current.toggleChildVisibility('Child One'));
    expect(result.current.childProjects[0].visible).toBe(false);
    expect(result.current.childDisplayItems).toEqual([]);
    act(() => result.current.toggleChildVisibility('Child One'));
    expect(result.current.childDisplayItems).toHaveLength(2);
    expect(fsMock.readDir.mock.calls.length).toBe(scans);
  });

  it('forgets hidden projects when it moves to a different project file', async () => {
    const { result, rerender } = renderHook(({ p }) => useChildProjectData(p, 'todos.json'), {
      initialProps: { p: '/root/proj/todos.json' },
    });
    act(() => result.current.toggleChildren());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    act(() => result.current.toggleChildVisibility('Child One'));
    expect(result.current.childProjects[0].visible).toBe(false);
    rerender({ p: '/root/proj/sub/todos.json' });
    expect(result.current.loaded).toBe(false);
  });

  it('has no project when the file is not named as expected', () => {
    const { result } = renderHook(() => useChildProjectData('/somewhere/else.json', 'todos.json'));
    expect(result.current.hasProject).toBe(false);
  });
});
