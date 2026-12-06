// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { createEditorExtensions } from '../renderer/components/Editor/extensions/createEditorExtensions';

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; });

const make = (content: string) => {
  editor = new Editor({ element: document.createElement('div'), extensions: createEditorExtensions(), content, contentType: 'markdown' });
  return editor;
};
const marked = (ed: Editor) => [...ed.view.dom.querySelectorAll('.is-empty')] as HTMLElement[];

describe('LightPlaceholder', () => {
  it('marks an empty document as the empty editor with the paragraph prompt', () => {
    const ed = make('');
    // An empty markdown file has no blocks until the cursor is placed; that creates the first paragraph.
    ed.commands.setTextSelection(1);
    const [node] = marked(ed);
    expect(node.classList.contains('is-editor-empty')).toBe(true);
    expect(node.dataset.placeholder).toBe("Type '/' for commands...");
  });

  it('uses the heading prompt for an empty heading and marks only the block at the cursor', () => {
    const ed = make('first\n\nsecond');
    ed.chain().setTextSelection(ed.state.doc.content.size - 1).insertContent({ type: 'heading', attrs: { level: 2 } }).run();
    const nodes = marked(ed);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].tagName).toBe('H2');
    expect(nodes[0].dataset.placeholder).toBe('Heading');
    expect(nodes[0].classList.contains('is-editor-empty')).toBe(false);
  });

  it('marks nothing when the cursor block has content, or the editor is read-only', () => {
    const ed = make('some text');
    expect(marked(ed)).toHaveLength(0);
    ed.commands.clearContent();
    expect(marked(ed)).toHaveLength(1);
    ed.setEditable(false);
    expect(marked(ed)).toHaveLength(0);
  });
});
