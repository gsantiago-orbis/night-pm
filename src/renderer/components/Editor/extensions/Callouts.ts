import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { parseCalloutKind } from '../../../lib/callout';
import { changedRanges, decorationsInRanges, touchedNodes } from './changed-nodes';

export const calloutsPluginKey = new PluginKey<DecorationSet>('callouts');

const isBlockquote = (node: ProseMirrorNode) => node.type.name === 'blockquote';

function calloutDecoration(node: ProseMirrorNode, pos: number): Decoration | null {
  const kind = parseCalloutKind(node.firstChild?.textContent ?? '');
  return kind ? Decoration.node(pos, pos + node.nodeSize, { class: `md-callout md-callout-${kind}` }) : null;
}

/** Decorations for every blockquote that starts with a GitHub alert marker, computed from scratch. */
export function buildCalloutDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!isBlockquote(node)) return true;
    const decoration = calloutDecoration(node, pos);
    if (decoration) decorations.push(decoration);
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/**
 * Update decorations after an edit: map the existing ones through the change, then re-evaluate only the
 * blockquotes the change touched. Equivalent to buildCalloutDecorations, without scanning the document.
 */
function updateCalloutDecorations(old: DecorationSet, tr: Transaction): DecorationSet {
  let next = old.map(tr.mapping, tr.doc);
  const ranges = changedRanges(tr);
  const touched = touchedNodes(tr, isBlockquote, ranges);

  // Drop decorations over changed content (a blockquote that was unwrapped keeps its mapped decoration)
  // and the ones for touched blockquotes (re-evaluated below). Exact bounds only: a nested blockquote
  // that was not touched keeps its own decoration.
  const stale = [
    ...decorationsInRanges(next, ranges),
    ...touched.flatMap(({ node, pos }) =>
      next.find(pos, pos + node.nodeSize).filter((d) => d.from === pos && d.to === pos + node.nodeSize),
    ),
  ];
  if (stale.length > 0) next = next.remove(stale);

  const fresh = touched.flatMap(({ node, pos }) => calloutDecoration(node, pos) ?? []);
  return fresh.length > 0 ? next.add(tr.doc, fresh) : next;
}

/** Shows `> [!NOTE]` style quotes as coloured callouts in the editor, like GitHub, VS Code and Zed previews. */
export const Callouts = Extension.create({
  name: 'callouts',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: calloutsPluginKey,
        state: {
          init: (_, { doc }) => buildCalloutDecorations(doc),
          apply: (tr, old) => (tr.docChanged ? updateCalloutDecorations(old, tr) : old),
        },
        props: {
          decorations: (state) => calloutsPluginKey.getState(state),
        },
      }),
    ];
  },
});
