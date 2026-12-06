// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { Markdown } from '../renderer/components/ui/markdown';
import { mergeVisibleThoughts, sortThoughtsNewestFirst, type ProjectThoughts } from '../renderer/components/Thoughts/thoughts-data';

afterEach(cleanup);

describe('Markdown', () => {
  const html = (md: string) => {
    const { container } = render(<Markdown>{md}</Markdown>);
    return container;
  };

  it('renders GFM tables, task lists and strikethrough', () => {
    const c = html('| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~gone~~');
    expect(c.querySelector('table')).not.toBeNull();
    expect(c.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
    expect(c.querySelector('del')?.textContent).toBe('gone');
  });

  it('renders fenced code in a block with controls and keeps inline code inline', () => {
    const c = html('```ts\nconst x = 1;\n```\n\nuse `x` here');
    expect(c.querySelector('[data-streamdown="code-block"]')).not.toBeNull();
    expect(c.querySelector('button')).not.toBeNull();
    expect(c.textContent).toContain('const x = 1;');
    expect(c.textContent).toContain('use');
  });

  it('turns GitHub alerts into callouts and leaves plain quotes alone', () => {
    const c = html('> [!WARNING]\n> careful here\n\n> just a quote');
    const callout = c.querySelector('.md-callout-warning');
    expect(callout?.getAttribute('role')).toBe('note');
    expect(callout?.textContent).toContain('Warning');
    expect(callout?.textContent).toContain('careful here');
    expect(callout?.textContent).not.toContain('[!WARNING]');
    expect(c.querySelectorAll('blockquote')).toHaveLength(1);
  });

  it('never loads remote images: it shows a link instead', () => {
    const c = html('![chart](https://tracker.example/pixel.png)');
    expect(c.querySelector('img')).toBeNull();
    const link = c.querySelector('a[href="https://tracker.example/pixel.png"]');
    expect(link?.textContent).toBe('Image: chart');
  });

  it('drops script tags and event handlers from raw HTML', () => {
    const c = html('hello <script>alert(1)</script><img src="x" onerror="alert(2)">');
    expect(c.querySelector('script')).toBeNull();
    expect(c.innerHTML).not.toContain('onerror');
  });

  it('exposes the Markdown root with the shared class', () => {
    expect(html('hi').querySelector('.markdown-body')).not.toBeNull();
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
