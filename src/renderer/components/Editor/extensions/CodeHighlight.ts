import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { changedRanges, decorationsInRanges, touchedNodes } from './changed-nodes';

/** Minimal slice of lowlight this plugin uses. */
export interface Lowlight {
  highlight: (language: string, value: string) => HastRoot;
  highlightAuto: (value: string) => HastRoot;
  registered: (aliasOrName: string) => boolean;
}
interface HastNode { value?: string; properties?: { className?: string[] }; children?: HastNode[] }
interface HastRoot { children: HastNode[] }

export interface HighlightOptions {
  name: string;
  lowlight: Lowlight;
  defaultLanguage?: string | null | undefined;
}

/** Guessing the language of a block means trying many grammars: skip it for very large unlabelled blocks. */
export const MAX_AUTO_DETECT_CHARS = 20_000;

export const codeHighlightKey = new PluginKey<DecorationSet>('codeHighlight');

function flatten(nodes: HastNode[], inherited: string[] = []): { text: string; classes: string[] }[] {
  return nodes.flatMap((node) => {
    const classes = [...inherited, ...(node.properties?.className ?? [])];
    if (node.children) return flatten(node.children, classes);
    return { text: node.value ?? '', classes };
  });
}

function blockDecorations(node: ProseMirrorNode, pos: number, { lowlight, defaultLanguage }: HighlightOptions): Decoration[] {
  const text = node.textContent;
  const language = (node.attrs.language as string | null) || defaultLanguage;
  let result: HastRoot;
  if (language && lowlight.registered(language)) result = lowlight.highlight(language, text);
  else if (text.length <= MAX_AUTO_DETECT_CHARS) result = lowlight.highlightAuto(text);
  else return [];

  const decorations: Decoration[] = [];
  let from = pos + 1;
  for (const piece of flatten(result.children)) {
    const to = from + piece.text.length;
    if (piece.classes.length > 0) decorations.push(Decoration.inline(from, to, { class: piece.classes.join(' ') }));
    from = to;
  }
  return decorations;
}

/** Highlight every code block from scratch. */
export function buildHighlightDecorations(doc: ProseMirrorNode, options: HighlightOptions): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== options.name) return true;
    decorations.push(...blockDecorations(node, pos, options));
    return false;
  });
  return DecorationSet.create(doc, decorations);
}

/** Map decorations through an edit and re-highlight only the code blocks it touched. */
function updateHighlightDecorations(old: DecorationSet, tr: Transaction, options: HighlightOptions): DecorationSet {
  let next = old.map(tr.mapping, tr.doc);
  const ranges = changedRanges(tr);
  // Every text block the edit touched, not just code blocks: turning a code block into a paragraph changes
  // only the node's boundary tokens, so its mapped highlights inside must be cleared too.
  const blocks = touchedNodes(tr, (node) => node.isTextblock, ranges);

  const stale = decorationsInRanges(next, [
    ...ranges,
    ...blocks.map(({ node, pos }) => ({ from: pos, to: pos + node.nodeSize })),
  ]);
  if (stale.length > 0) next = next.remove(stale);

  const fresh = blocks.flatMap(({ node, pos }) => (node.type.name === options.name ? blockDecorations(node, pos, options) : []));
  return fresh.length > 0 ? next.add(tr.doc, fresh) : next;
}

/**
 * Syntax highlighting for code blocks. Replaces the stock lowlight plugin, which scans the whole
 * document twice on every transaction (including cursor moves) and re-highlights every block on each edit.
 * This one ignores selection-only transactions and re-highlights only the blocks an edit touched.
 */
export function createCodeHighlightPlugin(options: HighlightOptions): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: codeHighlightKey,
    state: {
      init: (_, { doc }) => buildHighlightDecorations(doc, options),
      apply: (tr, old) => (tr.docChanged ? updateHighlightDecorations(old, tr, options) : old),
    },
    props: {
      decorations: (state) => codeHighlightKey.getState(state),
    },
  });
}
