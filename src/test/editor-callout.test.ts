// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { createEditorExtensions } from '../renderer/components/Editor/extensions/createEditorExtensions';
import { buildCalloutDecorations } from '../renderer/components/Editor/extensions/Callouts';
import { parseCalloutKind } from '../renderer/lib/callout';

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; });

function classesFor(markdown: string): string[] {
  editor = new Editor({ extensions: createEditorExtensions(), content: markdown, contentType: 'markdown' });
  return buildCalloutDecorations(editor.state.doc)
    .find()
    .map((d) => String((d as unknown as { type: { attrs: { class: string } } }).type.attrs.class));
}

describe('parseCalloutKind', () => {
  it.each([
    ['[!NOTE] hi', 'note'],
    ['[!tip]', 'tip'],
    ['  [!Important]\ntext', 'important'],
    ['[!WARNING]x', 'warning'],
    ['[!CAUTION]', 'caution'],
  ])('reads %j as %s', (text, kind) => {
    expect(parseCalloutKind(text)).toBe(kind);
  });

  it.each(['plain quote', '[!UNKNOWN] x', 'text [!NOTE]', '', '[NOTE]'])('ignores %j', (text) => {
    expect(parseCalloutKind(text)).toBeNull();
  });
});

describe('Callouts decorations', () => {
  it('marks alert blockquotes with their kind and leaves plain quotes alone', () => {
    const classes = classesFor('> [!WARNING]\n> careful\n\n> just a quote\n\n> [!TIP]\n> try this');
    expect(classes).toEqual(['md-callout md-callout-warning', 'md-callout md-callout-tip']);
  });

  it('does not change the markdown', () => {
    classesFor('> [!NOTE]\n> hello');
    expect(editor!.getMarkdown()).toContain('[!NOTE]');
    expect(editor!.getMarkdown()).toContain('hello');
  });
});
