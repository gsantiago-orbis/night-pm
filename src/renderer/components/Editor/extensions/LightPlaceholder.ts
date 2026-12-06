import { Extension } from '@tiptap/core';
import { isNodeEmpty } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

interface PlaceholderOptions {
  placeholder: (args: { node: ProseMirrorNode }) => string;
}

/**
 * Placeholder text for the empty block under the cursor.
 * Same classes and `data-placeholder` attribute as Tiptap's Placeholder, which this replaces: that one visits
 * every node of the document on every state update, to find a block that can only be the one at the cursor.
 */
export const LightPlaceholder = Extension.create<PlaceholderOptions>({
  name: 'lightPlaceholder',

  addOptions() {
    return { placeholder: () => '' };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('lightPlaceholder'),
        props: {
          decorations: ({ doc, selection }) => {
            // `options.editable` is already set while the view is still being built, unlike `isEditable`.
            if (!this.editor.options.editable) return null;
            const block = selection.$anchor.parent;
            if (!block.isTextblock || !isNodeEmpty(block)) return null;

            const classes = ['is-empty'];
            if (this.editor.isEmpty) classes.push('is-editor-empty');
            const pos = selection.$anchor.before();
            return DecorationSet.create(doc, [
              Decoration.node(pos, pos + block.nodeSize, {
                class: classes.join(' '),
                'data-placeholder': this.options.placeholder({ node: block }),
              }),
            ]);
          },
        },
      }),
    ];
  },
});
