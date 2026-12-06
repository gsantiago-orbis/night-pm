import { describe, it, expect } from 'vitest';
import { dirname, isSameOrInside, joinPath } from '../renderer/lib/paths';

describe('dirname', () => {
  it.each([
    ['/a/b/c.md', '/a/b'], ['/a/b/', '/a'], ['/a', '/'], ['C:\\work\\p\\a.md', 'C:\\work\\p'], ['C:\\work\\', 'C:'], ['plain', 'plain'], ['/', '/'],
  ])('%s -> %s', (input, expected) => expect(dirname(input)).toBe(expected));
});

describe('isSameOrInside', () => {
  it('matches the folder itself and anything below it', () => {
    expect(isSameOrInside('/p/docs', '/p/docs')).toBe(true);
    expect(isSameOrInside('/p/docs', '/p/docs/a/b.md')).toBe(true);
    expect(isSameOrInside('/p/docs/', '/p/docs/a.md')).toBe(true);
    expect(isSameOrInside('C:\\p\\docs', 'C:\\p\\docs\\a.md')).toBe(true);
  });
  it('does not match siblings that share a prefix', () => {
    expect(isSameOrInside('/p/docs', '/p/docs-old/a.md')).toBe(false);
    expect(isSameOrInside('/p/docs', '/p/doc')).toBe(false);
    expect(isSameOrInside('/p/docs/a.md', '/p/docs')).toBe(false);
  });
});

describe('joinPath', () => {
  it('uses the separator the directory already uses', () => {
    expect(joinPath('/a/b', 'x.md')).toBe('/a/b/x.md');
    expect(joinPath('/a/b/', 'x.md')).toBe('/a/b/x.md');
    expect(joinPath('C:\\a\\b', 'x.md')).toBe('C:\\a\\b\\x.md');
  });
});
