import { getChangedRanges } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface PlacedNode {
  node: ProseMirrorNode;
  pos: number;
}

export interface DocRange {
  from: number;
  to: number;
}

/** The ranges of the new document that `tr` changed, clamped to the document. */
export function changedRanges(tr: Transaction): DocRange[] {
  const size = tr.doc.content.size;
  return getChangedRanges(tr).map(({ newRange }) => ({
    from: Math.max(0, newRange.from),
    to: Math.min(size, newRange.to),
  }));
}

/**
 * The nodes matching `match` that overlap the changed ranges, located in the new document.
 * Walks only those ranges (and their ancestors), so the cost does not grow with document size.
 */
export function touchedNodes(tr: Transaction, match: (node: ProseMirrorNode) => boolean, ranges = changedRanges(tr)): PlacedNode[] {
  const found = new Map<number, ProseMirrorNode>();
  for (const { from, to } of ranges) {
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (match(node)) found.set(pos, node);
      return true;
    });
  }
  return [...found].map(([pos, node]) => ({ pos, node }));
}

/** Strict overlap: a decoration that merely ends where the range starts is not affected by it. */
export function overlapsRange(d: Decoration, { from, to }: DocRange): boolean {
  return from === to ? d.from < from && d.to > from : d.from < to && d.to > from;
}

/** Every decoration in `set` that strictly overlaps one of `ranges`. Mapped decorations over a node that changed type end up here. */
export function decorationsInRanges(set: DecorationSet, ranges: DocRange[]): Decoration[] {
  const out = new Set<Decoration>();
  for (const range of ranges) {
    for (const d of set.find(range.from, range.to)) if (overlapsRange(d, range)) out.add(d);
  }
  return [...out];
}
