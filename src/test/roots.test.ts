import { describe, it, expect } from 'vitest';
import { addRoot, normalizeRoots, relativeToRoots, removeRoot, rootFor, rootLabel, rootsFromKey, rootsKey, samePath } from '../shared/roots';

describe('normalizeRoots', () => {
  it('keeps the listed roots in order', () => {
    expect(normalizeRoots(['/a/team', '/b/personal'])).toEqual(['/a/team', '/b/personal']);
  });

  it('turns a settings file from before multiple roots into one root', () => {
    expect(normalizeRoots(undefined, '/old/last')).toEqual(['/old/last']);
  });

  it('respects a user who removed every root, even with a leftover last path', () => {
    expect(normalizeRoots([], '/old/last')).toEqual([]);
  });

  it('gives no roots when there is nothing', () => {
    expect(normalizeRoots(undefined, '')).toEqual([]);
    expect(normalizeRoots(undefined, undefined)).toEqual([]);
  });

  it('drops blanks, non-strings and duplicates, ignoring a trailing slash', () => {
    expect(normalizeRoots(['/a', '', '  ', 42, null, '/a/', '/b'])).toEqual(['/a', '/b']);
  });

  it('ignores a rootPaths value that is not a list', () => {
    expect(normalizeRoots('/a', '/old')).toEqual([]);
  });
});

describe('addRoot and removeRoot', () => {
  it('adds at the end and does not add twice', () => {
    expect(addRoot(['/a'], '/b')).toEqual(['/a', '/b']);
    expect(addRoot(['/a'], '/a/')).toEqual(['/a']);
  });

  it('removes one root and leaves the others', () => {
    expect(removeRoot(['/a', '/b'], '/a')).toEqual(['/b']);
    expect(removeRoot(['/a', '/b'], '/b/')).toEqual(['/a']);
    expect(removeRoot(['/a'], '/missing')).toEqual(['/a']);
  });
});

describe('rootsKey', () => {
  it('round-trips, and is a primitive that changes with the list', () => {
    const roots = ['/a/team', '/b/personal'];
    expect(rootsFromKey(rootsKey(roots))).toEqual(roots);
    expect(rootsKey(roots)).toBe(rootsKey([...roots]));
    expect(rootsKey(roots)).not.toBe(rootsKey(['/a/team']));
    expect(rootsFromKey(rootsKey([]))).toEqual([]);
  });
});

describe('rootFor and relativeToRoots', () => {
  const roots = ['/sp/Mission Board', '/home/me/personal'];

  it('finds the root that holds a path, in either root', () => {
    expect(rootFor(roots, '/sp/Mission Board/Hanat/tasks/a.md')).toBe('/sp/Mission Board');
    expect(rootFor(roots, '/home/me/personal/x/info.md')).toBe('/home/me/personal');
  });

  it('matches whole path segments only', () => {
    expect(rootFor(['/a/team'], '/a/team-two/x.md')).toBeNull();
  });

  it('prefers the innermost root when roots nest', () => {
    expect(rootFor(['/a', '/a/b'], '/a/b/c.md')).toBe('/a/b');
  });

  it('treats the root itself as inside the root', () => {
    expect(rootFor(roots, '/home/me/personal')).toBe('/home/me/personal');
    expect(relativeToRoots(roots, '/home/me/personal')).toBe('');
  });

  it('makes paths relative to their own root, and leaves outsiders alone', () => {
    expect(relativeToRoots(roots, '/sp/Mission Board/Hanat/tasks/a.md')).toBe('Hanat/tasks/a.md');
    expect(relativeToRoots(roots, '/home/me/personal/x/info.md')).toBe('x/info.md');
    expect(relativeToRoots(roots, '/elsewhere/f.md')).toBe('/elsewhere/f.md');
  });

  it('handles Windows separators and a trailing slash', () => {
    expect(relativeToRoots(['C:\\Users\\me\\work\\'], 'C:\\Users\\me\\work\\p\\a.md')).toBe('p/a.md');
  });
});

describe('rootLabel', () => {
  it('is the folder name', () => {
    expect(rootLabel('/sp/FDE-Mission-Board')).toBe('FDE-Mission-Board');
    expect(rootLabel('/home/me/personal/')).toBe('personal');
    expect(rootLabel('C:\\Users\\me\\work')).toBe('work');
  });

  it('is the whole path when there is no folder name', () => {
    expect(rootLabel('/')).toBe('/');
  });
});

describe('samePath', () => {
  it('ignores a trailing slash and the direction of the separators', () => {
    expect(samePath('/a/b', '/a/b/')).toBe(true);
    expect(samePath('C:\\work\\p', 'C:/work/p')).toBe(true);
  });

  it('is false for a different folder, a parent, or a folder with a longer name', () => {
    expect(samePath('/a/b', '/a/c')).toBe(false);
    expect(samePath('/a/b', '/a')).toBe(false);
    expect(samePath('/a/b', '/a/b-two')).toBe(false);
  });
});
