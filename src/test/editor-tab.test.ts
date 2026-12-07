// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { serializeMarkdown } from '../renderer/lib/editor-sync';
import { createEditorExtensions } from '../renderer/components/Editor/extensions/createEditorExtensions';

const editors: Editor[] = [];
function make(md: string) {
  const e = new Editor({ extensions: createEditorExtensions(), content: md, contentType: 'markdown' });
  editors.push(e);
  return e;
}
afterEach(() => { editors.splice(0).forEach((e) => e.destroy()); });

/** Dispatch a real keydown on the editor DOM; returns whether the browser default was prevented. */
function press(e: Editor, key: string, shiftKey = false): boolean {
  const ev = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  e.view.dom.dispatchEvent(ev);
  return ev.defaultPrevented;
}
/** Place the cursor at the end of the first text node containing `needle`, plus `offset`. */
function cursorAfter(e: Editor, needle: string, offset = 0) {
  let target = -1;
  e.state.doc.descendants((n, pos) => {
    if (target < 0 && n.isText && n.text?.includes(needle)) target = pos + n.text.indexOf(needle) + needle.length + offset;
  });
  e.commands.setTextSelection(target);
}
// getMarkdown() appends an `&nbsp;` paragraph when the document ends in an empty
// trailing paragraph (after lists, headings, code). That is existing editor
// behaviour unrelated to Tab, so the helpers normalise it away.
const md = (e: Editor) => serializeMarkdown(e).replace(/\n$/, '');
const roundTrip = (e: Editor) => {
  const out = md(e);
  const e2 = make(out);
  const types = e2.getJSON().content?.filter((n) => !(n.type === 'paragraph' && !n.content)).map((n) => n.type);
  return { md: out, again: md(e2), types };
};

describe('why plain spaces are not inserted at line start', () => {
  it('four leading spaces round-trip to a code block', () => {
    const e = make('hello');
    e.commands.setTextSelection(1);
    e.commands.insertContent('    ');
    expect(roundTrip(e).types).toEqual(['codeBlock']);
  });
});

describe('Tab in running text', () => {
  it('inserts 4 spaces after text and survives the markdown round-trip', () => {
    const e = make('hello world');
    cursorAfter(e, 'hello');
    expect(press(e, 'Tab')).toBe(true);
    expect(e.state.doc.textContent).toBe('hello     world');
    const r = roundTrip(e);
    expect(r.types).toEqual(['paragraph']);
    expect(r.md).toBe('hello     world');
    expect(r.again).toBe(r.md);
  });
  it('also at the end of a paragraph and inside a heading, still a paragraph/heading', () => {
    const e = make('# Title');
    cursorAfter(e, 'Title');
    press(e, 'Tab');
    expect(roundTrip(e).types).toEqual(['heading']);
    const p = make('end');
    cursorAfter(p, 'end');
    press(p, 'Tab');
    expect(roundTrip(p).types).toEqual(['paragraph']);
  });
  it('indents at line start with non-breaking spaces, which stay a paragraph after the round-trip', () => {
    const e = make('hello');
    e.commands.setTextSelection(1);
    expect(press(e, 'Tab')).toBe(true);
    expect(e.state.doc.textContent).toBe('\u00A0\u00A0\u00A0\u00A0hello');
    const r = roundTrip(e);
    expect(r.types).toEqual(['paragraph']);
    expect(r.again).toBe(r.md);
    expect(r.md).toContain('\u00A0\u00A0\u00A0\u00A0hello');
  });
  it('repeated Tabs deepen the indent, and Shift+Tab takes it back one step at a time', () => {
    const e = make('hello');
    e.commands.setTextSelection(1);
    press(e, 'Tab');
    press(e, 'Tab');
    expect(e.state.doc.textContent).toBe('\u00A0'.repeat(8) + 'hello');
    expect(roundTrip(e).types).toEqual(['paragraph']);
    cursorAfter(e, '\u00A0'.repeat(8));
    expect(press(e, 'Tab', true)).toBe(true);
    expect(e.state.doc.textContent).toBe('\u00A0'.repeat(4) + 'hello');
    press(e, 'Tab', true);
    expect(e.state.doc.textContent).toBe('hello');
    expect(press(e, 'Tab', true)).toBe(false);
  });
  it('indenting a paragraph after a heading leaves the heading alone', () => {
    const e = make('# Title\n\ntext');
    cursorAfter(e, 'text', -4);
    press(e, 'Tab');
    expect(roundTrip(e).types).toEqual(['heading', 'paragraph']);
  });
  it('does not destroy a range selection', () => {
    const e = make('hello world');
    e.commands.setTextSelection({ from: 1, to: 6 });
    expect(press(e, 'Tab')).toBe(true);
    expect(e.state.doc.textContent).toBe('hello world');
  });
  it('Shift+Tab removes up to 4 spaces before the cursor, else leaves the editor', () => {
    const e = make('hello world');
    cursorAfter(e, 'hello');
    press(e, 'Tab');
    cursorAfter(e, 'hello', 4);
    expect(press(e, 'Tab', true)).toBe(true);
    expect(e.state.doc.textContent).toBe('hello world');
    expect(press(e, 'Tab', true)).toBe(false); // nothing to outdent: native focus move
  });
});

describe('Tab in lists', () => {
  it('sinks and lifts, and round-trips the nesting', () => {
    const e = make('- one\n- two');
    cursorAfter(e, 'two');
    expect(press(e, 'Tab')).toBe(true);
    expect(md(e)).toBe('- one\n  - two');
    expect(roundTrip(e).again).toBe('- one\n  - two');
    expect(press(e, 'Tab', true)).toBe(true);
    expect(md(e)).toBe('- one\n- two');
  });
  it('keeps focus in the editor on the first item, where sinking is impossible', () => {
    const e = make('- one\n- two');
    cursorAfter(e, 'one');
    expect(press(e, 'Tab')).toBe(true);
    expect(md(e)).toBe('- one\n- two');
  });
  it('works for ordered and task lists', () => {
    const o = make('1. a\n2. b');
    cursorAfter(o, 'b');
    press(o, 'Tab');
    expect(md(o)).toBe('1. a\n  1. b');
    const t = make('- [ ] a\n- [ ] b');
    cursorAfter(t, 'b');
    press(t, 'Tab');
    expect(md(t)).toBe('- [ ] a\n  - [ ] b');
  });
});

describe('Tab in code blocks and tables', () => {
  it('indents inside a fenced code block and round-trips', () => {
    const e = make('```js\nfoo\n```');
    cursorAfter(e, 'foo');
    expect(press(e, 'Tab')).toBe(true);
    expect(e.state.doc.textContent).toBe('foo    ');
    const r = roundTrip(e);
    expect(r.types).toEqual(['codeBlock']);
    expect(r.again).toBe(r.md);
    // built-in Shift+Tab removes leading indentation of the cursor's line
    e.commands.setTextSelection(e.state.selection.from - 'foo    '.length);
    press(e, 'Tab');
    expect(e.state.doc.textContent).toBe('    foo    ');
    press(e, 'Tab', true);
    expect(e.state.doc.textContent).toBe('foo    ');
  });
  it('lets the table move between cells', () => {
    const e = make('| a | b |\n|---|---|\n| c | d |\n');
    cursorAfter(e, 'a');
    const before = e.state.selection.from;
    expect(press(e, 'Tab')).toBe(true);
    expect(e.state.selection.from).toBeGreaterThan(before);
    expect(e.state.doc.textContent).toBe('abcd');
  });
});

describe('keyboard escape route', () => {
  it('Esc then Tab is not handled by the editor, so the browser moves focus', () => {
    const e = make('hello world');
    cursorAfter(e, 'hello');
    press(e, 'Escape');
    expect(press(e, 'Tab')).toBe(false);
    expect(e.state.doc.textContent).toBe('hello world');
    expect(press(e, 'Tab')).toBe(true); // one-shot: the next Tab indents again
  });
  it('Esc then Tab also escapes from a first list item', () => {
    const e = make('- one\n- two');
    cursorAfter(e, 'one');
    press(e, 'Escape');
    expect(press(e, 'Tab')).toBe(false);
  });
  it('typing between Esc and Tab disarms the escape', () => {
    const e = make('hello');
    cursorAfter(e, 'hello');
    press(e, 'Escape');
    press(e, 'a');
    expect(press(e, 'Tab')).toBe(true);
  });
});
