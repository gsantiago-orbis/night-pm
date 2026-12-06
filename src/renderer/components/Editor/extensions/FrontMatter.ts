import { Node, mergeAttributes } from '@tiptap/core';

/**
 * YAML front matter: a `---` fenced block at the very start of the document.
 *
 * Without this node the markdown parser reads `---\ntitle: A\n---` as a rule
 * followed by a setext heading and saves it back corrupted. The block is kept
 * as plain text and written back exactly as typed.
 */

/** Opening fence, YAML-looking first line (or nothing), closing fence. */
const FRONT_MATTER = /^---[ \t]*\r?\n(?:((?:[A-Za-z0-9_"'#-][^\r\n]*)(?:\r?\n[\s\S]*?)?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
/** The first body line must be a `key:` pair or a comment, otherwise `---` was an ordinary rule. */
const YAML_FIRST_LINE = /^(?:#|[^\s:][^:\r\n]*:(?:\s|$))/;

export function matchFrontMatter(src: string): { raw: string; body: string } | null {
  const match = FRONT_MATTER.exec(src);
  if (!match) return null;
  const body = match[1] ?? '';
  if (body && !YAML_FIRST_LINE.test(body)) return null;
  return { raw: match[0], body };
}

export const FrontMatter = Node.create({
  name: 'frontMatter',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  isolating: true,

  parseHTML() {
    return [{ tag: 'pre[data-front-matter]', preserveWhitespace: 'full' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['pre', mergeAttributes(HTMLAttributes, { 'data-front-matter': '', spellcheck: 'false' }), ['code', 0]];
  },

  parseMarkdown: (token, helpers) => {
    const body = typeof token.text === 'string' ? token.text : '';
    return helpers.createNode('frontMatter', {}, body ? [helpers.createTextNode(body)] : []);
  },

  renderMarkdown: (node) => {
    const body = (node.content ?? []).map((child) => child.text ?? '').join('');
    return body ? `---\n${body}\n---` : '---\n---';
  },

  markdownTokenizer: {
    name: 'frontMatter',
    level: 'block',
    start: (src) => (src.startsWith('---') ? 0 : -1),
    tokenize: (src, tokens) => {
      if (tokens.length > 0) return undefined; // only the first block of the document
      const found = matchFrontMatter(src);
      if (!found) return undefined;
      return { type: 'frontMatter', raw: found.raw, text: found.body };
    },
  },
});
