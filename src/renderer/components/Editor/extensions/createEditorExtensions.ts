import type { Extensions } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TableKit } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';
import ImageExt from '@tiptap/extension-image';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import Youtube from '@tiptap/extension-youtube';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import TextAlign from '@tiptap/extension-text-align';
import Typography from '@tiptap/extension-typography';
import Focus from '@tiptap/extension-focus';
import Mathematics from '@tiptap/extension-mathematics';
import { IframeEmbed } from './IframeEmbed';
import { FindInDocument } from './FindInDocument';
import { TabBehavior } from './TabBehavior';
import { Callouts } from './Callouts';
import { CodeBlockView } from './CodeBlockView';

const lowlight = createLowlight(common);

/**
 * The single extension list of the markdown editor. MarkdownEditor and the
 * round-trip tests both build from this so they cannot drift apart.
 */
export function createEditorExtensions(): Extensions {
  return [
    StarterKit.configure({ codeBlock: false }),
    Markdown,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CodeBlockLowlight.extend({
      addNodeView() {
        return ReactNodeViewRenderer(CodeBlockView);
      },
    }).configure({ lowlight, enableTabIndentation: true, tabSize: 4 }),
    ImageExt.configure({ inline: false, allowBase64: true }),
    Details,
    DetailsContent,
    DetailsSummary,
    Youtube.configure({ inline: false }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    TextStyle,
    Color,
    Placeholder.configure({
      placeholder: ({ node }) => {
        if (node.type.name === 'heading') return 'Heading';
        return "Type '/' for commands...";
      },
    }),
    CharacterCount,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Typography,
    Focus.configure({ className: 'has-focus', mode: 'deepest' }),
    Mathematics,
    IframeEmbed,
    FindInDocument,
    TabBehavior,
    Callouts,
  ];
}
