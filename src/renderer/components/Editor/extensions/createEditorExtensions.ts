import type { Extensions } from '@tiptap/core';
import type { Plugin } from '@tiptap/pm/state';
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
import CharacterCount from '@tiptap/extension-character-count';
import TextAlign from '@tiptap/extension-text-align';
import Typography from '@tiptap/extension-typography';
import Mathematics from '@tiptap/extension-mathematics';
import { IframeEmbed } from './IframeEmbed';
import { FindInDocument } from './FindInDocument';
import { TabBehavior } from './TabBehavior';
import { Callouts } from './Callouts';
import { FrontMatter } from './FrontMatter';
import { LightPlaceholder } from './LightPlaceholder';
import { CodeBlockView } from './CodeBlockView';
import { createCodeHighlightPlugin, type Lowlight } from './CodeHighlight';

const lowlight = createLowlight(common);

/** Plugin keys are `<name>$`; the stock plugin is created with `new PluginKey('lowlight')`. `key` is not in the public types. */
const isStockLowlightPlugin = (plugin: Plugin) => (plugin as unknown as { key: string }).key.startsWith('lowlight$');

/**
 * The single extension list of the markdown editor. MarkdownEditor and the
 * round-trip tests both build from this so they cannot drift apart.
 */
export function createEditorExtensions(): Extensions {
  return [
    StarterKit.configure({ codeBlock: false }),
    Markdown,
    FrontMatter,
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CodeBlockLowlight.extend({
      addNodeView() {
        return ReactNodeViewRenderer(CodeBlockView);
      },
      addProseMirrorPlugins() {
        // Keep the base code block plugins, but swap the stock lowlight plugin for the incremental one.
        const base = (this.parent?.() ?? []).filter((plugin) => !isStockLowlightPlugin(plugin));
        return [
          ...base,
          createCodeHighlightPlugin({
            name: this.name,
            lowlight: this.options.lowlight as Lowlight,
            defaultLanguage: this.options.defaultLanguage,
          }),
        ];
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
    LightPlaceholder.configure({
      placeholder: ({ node }) => {
        if (node.type.name === 'heading') return 'Heading';
        return "Type '/' for commands...";
      },
    }),
    CharacterCount,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Typography,
    Mathematics,
    IframeEmbed,
    FindInDocument,
    TabBehavior,
    Callouts,
  ];
}
