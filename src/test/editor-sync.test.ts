import { describe, it, expect, vi } from 'vitest';
import { once, RecentValues } from '../renderer/lib/editor-sync';

describe('once', () => {
  it('computes lazily and only once', () => {
    const fn = vi.fn(() => 'value');
    const get = once(fn);
    expect(fn).not.toHaveBeenCalled();
    expect(get()).toBe('value');
    expect(get()).toBe('value');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('RecentValues', () => {
  it('remembers the initial value and recent additions', () => {
    const r = new RecentValues(3, 'a');
    r.add('b');
    expect(r.has('a')).toBe(true);
    expect(r.has('b')).toBe(true);
    expect(r.has('z')).toBe(false);
  });

  it('forgets the oldest beyond its capacity and ignores duplicates', () => {
    const r = new RecentValues(2);
    r.add('a'); r.add('a'); r.add('b'); r.add('c');
    expect(r.has('a')).toBe(false);
    expect(r.has('b')).toBe(true);
    expect(r.has('c')).toBe(true);
  });
});
