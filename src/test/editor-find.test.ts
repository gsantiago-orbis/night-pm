// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { Schema } from '@tiptap/pm/model';
import { findInText, findInDoc, pickInitialMatch, stepIndex, formatMatchCount, isFindShortcut } from '../renderer/components/Editor/find-matches';
import { createEditorExtensions } from '../renderer/components/Editor/extensions/createEditorExtensions';
import { findPluginKey } from '../renderer/components/Editor/extensions/FindInDocument';

describe('findInText', () => {
  it('returns nothing for an empty query', () => {
    expect(findInText('abc', '')).toEqual([]);
  });
  it('is case-insensitive by default and honours caseSensitive', () => {
    expect(findInText('Foo foo FOO', 'foo')).toHaveLength(3);
    expect(findInText('Foo foo FOO', 'foo', { caseSensitive: true })).toEqual([{ from: 4, to: 7 }]);
  });
  it('returns non-overlapping matches and keeps adjacent ones', () => {
    expect(findInText('aaa', 'aa')).toEqual([{ from: 0, to: 2 }]);
    expect(findInText('aaaa', 'aa')).toEqual([{ from: 0, to: 2 }, { from: 2, to: 4 }]);
  });
  it('treats regex metacharacters literally', () => {
    expect(findInText('a.b a+b (x)', '.')).toEqual([{ from: 1, to: 2 }]);
    expect(findInText('a.b a+b (x)', '(x)')).toEqual([{ from: 8, to: 11 }]);
  });
  it('handles unicode: accents, case folding and astral characters', () => {
    expect(findInText('École école', 'ÉCOLE')).toHaveLength(2);
    expect(findInText('École école', 'ÉCOLE', { caseSensitive: true })).toEqual([]);
    // an emoji is 2 UTF-16 units, offsets must count both
    expect(findInText('a😀b😀', '😀')).toEqual([{ from: 1, to: 3 }, { from: 4, to: 6 }]);
    expect(findInText('İstanbul', 'i')).toEqual([]); // no length-changing lowercase folding
  });
});

const mk = (md: string) => new Editor({ extensions: createEditorExtensions(), content: md, contentType: 'markdown' });
const editors: Editor[] = [];
function make(md: string) { const e = mk(md); editors.push(e); return e; }
afterEach(() => { editors.splice(0).forEach((e) => e.destroy()); });

function textOf(editor: Editor, r: { from: number; to: number }) {
  return editor.state.doc.textBetween(r.from, r.to);
}

describe('findInDoc', () => {
  it('maps positions to the document and matches across marks', () => {
    const e = make('say **hel**lo and *hel*lo `x`');
    const ms = findInDoc(e.state.doc, 'hello');
    expect(ms).toHaveLength(2);
    ms.forEach((m) => expect(textOf(e, m)).toBe('hello'));
  });
  it('does not match across blocks or hard breaks', () => {
    const e = make('foo\n\nbar');
    expect(findInDoc(e.state.doc, 'foobar')).toEqual([]);
    expect(findInDoc(e.state.doc, 'oo')).toHaveLength(1);
    e.commands.setContent('<p>foo<br>bar</p>');
    expect(findInDoc(e.state.doc, 'foobar')).toEqual([]);
    expect(findInDoc(e.state.doc, 'bar')).toHaveLength(1);
  });
  it('searches headings, list items, code blocks and table cells', () => {
    const e = make('# Needle\n\n- a needle\n\n```\nneedle\n```\n\n| h |\n|---|\n| NEEDLE |\n');
    expect(findInDoc(e.state.doc, 'needle')).toHaveLength(4);
    expect(findInDoc(e.state.doc, 'needle', { caseSensitive: true })).toHaveLength(2);
  });
  it('works on a minimal schema too', () => {
    const schema = new Schema({ nodes: { doc: { content: 'text*' }, text: {} } });
    // a doc whose child is text is not a textblock, so there is nothing to search
    expect(findInDoc(schema.node('doc', null, [schema.text('abc')]), 'a')).toEqual([]);
  });
});

describe('pickInitialMatch / stepIndex', () => {
  const ms = [{ from: 1, to: 2 }, { from: 5, to: 6 }, { from: 9, to: 10 }];
  it('picks the first match at or after the position, wrapping', () => {
    expect(pickInitialMatch(ms, 0)).toBe(0);
    expect(pickInitialMatch(ms, 5)).toBe(1);
    expect(pickInitialMatch(ms, 6)).toBe(2);
    expect(pickInitialMatch(ms, 100)).toBe(0);
    expect(pickInitialMatch([], 3)).toBe(-1);
  });
  it('steps with wrap-around', () => {
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(-1, 3, 1)).toBe(0);
    expect(stepIndex(-1, 3, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(-1);
  });
});

describe('FindInDocument plugin', () => {
  const st = (e: Editor) => findPluginKey.getState(e.state)!;
  const marks = (e: Editor) => e.view.dom.querySelectorAll('.find-match').length;

  it('highlights matches, emphasises the current one, and never edits the document', () => {
    const e = make('one two one\n\nthree one');
    const before = e.getMarkdown();
    e.commands.openFind();
    e.commands.setFindQuery('one');
    expect(st(e).matches).toHaveLength(3);
    expect(st(e).current).toBe(0);
    expect(marks(e)).toBe(3);
    expect(e.view.dom.querySelectorAll('.find-match-current')).toHaveLength(1);
    expect(e.getMarkdown()).toBe(before);
  });
  it('navigates next / previous with wrap-around', () => {
    const e = make('x x x');
    e.commands.openFind();
    e.commands.setFindQuery('x');
    e.commands.findNext(); expect(st(e).current).toBe(1);
    e.commands.findNext(); e.commands.findNext(); expect(st(e).current).toBe(0);
    e.commands.findPrevious(); expect(st(e).current).toBe(2);
  });
  it('toggles case sensitivity and starts from the selection', () => {
    const e = make('Ab ab AB');
    e.commands.setTextSelection(4);
    e.commands.openFind();
    e.commands.setFindQuery('ab');
    expect(st(e).matches).toHaveLength(3);
    expect(st(e).current).toBe(1);
    e.commands.setFindQuery('ab', true);
    expect(st(e).matches).toHaveLength(1);
  });
  it('recomputes after edits and clears on close', () => {
    const e = make('one one');
    e.commands.openFind();
    e.commands.setFindQuery('one');
    e.commands.insertContentAt(1, 'one ');
    expect(st(e).matches).toHaveLength(3);
    e.commands.closeFind();
    expect(st(e).open).toBe(false);
    expect(marks(e)).toBe(0);
    e.commands.openFind(); // keeps the previous query
    expect(st(e).matches).toHaveLength(3);
  });
  it('closes on Escape when open', () => {
    const e = make('a');
    e.commands.openFind();
    e.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(st(e).open).toBe(false);
  });
});

describe('find bar helpers', () => {
  it('formats the match count', () => {
    expect(formatMatchCount('', 0, -1)).toBe('');
    expect(formatMatchCount('a', 0, -1)).toBe('No results');
    expect(formatMatchCount('a', 12, 2)).toBe('3 of 12');
  });
  it('recognises Cmd+F and Ctrl+F only', () => {
    const base = { key: 'f', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
    expect(isFindShortcut({ ...base, metaKey: true })).toBe(true);
    expect(isFindShortcut({ ...base, ctrlKey: true, key: 'F' })).toBe(true);
    expect(isFindShortcut(base)).toBe(false);
    expect(isFindShortcut({ ...base, ctrlKey: true, shiftKey: true })).toBe(false);
  });
});
