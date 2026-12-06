import { createElement, type ReactNode } from 'react';
import { common, createLowlight } from 'lowlight';
import type { Element, ElementContent, Root } from 'hast';

const lowlight = createLowlight(common);

/** Code blocks above this size are shown plain; highlighting is synchronous on the render path. */
export const MAX_HIGHLIGHT_CHARS = 20_000;

/**
 * Builds React nodes from a hast tree without ever producing HTML strings, so nothing in
 * the highlighted source can be interpreted as markup. Only text and `<span>` elements
 * carrying `hljs-*` classes are emitted; any other node kind is reduced to its text.
 */
export function hastToReact(nodes: ElementContent[], keyPrefix = 'h'): ReactNode[] {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    if (node.type === 'text') return node.value;
    if (node.type !== 'element') return null;
    const classes = classNames(node).filter((c) => c.startsWith('hljs-'));
    return createElement('span', { key, className: classes.join(' ') || undefined }, ...hastToReact(node.children, key));
  });
}

function classNames(node: Element): string[] {
  const c = node.properties?.className;
  if (Array.isArray(c)) return c.map(String);
  return typeof c === 'string' ? c.split(/\s+/) : [];
}

/** Plain text of a hast subtree. */
export function hastText(node: Root | Element | ElementContent): string {
  if (node.type === 'text') return node.value;
  if ('children' in node) return node.children.map((c) => hastText(c as ElementContent)).join('');
  return '';
}

/** Language and source of the fenced block held by a markdown `pre` node, if its child is a `code` element. */
export function readFence(pre: Element | undefined): { language: string | undefined; text: string } | null {
  const code = pre?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
  if (!code) return null;
  const language = classNames(code).find((c) => c.startsWith('language-'))?.slice('language-'.length);
  return { language: language || undefined, text: hastText(code) };
}

/** Highlighted React nodes for `text`, or null when the language is unknown, absent or the source is too large. */
export function highlightCode(text: string, language: string | undefined): ReactNode[] | null {
  if (!language || text.length > MAX_HIGHLIGHT_CHARS || !lowlight.registered(language)) return null;
  try {
    return hastToReact(lowlight.highlight(language, text).children as ElementContent[]);
  } catch {
    return null;
  }
}
