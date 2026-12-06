// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import type { DecorationSet } from '@tiptap/pm/view';
import { createEditorExtensions } from '../renderer/components/Editor/extensions/createEditorExtensions';
import { buildCalloutDecorations, calloutsPluginKey } from '../renderer/components/Editor/extensions/Callouts';
import { buildHighlightDecorations, codeHighlightKey, type Lowlight } from '../renderer/components/Editor/extensions/CodeHighlight';
import { common, createLowlight } from 'lowlight';

const lowlight = createLowlight(common);
const highlightOptions = { name: 'codeBlock', lowlight: lowlight as unknown as Lowlight, defaultLanguage: null };

const DOC = [
  '# Title', '',
  'Intro paragraph with text.', '',
  '> [!NOTE]', '> first callout', '',
  '> plain quote', '',
  '```typescript', 'const a: number = 1;', 'function f() { return a; }', '```', '',
  '- item', '  > [!TIP]', '  > nested callout', '',
  '```', 'echo "no language"', 'ls -la', '```', '',
  '> [!WARNING]', '> last callout', '',
  'Closing paragraph.',
].join('\n');

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; });

const describeSet = (set: DecorationSet | undefined) =>
  (set?.find() ?? [])
    .map((d) => `${d.from}-${d.to}:${(d as unknown as { type: { attrs: { class?: string } } }).type.attrs.class}`)
    .sort();

function expectIncrementalEqualsFull(ed: Editor) {
  expect(describeSet(calloutsPluginKey.getState(ed.state))).toEqual(describeSet(buildCalloutDecorations(ed.state.doc)));
  expect(describeSet(codeHighlightKey.getState(ed.state))).toEqual(describeSet(buildHighlightDecorations(ed.state.doc, highlightOptions)));
}

/** Small deterministic PRNG so failures reproduce. */
function rng(seed: number) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

function randomEdit(ed: Editor, rand: () => number) {
  const size = ed.state.doc.content.size;
  const pos = 1 + Math.floor(rand() * Math.max(1, size - 2));
  const choice = Math.floor(rand() * 8);
  const chars = ['a', ' ', '[', '!', '\n', 'N', ']'];
  switch (choice) {
    case 0: case 1: case 2:
      ed.chain().setTextSelection(Math.min(pos, ed.state.doc.content.size - 1)).insertContent(chars[Math.floor(rand() * chars.length)]).run();
      break;
    case 3: {
      const to = Math.min(ed.state.doc.content.size - 1, pos + 1 + Math.floor(rand() * 6));
      if (to > pos) ed.chain().deleteRange({ from: pos, to }).run();
      break;
    }
    case 4:
      ed.chain().setTextSelection(Math.min(pos, ed.state.doc.content.size - 1)).toggleBlockquote().run();
      break;
    case 5:
      ed.chain().setTextSelection(Math.min(pos, ed.state.doc.content.size - 1)).toggleCodeBlock().run();
      break;
    case 6:
      ed.chain().setTextSelection(Math.min(pos, ed.state.doc.content.size - 1)).insertContent('[!NOTE]').run();
      break;
    default:
      ed.chain().setTextSelection(Math.min(pos, ed.state.doc.content.size - 1)).updateAttributes('codeBlock', { language: ['python', null, 'bash'][Math.floor(rand() * 3)] }).run();
  }
}

describe('incremental decorations equal a full rebuild', () => {
  it('starts equal', () => {
    editor = new Editor({ extensions: createEditorExtensions(), content: DOC, contentType: 'markdown' });
    expectIncrementalEqualsFull(editor);
    expect(describeSet(calloutsPluginKey.getState(editor.state))).toHaveLength(3);
    expect(describeSet(codeHighlightKey.getState(editor.state)).length).toBeGreaterThan(3);
  });

  it.each(Array.from({ length: 25 }, (_, i) => i + 1))('after random edits (seed %i)', (seed) => {
    editor = new Editor({ extensions: createEditorExtensions(), content: DOC, contentType: 'markdown' });
    const rand = rng(seed);
    for (let i = 0; i < 60; i++) {
      randomEdit(editor, rand);
      expectIncrementalEqualsFull(editor);
    }
  });

  it('typing a marker creates a callout and deleting it removes the callout', () => {
    editor = new Editor({ extensions: createEditorExtensions(), content: '> hello', contentType: 'markdown' });
    expect(describeSet(calloutsPluginKey.getState(editor.state))).toHaveLength(0);
    editor.chain().setTextSelection(2).insertContent('[!NOTE]').run();
    expect(describeSet(calloutsPluginKey.getState(editor.state))).toHaveLength(1);
    editor.chain().deleteRange({ from: 2, to: 9 }).run();
    expect(describeSet(calloutsPluginKey.getState(editor.state))).toHaveLength(0);
  });

  it('uses exactly one syntax highlighter: the stock lowlight plugin is replaced', () => {
    editor = new Editor({ extensions: createEditorExtensions(), content: DOC, contentType: 'markdown' });
    const keys = editor.state.plugins.map((p) => (p as unknown as { key: string }).key);
    expect(keys.filter((k) => k.startsWith('lowlight$'))).toHaveLength(0);
    expect(keys.filter((k) => k.startsWith('codeHighlight$'))).toHaveLength(1);
  });

  it('does not re-run on selection-only transactions', () => {
    editor = new Editor({ extensions: createEditorExtensions(), content: DOC, contentType: 'markdown' });
    const before = codeHighlightKey.getState(editor.state);
    editor.commands.setTextSelection(5);
    expect(codeHighlightKey.getState(editor.state)).toBe(before);
  });
});
