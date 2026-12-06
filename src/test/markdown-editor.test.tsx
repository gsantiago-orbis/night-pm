// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MarkdownEditor } from '../renderer/components/Editor/MarkdownEditor';
import { useAppStore } from '../renderer/store';
import { flushPendingSaves } from '../renderer/pendingSaves';

const PATH = '/notes/a.md';
const writeFile = vi.fn(async (_path: string, _content: string) => undefined);

// jsdom has no layout; ProseMirror asks for client rects when it scrolls the cursor into view.
const noRects = { length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList;
Range.prototype.getClientRects = () => noRects;
Range.prototype.getBoundingClientRect = () => new DOMRect();
Element.prototype.getClientRects = () => noRects;

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }

function storeContent() {
  return useAppStore.getState().openFiles.find((f) => f.path === PATH)?.content;
}

async function mount(content = '# Title\n\nhello') {
  useAppStore.setState({ openFiles: [{ path: PATH, name: 'a.md', content }], activeFilePath: PATH });
  const Host = () => {
    const file = useAppStore((s) => s.openFiles.find((f) => f.path === PATH));
    return file ? <TooltipProvider><MarkdownEditor key={file.path} file={file} /></TooltipProvider> : null;
  };
  const utils = render(<Host />);
  await act(async () => { await vi.advanceTimersByTimeAsync(20); });
  const dom = utils.container.querySelector('.ProseMirror') as (HTMLElement & { editor: Editor }) | null;
  if (!dom) throw new Error('editor did not mount');
  return { ...utils, editor: dom.editor };
}

const type = (editor: Editor, text: string) => act(() => { editor.chain().focus('end').insertContent(text).run(); });

beforeEach(() => {
  vi.useFakeTimers();
  writeFile.mockClear();
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  (window as unknown as { appAPI: unknown }).appAPI = { fs: { writeFile } };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('MarkdownEditor persistence', () => {
  it('serialises once per pause: store after 250 ms, disk after 2000 ms', async () => {
    const { editor } = await mount();
    const spy = vi.spyOn(editor, 'getMarkdown');
    for (const ch of 'abc') type(editor, ch);
    expect(spy).not.toHaveBeenCalled();
    expect(storeContent()).toBe('# Title\n\nhello');

    await act(async () => { await vi.advanceTimersByTimeAsync(260); });
    expect(storeContent()).toContain('abc');
    expect(writeFile).not.toHaveBeenCalled();
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(writeFile.mock.calls[0][0]).toBe(PATH);
    expect(writeFile.mock.calls[0][1]).toContain('abc');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('writes pending edits when the tab closes (flush) and when the editor unmounts', async () => {
    const { editor, unmount } = await mount();
    type(editor, 'unsaved');
    await act(async () => { await flushPendingSaves([PATH]); });
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(writeFile.mock.calls[0][1]).toContain('unsaved');
    expect(storeContent()).toContain('unsaved');

    type(editor, 'more');
    unmount();
    expect(writeFile).toHaveBeenCalledTimes(2);
    expect(writeFile.mock.calls[1][1]).toContain('more');
  });

  it('does not treat its own save, echoed back by the file watcher, as an external change', async () => {
    const { editor } = await mount();
    type(editor, 'mine');
    await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
    const written = writeFile.mock.calls[0][1];
    const docBefore = editor.state.doc;

    act(() => { useAppStore.getState().updateFileContent(PATH, written); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(editor.state.doc).toBe(docBefore);
  });

  it('applies an external change when there are no local edits pending', async () => {
    const { editor } = await mount();
    act(() => { useAppStore.getState().updateFileContent(PATH, '# Changed elsewhere\n\nnew body'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(editor.getText()).toContain('new body');
    expect(editor.getText()).not.toContain('hello');
  });

  it('keeps the user text when an external change arrives while edits are pending', async () => {
    const { editor } = await mount();
    type(editor, 'typing');
    act(() => { useAppStore.getState().updateFileContent(PATH, '# Someone else\n\nreplaced'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(editor.getText()).toContain('typing');
    expect(editor.getText()).not.toContain('replaced');
  });
});
