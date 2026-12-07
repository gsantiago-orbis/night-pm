import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { ResolvedPos } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';

/** Number of spaces one Tab inserts in running text (code blocks use their own tabSize). */
export const TAB_SPACES = 4;
const INDENT = ' '.repeat(TAB_SPACES);
/** At the start of a line plain spaces would become a code block, so the indent is made of non-breaking spaces. */
const LINE_INDENT = '\u00A0'.repeat(TAB_SPACES);

const LIST_ITEM_TYPES = ['listItem', 'taskItem'] as const;
/** Ancestors whose own Tab handling (cell navigation, code indentation) must win. */
const OWN_TAB_ANCESTORS = new Set(['codeBlock', 'tableCell', 'tableHeader']);

function hasOwnTabHandling($pos: ResolvedPos): boolean {
  for (let d = $pos.depth; d >= 0; d--) {
    if (OWN_TAB_ANCESTORS.has($pos.node(d).type.name)) return true;
  }
  return false;
}

function activeListItemType(editor: Editor): (typeof LIST_ITEM_TYPES)[number] | null {
  return LIST_ITEM_TYPES.find((t) => editor.isActive(t)) ?? null;
}

/**
 * Tab / Shift+Tab semantics for the markdown editor.
 *
 * Why not "always insert 4 spaces": four leading spaces in a paragraph are an
 * indented code block in Markdown, so the file round-trips to a code block
 * (verified in src/test/editor-tab.test.ts). The behaviour is therefore per context:
 *
 * - list / task items: Tab sinks, Shift+Tab lifts. Tab is always consumed, even
 *   on the first item where sinking is impossible (the stock ListItem binding
 *   returns false there, so the browser moved focus away: the reported bug).
 * - code blocks: left to CodeBlock's enableTabIndentation (fenced, so safe).
 * - table cells: left to the Table extension (next / previous cell).
 * - other text blocks: after some text on the line Tab inserts spaces. At the
 *   start of a line it inserts non-breaking spaces instead, which indent the
 *   line without Markdown reading them as a code block (they are kept as-is in
 *   the file). With a range selection Tab does nothing but is still consumed.
 *   Shift+Tab removes up to TAB_SPACES spaces (or non-breaking spaces) before
 *   the cursor, otherwise it falls through so focus can move backwards out of
 *   the editor.
 *
 * Keyboard escape route (WCAG 2.1.2 No Keyboard Trap): press Esc, then Tab, and
 * the next Tab moves focus on instead of being handled by the editor. Shift+Tab
 * also leaves the editor whenever it has nothing to outdent.
 */
export const TabBehavior = Extension.create({
  name: 'tabBehavior',
  priority: 1000, // above ListItem / TaskItem (100) so the list rules below win

  addKeyboardShortcuts() {
    return {
      Tab: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (hasOwnTabHandling($from)) return false;
        if (activeListItemType(editor) !== null) {
          const type = activeListItemType(editor);
          if (type) editor.commands.sinkListItem(type);
          return true;
        }
        if (!$from.parent.isTextblock) return false;
        if (!empty) return true;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
        if (before.trim() === '') return editor.commands.insertContent(LINE_INDENT);
        return editor.commands.insertContent(INDENT);
      },
      'Shift-Tab': ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (hasOwnTabHandling($from)) return false;
        const type = activeListItemType(editor);
        if (type) return editor.commands.liftListItem(type);
        if (!empty || !$from.parent.isTextblock) return false;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
        const trailing = /([ \u00A0]{1,4})$/.exec(before)?.[1].length ?? 0;
        if (trailing === 0) return false;
        return editor.commands.deleteRange({ from: $from.pos - trailing, to: $from.pos });
      },
    };
  },

  addProseMirrorPlugins() {
    // Esc arms a one-shot "let the browser handle the next Tab" flag. It is
    // handled as a raw DOM event because returning true there makes ProseMirror
    // skip its own handling without calling preventDefault, which is exactly
    // what lets the native focus move happen (handleKeyDown would preventDefault).
    let armed = false;
    const disarm = () => { armed = false; return false; };
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            keydown: (_view, event) => {
              if (event.key === 'Escape') { armed = true; return false; }
              if (event.key === 'Tab' && armed) { armed = false; return true; }
              if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return false;
              return disarm();
            },
            mousedown: disarm,
            blur: disarm,
          },
        },
      }),
    ];
  },
});
