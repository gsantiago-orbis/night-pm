// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDebouncedSave } from '../renderer/hooks/useDebouncedSave';
import { flushPendingSaves } from '../renderer/pendingSaves';

describe('useDebouncedSave', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('writes the latest content once after the quiet period', () => {
    const write = vi.fn();
    const { result } = renderHook(() => useDebouncedSave('/a.md', write));
    act(() => { result.current.schedule('one'); });
    act(() => { vi.advanceTimersByTime(1500); result.current.schedule('two'); });
    act(() => { vi.advanceTimersByTime(1999); });
    expect(write).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('/a.md', 'two');
  });

  it('writes pending content on unmount instead of dropping it', () => {
    const write = vi.fn();
    const { result, unmount } = renderHook(() => useDebouncedSave('/a.md', write));
    act(() => { result.current.schedule('unsaved'); });
    unmount();
    expect(write).toHaveBeenCalledWith('/a.md', 'unsaved');
    act(() => { vi.advanceTimersByTime(5000); });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('is flushed by flushPendingSaves for that path only', async () => {
    const writeA = vi.fn();
    const writeB = vi.fn();
    const a = renderHook(() => useDebouncedSave('/a.md', writeA));
    const b = renderHook(() => useDebouncedSave('/b.md', writeB));
    act(() => { a.result.current.schedule('A'); b.result.current.schedule('B'); });
    await flushPendingSaves(['/a.md']);
    expect(writeA).toHaveBeenCalledWith('/a.md', 'A');
    expect(writeB).not.toHaveBeenCalled();
    a.unmount();
    expect(writeA).toHaveBeenCalledTimes(1);
    b.unmount();
    expect(writeB).toHaveBeenCalledWith('/b.md', 'B');
  });

  it('does nothing when nothing is pending', () => {
    const write = vi.fn();
    const { result, unmount } = renderHook(() => useDebouncedSave('/a.md', write));
    result.current.flush();
    unmount();
    expect(write).not.toHaveBeenCalled();
  });

  it('saveNow writes immediately and cancels the timer', () => {
    const write = vi.fn();
    const { result } = renderHook(() => useDebouncedSave('/a.md', write));
    act(() => { result.current.schedule('draft'); result.current.saveNow('final'); });
    expect(write).toHaveBeenCalledWith('/a.md', 'final');
    act(() => { vi.advanceTimersByTime(5000); });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('flushes the old path when the file changes', () => {
    const write = vi.fn();
    const { result, rerender } = renderHook(({ p }) => useDebouncedSave(p, write), { initialProps: { p: '/a.md' } });
    act(() => { result.current.schedule('A edits'); });
    rerender({ p: '/b.md' });
    expect(write).toHaveBeenCalledWith('/a.md', 'A edits');
  });
});
