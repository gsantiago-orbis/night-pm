// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { createEditorExtensions } from '../renderer/components/Editor/extensions/createEditorExtensions';
import { matchFrontMatter } from '../renderer/components/Editor/extensions/FrontMatter';
import { serializeMarkdown } from '../renderer/lib/editor-sync';

const editors: Editor[] = [];
const make = (md: string) => {
  const e = new Editor({ extensions: createEditorExtensions(), content: md, contentType: 'markdown' });
  editors.push(e);
  return e;
};
afterEach(() => { editors.splice(0).forEach((e) => e.destroy()); });

describe('front matter', () => {
  const FM = '---\ntitle: Plan\nassignee: gsantiago\ntags: [a, b]\n---\n\n# Heading\n\nBody text\n';
  it('round-trips byte for byte', () => {
    expect(serializeMarkdown(make(FM))).toBe(FM);
  });
  it('is its own node, not a rule plus heading', () => {
    const types = make(FM).getJSON().content?.map((n) => n.type);
    expect(types).toEqual(['frontMatter', 'heading', 'paragraph']);
  });
  it('keeps blank lines and nested YAML', () => {
    const md = '---\nowner: a\n\nlinks:\n  - x\n  - y\n---\n\ntext\n';
    expect(serializeMarkdown(make(md))).toBe(md);
  });
  it('handles an empty block and a file with only front matter', () => {
    expect(serializeMarkdown(make('---\n---\n\ntext\n'))).toBe('---\n---\n\ntext\n');
    expect(serializeMarkdown(make('---\na: 1\n---\n'))).toBe('---\na: 1\n---\n');
  });
  it('leaves ordinary rules alone', () => {
    for (const md of ['---\n\ntext\n\n---\n\nmore\n', 'text\n\n---\nk: v\n---\n\nmore\n']) {
      expect(make(md).getJSON().content?.some((n) => n.type === 'frontMatter')).toBe(false);
    }
  });
  it('matches only YAML-looking bodies', () => {
    expect(matchFrontMatter('---\na: 1\n---\n')?.body).toBe('a: 1');
    expect(matchFrontMatter('---\n# c\na: 1\n---')?.body).toBe('# c\na: 1');
    expect(matchFrontMatter('---\njust prose\n---\n')).toBeNull();
    expect(matchFrontMatter('--- \na: 1\n---\n')?.body).toBe('a: 1');
    expect(matchFrontMatter('---\na: 1\n')).toBeNull();
  });
});

describe('serializeMarkdown', () => {
  it('drops trailing empty paragraphs and ends with one newline', () => {
    const e = make('- a\n- b\n');
    e.commands.focus('end');
    e.commands.insertContentAt(e.state.doc.content.size, { type: 'paragraph' });
    expect(serializeMarkdown(e)).toBe('- a\n- b\n');
  });
  it('returns an empty string for an empty document', () => {
    expect(serializeMarkdown(make(''))).toBe('');
  });
  it('keeps deliberate blank lines between blocks', () => {
    expect(serializeMarkdown(make('a\n\n\n\nb\n'))).toContain('&nbsp;');
  });
});
