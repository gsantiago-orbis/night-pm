import { describe, it, expect } from 'vitest';
import { wordDiff, type Segment } from '../shared/word-diff';

const text = (s: Segment[]) => s.map((x) => x.text).join('');
const changed = (s: Segment[]) => s.filter((x) => x.changed).map((x) => x.text);

describe('wordDiff', () => {
  it('marks only the words that differ and keeps both texts intact', () => {
    const d = wordDiff('Ship the Q3 spec on Friday', 'Ship the Q4 spec on Monday');
    expect(text(d.old)).toBe('Ship the Q3 spec on Friday');
    expect(text(d.new)).toBe('Ship the Q4 spec on Monday');
    expect(changed(d.old)).toEqual(['Q3', 'Friday']);
    expect(changed(d.new)).toEqual(['Q4', 'Monday']);
  });
  it('marks an inserted phrase on the new side only', () => {
    const d = wordDiff('call the vendor', 'call the vendor about licences today');
    expect(changed(d.old)).toEqual([]);
    expect(changed(d.new).join('').trim()).toBe('about licences today');
    expect(d.new.filter((s) => s.changed).length).toBe(1);
  });
  it('handles identical, empty and punctuation-only differences', () => {
    expect(changed(wordDiff('same', 'same').old)).toEqual([]);
    expect(changed(wordDiff('', 'new').new)).toEqual(['new']);
    expect(changed(wordDiff('done.', 'done!').new)).toEqual(['!']);
  });
  it('does not highlight whitespace by itself', () => {
    const d = wordDiff('a  b', 'a b');
    expect(changed(d.old)).toEqual([]);
    expect(text(d.old)).toBe('a  b');
  });
  it('handles accents and multi-line notes, and stays exact on large inputs', () => {
    const a = Array.from({ length: 3000 }, (_, i) => `word${i}`).join(' ');
    const b = a.replace('word1500', 'changed');
    const d = wordDiff(a, b);
    expect(text(d.old)).toBe(a);
    expect(text(d.new)).toBe(b);
    expect(changed(d.new)).toEqual(['changed']);
    expect(changed(wordDiff('café\nnoir', 'café\nblanc').new)).toEqual(['blanc']);
  });
  it('falls back to marking everything when the middle is too large to compare', () => {
    const a = Array.from({ length: 2500 }, (_, i) => `a${i}`).join(' ');
    const b = Array.from({ length: 2500 }, (_, i) => `b${i}`).join(' ');
    const d = wordDiff(a, b);
    expect(text(d.old)).toBe(a);
    expect(d.old.every((s) => s.changed || /^\s+$/.test(s.text))).toBe(true);
  });
});
