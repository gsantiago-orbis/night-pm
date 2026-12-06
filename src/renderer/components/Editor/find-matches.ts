import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

export interface FindOptions { caseSensitive?: boolean }
export interface FindRange { from: number; to: number }

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Literal (non-regex) search in a string. Returns non-overlapping matches in
 * document order, like a browser's find: searching "aa" in "aaa" yields one
 * match, in "aaaa" two adjacent ones. Offsets are UTF-16 code units, which is
 * also what ProseMirror uses for text positions. Case-insensitive matching uses
 * the regex `i` flag (simple case folding), so it never changes string length
 * and offsets stay valid.
 */
export function findInText(text: string, query: string, opts: FindOptions = {}): FindRange[] {
  if (!query) return [];
  const re = new RegExp(escapeRegExp(query), opts.caseSensitive ? 'gu' : 'giu');
  const out: FindRange[] = [];
  for (const m of text.matchAll(re)) {
    out.push({ from: m.index, to: m.index + m[0].length });
  }
  return out;
}

const LEAF = '￼';

/**
 * Search a ProseMirror document. Matches never cross a textblock boundary, and
 * non-text inline nodes (hard breaks, inline math, images) act as separators so
 * "a" + <br> + "b" does not match "ab". Matches may span several text nodes
 * (bold/italic/link boundaries) and are mapped back to document positions.
 */
export function findInDoc(doc: ProseMirrorNode, query: string, opts: FindOptions = {}): FindRange[] {
  if (!query) return [];
  const out: FindRange[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    // segments[i] maps text index segStart -> document position segPos
    const segments: { start: number; pos: number; length: number }[] = [];
    node.forEach((child, offset) => {
      const childPos = pos + 1 + offset;
      if (child.isText) {
        const value = child.text ?? '';
        segments.push({ start: text.length, pos: childPos, length: value.length });
        text += value;
      } else {
        text += LEAF;
      }
    });
    const toPos = (index: number): number => {
      for (const s of segments) {
        if (index >= s.start && index < s.start + s.length) return s.pos + (index - s.start);
      }
      return -1;
    };
    for (const r of findInText(text, query, opts)) {
      const from = toPos(r.from);
      const last = toPos(r.to - 1);
      if (from >= 0 && last >= 0) out.push({ from, to: last + 1 });
    }
    return false;
  });
  return out;
}

/** Index of the first match starting at or after `pos`, wrapping to 0. -1 when empty. */
export function pickInitialMatch(matches: readonly FindRange[], pos: number): number {
  if (matches.length === 0) return -1;
  const i = matches.findIndex((m) => m.from >= pos);
  return i === -1 ? 0 : i;
}

/** Step the current index with wrap-around. -1 when there are no matches. */
export function stepIndex(current: number, count: number, direction: 1 | -1): number {
  if (count === 0) return -1;
  if (current < 0) return direction === 1 ? 0 : count - 1;
  return (current + direction + count) % count;
}

export function formatMatchCount(query: string, total: number, current: number): string {
  if (!query) return '';
  if (total === 0) return 'No results';
  return `${current + 1} of ${total}`;
}

/** True for Cmd+F (macOS) / Ctrl+F (Windows, Linux) without other modifiers. */
export function isFindShortcut(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): boolean {
  return (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f';
}
