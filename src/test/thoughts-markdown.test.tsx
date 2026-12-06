// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Element } from 'hast';
import { hastToReact, highlightCode, readFence, MAX_HIGHLIGHT_CHARS } from '../renderer/lib/highlight';
import { Markdown } from '../renderer/components/ui/markdown';
import { mergeVisibleThoughts, sortThoughtsNewestFirst, type ProjectThoughts } from '../renderer/components/Thoughts/thoughts-data';

afterEach(cleanup);

describe('hastToReact', () => {
  it('emits only text and hljs spans, never markup from the source', () => {
    const tree: Element = {
      type: 'element', tagName: 'span', properties: { className: ['hljs-string', 'evil'] },
      children: [{ type: 'text', value: '<img src=x onerror=alert(1)>' }],
    };
    const html = renderToStaticMarkup(<>{hastToReact([tree])}</>);
    expect(html).toBe('<span class="hljs-string">&lt;img src=x onerror=alert(1)&gt;</span>');
  });
  it('reduces unknown element tags to spans', () => {
    const html = renderToStaticMarkup(<>{hastToReact([{ type: 'element', tagName: 'script', properties: {}, children: [{ type: 'text', value: 'x' }] }])}</>);
    expect(html).toBe('<span>x</span>');
  });
});

describe('highlightCode / readFence', () => {
  it('highlights a known language and resolves aliases', () => {
    const html = renderToStaticMarkup(<>{highlightCode('const a = 1;', 'js')}</>);
    expect(html).toContain('hljs-keyword');
  });
  it('returns null for unknown, missing or oversized input', () => {
    expect(highlightCode('x', 'not-a-language')).toBeNull();
    expect(highlightCode('x', undefined)).toBeNull();
    expect(highlightCode('a'.repeat(MAX_HIGHLIGHT_CHARS + 1), 'js')).toBeNull();
  });
  it('reads language and text from a pre node', () => {
    const pre: Element = {
      type: 'element', tagName: 'pre', properties: {},
      children: [{ type: 'element', tagName: 'code', properties: { className: ['language-ts'] }, children: [{ type: 'text', value: 'let x\n' }] }],
    };
    expect(readFence(pre)).toEqual({ language: 'ts', text: 'let x\n' });
    expect(readFence(undefined)).toBeNull();
  });
});

describe('Markdown', () => {
  it('renders fenced code with highlighting and keeps unknown languages plain', () => {
    const { container } = render(<Markdown>{'```js\nconst a = 1;\n```\n\n```nope\nhello <b>\n```'}</Markdown>);
    const codes = container.querySelectorAll('pre code');
    expect(codes[0].classList.contains('hljs')).toBe(true);
    expect(codes[0].querySelector('.hljs-keyword')?.textContent).toBe('const');
    expect(codes[1].textContent).toBe('hello <b>\n');
    expect(codes[1].querySelector('b')).toBeNull();
  });
  it('keeps inline code and unlabelled fences', () => {
    const { container } = render(<Markdown>{'use `x` here\n\n```\nplain\n```'}</Markdown>);
    expect(container.querySelector('p code')?.textContent).toBe('x');
    expect(container.querySelector('pre code')?.textContent).toBe('plain\n');
  });
});

describe('thought aggregation', () => {
  const mk = (name: string, ...dates: string[]): ProjectThoughts => ({
    name, path: `/r/${name}`, color: '#000',
    thoughts: dates.map((d) => ({ thought: `${name} ${d}`, actionsTriggered: [], createdOn: d })),
  });
  const projects = [mk('A', '2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z'), mk('B', '2026-02-01T00:00:00Z')];
  it('merges newest first with project labels', () => {
    const m = mergeVisibleThoughts(projects, new Set());
    expect(m.map((t) => t.thought)).toEqual(['A 2026-03-01T00:00:00Z', 'B 2026-02-01T00:00:00Z', 'A 2026-01-01T00:00:00Z']);
    expect(m[1]._projectName).toBe('B');
  });
  it('honours hidden projects and does not mutate inputs', () => {
    expect(mergeVisibleThoughts(projects, new Set(['A'])).map((t) => t._projectName)).toEqual(['B']);
    expect(mergeVisibleThoughts(projects, new Set(['A', 'B']))).toEqual([]);
    const input = [...projects[0].thoughts];
    sortThoughtsNewestFirst(input);
    expect(input).toEqual(projects[0].thoughts);
  });
});
