import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { parseCalloutKind } from '../../../lib/callout';

const key = new PluginKey<DecorationSet>('callouts');

/** Decorations for every blockquote that starts with a GitHub alert marker. Display only: the document is untouched. */
export function buildCalloutDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'blockquote') return true;
    const kind = parseCalloutKind(node.firstChild?.textContent ?? '');
    if (kind) {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: `md-callout md-callout-${kind}` }));
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/** Shows `> [!NOTE]` style quotes as coloured callouts in the editor, like GitHub, VS Code and Zed previews. */
export const Callouts = Extension.create({
  name: 'callouts',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, { doc }) => buildCalloutDecorations(doc),
          apply: (tr, old) => (tr.docChanged ? buildCalloutDecorations(tr.doc) : old),
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ];
  },
});
