import { useEffect, useState } from 'react';
import { useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import {
  TextB, TextItalic, TextStrikethrough, TextUnderline,
  TextHOne, TextHTwo, TextHThree,
  ListBullets, ListNumbers, ListChecks, Code, Quotes, Minus,
  ArrowCounterClockwise, ArrowClockwise, FloppyDisk, ChatCircle,
  Table as TableIcon, Image as ImageIcon, TextAlignLeft, TextAlignCenter,
  TextAlignRight, Highlighter, YoutubeLogo,
  MathOperations, CaretRight, Browser, Export, FileHtml, FilePdf,
} from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { MediaType } from './MediaInsertDialog';

interface Tool { icon: React.ElementType; action: () => void; active?: boolean; label: string }

const STATS_DEBOUNCE_MS = 400;

function readStats(editor: Editor) {
  const counter = editor.storage.characterCount;
  return { characters: counter.characters() as number, words: counter.words() as number };
}

/** Character and word counts. Recomputed only after typing pauses: counting walks the whole document. */
function EditorStats({ editor }: { editor: Editor }) {
  const [stats, setStats] = useState(() => readStats(editor));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onUpdate = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setStats(readStats(editor)), STATS_DEBOUNCE_MS);
    };
    editor.on('update', onUpdate);
    return () => {
      editor.off('update', onUpdate);
      clearTimeout(timer);
    };
  }, [editor]);

  return (
    <span className="text-[10px] text-muted-foreground tabular-nums mr-2">
      {stats.characters} chars &middot; {stats.words} words
    </span>
  );
}

interface EditorToolbarProps {
  editor: Editor;
  showChat: boolean;
  onToggleChat: () => void;
  onSave: () => void;
  onExportHtml: () => void;
  onExportPdf: () => void;
  onInsertTable: () => void;
  onInsertMath: () => void;
  onOpenMedia: (type: MediaType) => void;
  onFindKeyDown: (e: React.KeyboardEvent) => void;
}

/**
 * The formatting toolbar. It subscribes to just the booleans it shows, so a keystroke or cursor move
 * re-renders it only when a button's active state actually changes.
 */
export function EditorToolbar({
  editor, showChat, onToggleChat, onSave, onExportHtml, onExportPdf, onInsertTable, onInsertMath, onOpenMedia, onFindKeyDown,
}: EditorToolbarProps) {
  const a = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: ed.isActive('bold'),
      italic: ed.isActive('italic'),
      underline: ed.isActive('underline'),
      strike: ed.isActive('strike'),
      highlight: ed.isActive('highlight'),
      h1: ed.isActive('heading', { level: 1 }),
      h2: ed.isActive('heading', { level: 2 }),
      h3: ed.isActive('heading', { level: 3 }),
      bulletList: ed.isActive('bulletList'),
      orderedList: ed.isActive('orderedList'),
      taskList: ed.isActive('taskList'),
      codeBlock: ed.isActive('codeBlock'),
      blockquote: ed.isActive('blockquote'),
      left: ed.isActive({ textAlign: 'left' }),
      center: ed.isActive({ textAlign: 'center' }),
      right: ed.isActive({ textAlign: 'right' }),
    }),
  });

  const run = () => editor.chain().focus();

  const groups: Tool[][] = [
    [
      { icon: TextB, action: () => run().toggleBold().run(), active: a.bold, label: 'Bold' },
      { icon: TextItalic, action: () => run().toggleItalic().run(), active: a.italic, label: 'Italic' },
      { icon: TextUnderline, action: () => run().toggleUnderline().run(), active: a.underline, label: 'Underline' },
      { icon: TextStrikethrough, action: () => run().toggleStrike().run(), active: a.strike, label: 'Strikethrough' },
      { icon: Highlighter, action: () => run().toggleHighlight().run(), active: a.highlight, label: 'Highlight' },
    ],
    [
      { icon: TextHOne, action: () => run().toggleHeading({ level: 1 }).run(), active: a.h1, label: 'Heading 1' },
      { icon: TextHTwo, action: () => run().toggleHeading({ level: 2 }).run(), active: a.h2, label: 'Heading 2' },
      { icon: TextHThree, action: () => run().toggleHeading({ level: 3 }).run(), active: a.h3, label: 'Heading 3' },
    ],
    [
      { icon: ListBullets, action: () => run().toggleBulletList().run(), active: a.bulletList, label: 'Bullet List' },
      { icon: ListNumbers, action: () => run().toggleOrderedList().run(), active: a.orderedList, label: 'Ordered List' },
      { icon: ListChecks, action: () => run().toggleTaskList().run(), active: a.taskList, label: 'Task List' },
    ],
    [
      { icon: Code, action: () => run().toggleCodeBlock().run(), active: a.codeBlock, label: 'Code Block' },
      { icon: Quotes, action: () => run().toggleBlockquote().run(), active: a.blockquote, label: 'Blockquote' },
      { icon: Minus, action: () => run().setHorizontalRule().run(), label: 'Horizontal Rule' },
      { icon: TableIcon, action: onInsertTable, label: 'Insert Table' },
      { icon: ImageIcon, action: () => onOpenMedia('image'), label: 'Insert Image' },
      { icon: YoutubeLogo, action: () => onOpenMedia('youtube'), label: 'YouTube Video' },
      { icon: Browser, action: () => onOpenMedia('embed'), label: 'Embed URL' },
      { icon: MathOperations, action: onInsertMath, label: 'Math Formula' },
      { icon: CaretRight, action: () => run().setDetails().run(), label: 'Collapsible Section' },
    ],
    [
      { icon: TextAlignLeft, action: () => run().setTextAlign('left').run(), active: a.left, label: 'Align Left' },
      { icon: TextAlignCenter, action: () => run().setTextAlign('center').run(), active: a.center, label: 'Align Center' },
      { icon: TextAlignRight, action: () => run().setTextAlign('right').run(), active: a.right, label: 'Align Right' },
    ],
  ];

  function renderGroup(group: Tool[]) {
    return group.map((t) => (
      <Tooltip key={t.label}>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" className={cn('h-7 w-7', t.active && 'bg-primary/20 text-primary')} onClick={t.action}>
            <t.icon size={14} />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="text-xs">{t.label}</TooltipContent>
      </Tooltip>
    ));
  }

  return (
    <div onKeyDown={onFindKeyDown} className="flex items-center gap-0.5 px-2 py-1.5 border-b border-border bg-sidebar overflow-x-auto">
      {groups.map((group, i) => (
        <div key={i} className="flex items-center gap-0.5">
          {i > 0 && <Separator orientation="vertical" className="h-4 mx-1" />}
          {renderGroup(group)}
        </div>
      ))}
      <Separator orientation="vertical" className="h-4 mx-1" />
      <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => run().undo().run()}><ArrowCounterClockwise size={14} /></Button></TooltipTrigger><TooltipContent side="bottom" className="text-xs">Undo</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => run().redo().run()}><ArrowClockwise size={14} /></Button></TooltipTrigger><TooltipContent side="bottom" className="text-xs">Redo</TooltipContent></Tooltip>
      <div className="flex-1" />
      <EditorStats editor={editor} />
      <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className={cn('h-7 w-7', showChat && 'bg-primary/20 text-primary')} onClick={onToggleChat}><ChatCircle size={14} /></Button></TooltipTrigger><TooltipContent side="bottom" className="text-xs">AI Chat</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7" onClick={onSave}><FloppyDisk size={14} /></Button></TooltipTrigger><TooltipContent side="bottom" className="text-xs">Save</TooltipContent></Tooltip>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7"><Export size={14} /></Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">Export</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="min-w-[160px]">
          <DropdownMenuItem onClick={onExportHtml}>
            <FileHtml size={16} />
            Export as HTML
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onExportPdf}>
            <FilePdf size={16} />
            Export as PDF
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
