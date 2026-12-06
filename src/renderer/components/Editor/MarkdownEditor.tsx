import { useEditor, EditorContent } from '@tiptap/react';
import { useCallback, useEffect, useState } from 'react';
import { Allotment } from 'allotment';
import type { OpenFile } from '../../types';
import { buildExportHtml, replaceIframesWithScreenshots } from './export-html';
import { DocChatPanel } from './DocChatPanel';
import { SlashCommandMenu } from './SlashCommandMenu';
import { EditorBubbleMenu } from './EditorBubbleMenu';
import { MediaInsertDialog, type MediaType } from './MediaInsertDialog';
import { createEditorExtensions } from './extensions/createEditorExtensions';
import { EditorFindBar } from './FindBarForEditor';
import { isFindShortcut } from './find-matches';
import { useDebouncedSave } from '../../hooks/useDebouncedSave';
import { EditorToolbar } from './EditorToolbar';
import { once, RecentValues, serializeMarkdown } from '../../lib/editor-sync';
import { useAppStore } from '../../store';

import 'katex/dist/katex.min.css';

interface MarkdownEditorProps { file: OpenFile; }

/** Pause after the last keystroke before the store mirrors the editor's markdown. */
const STORE_SYNC_MS = 250;
/** Pause after the last keystroke before the file is written. */
const DISK_SAVE_MS = 2000;

export function MarkdownEditor({ file }: MarkdownEditorProps) {
  const updateFileContent = useAppStore((s) => s.updateFileContent);
  const [ready, setReady] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [mediaDialog, setMediaDialog] = useState<{ open: boolean; type: MediaType }>({ open: false, type: 'image' });
  // Markdown this editor loaded or produced. A file change matching one of these is our own echo.
  const [known] = useState(() => new RecentValues(4, file.content));

  const writeToDisk = useCallback(async (filePath: string, md: string) => {
    known.add(md);
    try { await window.appAPI.fs.writeFile(filePath, md); } catch (err) { console.error('Failed to save:', err); }
  }, [known]);
  const mirrorToStore = useCallback((filePath: string, md: string) => {
    known.add(md);
    updateFileContent(filePath, md);
  }, [known, updateFileContent]);

  const { schedule: scheduleDisk, saveNow: saveDiskNow, isPending: diskPending } =
    useDebouncedSave(file.path, writeToDisk, DISK_SAVE_MS);
  const { schedule: scheduleStore, saveNow: saveStoreNow, isPending: storePending } =
    useDebouncedSave(file.path, mirrorToStore, STORE_SYNC_MS);

  const editor = useEditor({
    extensions: createEditorExtensions(),
    content: file.content ?? '',
    contentType: 'markdown',
    // The toolbar and counters subscribe to what they show; the editor shell must not re-render per transaction.
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'tiptap-editor mx-auto w-full max-w-[860px] px-12 pt-10 pb-24 min-h-full outline-none',
      },
    },
    onCreate: () => setReady(true),
    onUpdate: ({ editor }) => {
      // Serialising the whole document is O(size): do it once per pause, shared by both consumers.
      const markdown = once(() => serializeMarkdown(editor));
      scheduleStore(markdown);
      scheduleDisk(markdown);
    },
  });

  // Apply edits made outside this editor (another app, an AI tool). Our own saves echo back through the
  // file watcher; those are recognised by content. While local edits are pending the user's text wins.
  useEffect(() => {
    if (!editor || file.content === undefined) return;
    if (known.has(file.content) || diskPending() || storePending()) return;
    known.add(file.content);
    editor.commands.setContent(file.content, { contentType: 'markdown' });
  }, [editor, file.content, known, diskPending, storePending]);

  const handleManualSave = useCallback(() => {
    if (!editor) return;
    const markdown = once(() => serializeMarkdown(editor));
    void saveStoreNow(markdown);
    void saveDiskNow(markdown);
  }, [editor, saveStoreNow, saveDiskNow]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); handleManualSave(); } }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleManualSave]);

  // Cmd/Ctrl+F while focus is in the toolbar or the editor pane (not the AI chat).
  const onFindKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (editor && isFindShortcut(e)) { e.preventDefault(); editor.commands.openFind(); }
  }, [editor]);

  const baseName = file.name.replace(/\.[^.]+$/, '');

  const exportAsHtml = useCallback(async () => {
    if (!editor) return;
    const savePath = await window.appAPI.dialog.saveFile(
      `${baseName}.html`,
      [{ name: 'HTML', extensions: ['html', 'htm'] }],
    );
    if (!savePath) return;
    const html = buildExportHtml(file.name, editor.getHTML());
    await window.appAPI.export.html(savePath, html);
  }, [editor, baseName, file.name]);

  const exportAsPdf = useCallback(async () => {
    if (!editor) return;
    const savePath = await window.appAPI.dialog.saveFile(
      `${baseName}.pdf`,
      [{ name: 'PDF', extensions: ['pdf'] }],
    );
    if (!savePath) return;
    const bodyHtml = await replaceIframesWithScreenshots(editor.getHTML());
    const html = buildExportHtml(file.name, bodyHtml);
    await window.appAPI.export.pdf(savePath, html);
  }, [editor, baseName, file.name]);

  const insertTable = useCallback(() => {
    editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }, [editor]);

  const openMediaDialog = useCallback((type: MediaType) => {
    setMediaDialog({ open: true, type });
  }, []);

  const handleMediaInsert = useCallback((url: string) => {
    if (!editor) return;
    const { type } = mediaDialog;
    if (type === 'image') {
      const src = url.startsWith('/') ? `file://${url}` : url;
      editor.chain().focus().setImage({ src }).run();
    } else if (type === 'youtube') {
      editor.chain().focus().setYoutubeVideo({ src: url }).run();
    } else if (type === 'embed') {
      editor.chain().focus().setIframeEmbed({ src: url }).run();
    }
  }, [editor, mediaDialog]);

  const insertMath = useCallback(() => {
    editor?.chain().focus().insertContent({ type: 'mathematics', attrs: { latex: 'E = mc^2' } }).run();
  }, [editor]);

  if (!editor || !ready) return null;

  return (
    <div className="h-full flex flex-col">
      <EditorToolbar
        editor={editor}
        showChat={showChat}
        onToggleChat={() => setShowChat((v) => !v)}
        onSave={handleManualSave}
        onExportHtml={exportAsHtml}
        onExportPdf={exportAsPdf}
        onInsertTable={insertTable}
        onInsertMath={insertMath}
        onOpenMedia={openMediaDialog}
        onFindKeyDown={onFindKeyDown}
      />
      <div className="flex-1 overflow-hidden">
        <Allotment>
          <Allotment.Pane>
            <div className="relative h-full" onKeyDown={onFindKeyDown}>
              <EditorFindBar editor={editor} />
              <div className="h-full overflow-y-auto bg-background">
                <EditorBubbleMenu editor={editor} />
                <SlashCommandMenu editor={editor} onMediaInsert={openMediaDialog} />
                <EditorContent editor={editor} className="min-h-full" />
              </div>
            </div>
          </Allotment.Pane>
          {showChat && (
            <Allotment.Pane preferredSize={340} minSize={240} maxSize={600}>
              <DocChatPanel filePath={file.path} onClose={() => setShowChat(false)} />
            </Allotment.Pane>
          )}
        </Allotment>
      </div>
      <MediaInsertDialog
        open={mediaDialog.open}
        type={mediaDialog.type}
        onClose={() => setMediaDialog((d) => ({ ...d, open: false }))}
        onInsert={handleMediaInsert}
      />
    </div>
  );
}
