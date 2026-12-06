import { Extension, type CommandProps } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findInDoc, pickInitialMatch, stepIndex, type FindRange } from '../find-matches';

export interface FindState {
  open: boolean;
  query: string;
  caseSensitive: boolean;
  matches: FindRange[];
  /** Index into matches, -1 when there are none. */
  current: number;
  /** Bumped by every openFind so the bar can re-focus its input. */
  focusToken: number;
  /** Bumped when the current match changes by navigation or a new query. */
  navToken: number;
  decorations: DecorationSet;
}

type FindMeta =
  | { type: 'open' }
  | { type: 'close' }
  | { type: 'query'; query: string; caseSensitive: boolean }
  | { type: 'step'; direction: 1 | -1 };

export const findPluginKey = new PluginKey<FindState>('findInDocument');

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    findInDocument: {
      openFind: () => ReturnType;
      closeFind: () => ReturnType;
      setFindQuery: (query: string, caseSensitive?: boolean) => ReturnType;
      findNext: () => ReturnType;
      findPrevious: () => ReturnType;
    };
  }
}

function decorate(state: EditorState, matches: FindRange[], current: number): DecorationSet {
  if (matches.length === 0) return DecorationSet.empty;
  return DecorationSet.create(
    state.doc,
    matches.map((m, i) =>
      Decoration.inline(m.from, m.to, { class: i === current ? 'find-match find-match-current' : 'find-match' }),
    ),
  );
}

function compute(state: EditorState, prev: FindState, query: string, caseSensitive: boolean, current: number): FindState {
  const matches = findInDoc(state.doc, query, { caseSensitive });
  const idx = matches.length === 0 ? -1 : Math.min(Math.max(current, 0), matches.length - 1);
  return { ...prev, query, caseSensitive, matches, current: idx, decorations: decorate(state, matches, idx) };
}

const initial: FindState = {
  open: false, query: '', caseSensitive: false, matches: [], current: -1, focusToken: 0, navToken: 0,
  decorations: DecorationSet.empty,
};

/**
 * Find-in-document. Pure ProseMirror state + inline decorations: the document
 * content is never modified. Selection is not moved either; the current match
 * is scrolled into view directly.
 */
export const FindInDocument = Extension.create({
  name: 'findInDocument',

  addCommands() {
    const send = (meta: FindMeta) => ({ tr, dispatch }: CommandProps) => {
      if (dispatch) tr.setMeta(findPluginKey, meta);
      return true;
    };
    return {
      openFind: () => send({ type: 'open' }),
      closeFind: () => send({ type: 'close' }),
      setFindQuery: (query, caseSensitive) => ({ tr, dispatch, state }) => {
        const cs = caseSensitive ?? findPluginKey.getState(state)?.caseSensitive ?? false;
        if (dispatch) tr.setMeta(findPluginKey, { type: 'query', query, caseSensitive: cs } satisfies FindMeta);
        return true;
      },
      findNext: () => send({ type: 'step', direction: 1 }),
      findPrevious: () => send({ type: 'step', direction: -1 }),
    };
  },

  addKeyboardShortcuts() {
    return {
      // Esc closes an open find bar; otherwise it is left to other handlers.
      Escape: () => {
        const s = findPluginKey.getState(this.editor.state);
        return s?.open ? this.editor.commands.closeFind() : false;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findPluginKey,
        state: {
          init: () => initial,
          apply(tr, prev, _old, newState) {
            const meta = tr.getMeta(findPluginKey) as FindMeta | undefined;
            if (meta) {
              switch (meta.type) {
                case 'open': {
                  const next = { ...prev, open: true, focusToken: prev.focusToken + 1 };
                  return prev.open || !prev.query ? next : compute(newState, next, prev.query, prev.caseSensitive, prev.current);
                }
                case 'close':
                  return { ...prev, open: false, matches: [], current: -1, decorations: DecorationSet.empty };
                case 'query': {
                  const matches = findInDoc(newState.doc, meta.query, { caseSensitive: meta.caseSensitive });
                  const cur = pickInitialMatch(matches, newState.selection.from);
                  return { ...prev, query: meta.query, caseSensitive: meta.caseSensitive, matches, current: cur, navToken: prev.navToken + 1, decorations: decorate(newState, matches, cur) };
                }
                case 'step': {
                  const cur = stepIndex(prev.current, prev.matches.length, meta.direction);
                  return { ...prev, current: cur, navToken: prev.navToken + 1, decorations: decorate(newState, prev.matches, cur) };
                }
              }
            }
            if (tr.docChanged && prev.open && prev.query) {
              return compute(newState, prev, prev.query, prev.caseSensitive, prev.current);
            }
            return prev;
          },
        },
        props: {
          decorations: (state) => {
            const s = findPluginKey.getState(state);
            return s?.open ? s.decorations : DecorationSet.empty;
          },
        },
        view: () => ({
          update: (view, prevState) => {
            const before = findPluginKey.getState(prevState);
            const after = findPluginKey.getState(view.state);
            if (!after?.open || after.current < 0 || after.navToken === before?.navToken) return;
            // Scroll only when navigation or the query changed, not on every edit.
            view.dom.querySelector('.find-match-current')?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
          },
        }),
      }),
    ];
  },
});
