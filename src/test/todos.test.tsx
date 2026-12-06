// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { TodoItem } from '../renderer/components/Todos/TodoItem';
import { isLongDescription } from '../renderer/components/Todos/todoText';
import { copyText } from '../renderer/lib/clipboard';
import { joinPath } from '../renderer/lib/paths';
import type { Todo } from '../renderer/types';

const todo = (description: string): Todo => ({
  id: 'abc-123', title: 'T', description, dueDate: '', status: 'created',
  createdOn: '2026-01-01T00:00:00.000Z', updatedOn: '2026-01-01T00:00:00.000Z',
});
const LONG = '# Heading\n\n' + 'word '.repeat(60);

describe('isLongDescription', () => {
  it('is false for empty and short text', () => {
    expect(isLongDescription(undefined)).toBe(false);
    expect(isLongDescription('  ')).toBe(false);
    expect(isLongDescription('short')).toBe(false);
    expect(isLongDescription('a\nb')).toBe(false);
  });
  it('is true for many lines or many characters', () => {
    expect(isLongDescription('a\nb\nc')).toBe(true);
    expect(isLongDescription('x'.repeat(121))).toBe(true);
    expect(isLongDescription('x'.repeat(120))).toBe(false);
  });
});

describe('joinPath', () => {
  it('handles POSIX, Windows, trailing separators and root', () => {
    expect(joinPath('/a/b', 'todos.json')).toBe('/a/b/todos.json');
    expect(joinPath('/a/b/', 'todos.json')).toBe('/a/b/todos.json');
    expect(joinPath('C:\\proj\\x', 'todos.json')).toBe('C:\\proj\\x\\todos.json');
    expect(joinPath('C:\\proj\\', 'todos.json')).toBe('C:\\proj\\todos.json');
    expect(joinPath('/', 'todos.json')).toBe('/todos.json');
  });
});

describe('copyText', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('returns false when clipboard and fallback both fail', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } });
    document.execCommand = vi.fn().mockReturnValue(false);
    expect(await copyText('x')).toBe(false);
  });
  it('uses the fallback when the clipboard API rejects', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } });
    document.execCommand = vi.fn().mockReturnValue(true);
    expect(await copyText('x')).toBe(true);
  });
});

describe('TodoItem', () => {
  const writeText = vi.fn();
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('shows no toggle for short descriptions', () => {
    render(<TodoItem todo={todo('short')} />);
    expect(screen.queryByRole('button', { name: /show (more|less)/i })).toBeNull();
  });

  it('toggles aria-expanded and renders markdown when expanded', () => {
    render(<TodoItem todo={todo(LONG)} />);
    const btn = screen.getByRole('button', { name: 'Show more' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('heading', { name: 'Heading' })).toBeNull();
    fireEvent.click(btn);
    const less = screen.getByRole('button', { name: 'Show less' });
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Heading' })).toBeTruthy();
    fireEvent.click(less);
    expect(screen.getByRole('button', { name: 'Show more' }).getAttribute('aria-expanded')).toBe('false');
  });

  it('copies the exact absolute path, shows Copied, then resets', async () => {
    vi.useFakeTimers();
    render(<TodoItem todo={todo('x')} filePath="/Users/me/proj/todos.json" />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy file path' })); });
    expect(writeText).toHaveBeenCalledWith('/Users/me/proj/todos.json');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.getByRole('button', { name: 'Copy file path' })).toBeTruthy();
  });

  it('copies the todo id and hides path copy without a filePath', async () => {
    render(<TodoItem todo={todo('x')} />);
    expect(screen.queryByRole('button', { name: 'Copy file path' })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy todo ID' })); });
    expect(writeText).toHaveBeenCalledWith('abc-123');
  });

  it('does not update state after unmount', async () => {
    vi.useFakeTimers();
    const { unmount } = render(<TodoItem todo={todo('x')} filePath="/p/todos.json" />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy file path' })); });
    unmount();
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});
