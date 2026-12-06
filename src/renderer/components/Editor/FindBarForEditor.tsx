import { useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { FindBar } from './FindBar';
import { findPluginKey } from './extensions/FindInDocument';

/** Connects FindBar to the FindInDocument plugin state of a Tiptap editor. */
export function EditorFindBar({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const st = findPluginKey.getState(ed.state);
      return st
        ? { open: st.open, query: st.query, caseSensitive: st.caseSensitive, total: st.matches.length, current: st.current, focusToken: st.focusToken }
        : null;
    },
  });
  if (!s?.open) return null;
  return (
    <FindBar
      query={s.query}
      caseSensitive={s.caseSensitive}
      total={s.total}
      current={s.current}
      focusToken={s.focusToken}
      onQueryChange={(q) => editor.commands.setFindQuery(q)}
      onCaseSensitiveChange={(cs) => editor.commands.setFindQuery(s.query, cs)}
      onNext={() => editor.commands.findNext()}
      onPrevious={() => editor.commands.findPrevious()}
      onClose={() => { editor.chain().closeFind().focus().run(); }}
    />
  );
}
