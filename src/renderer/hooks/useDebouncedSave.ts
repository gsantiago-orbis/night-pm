import { useCallback, useEffect, useRef } from 'react';
import { registerPendingSave } from '../pendingSaves';

type Write = (path: string, content: string) => void | Promise<void>;
/** Content, or a function producing it. A function defers expensive serialisation until the write actually happens. */
type Content = string | (() => string);

/**
 * Debounced autosave that never drops the last edit.
 *
 * `schedule(content)` writes after `delayMs` of quiet. Unlike a bare timer, the pending content
 * is also written when (a) the owner unmounts (tab switch, file change), and (b) the tab
 * store asks for a flush before closing the tab (`flushPendingSaves`).
 * Pass a function to `schedule` to serialise only when the write happens, not on every keystroke.
 * `write` must be referentially stable (wrap it in useCallback).
 */
export function useDebouncedSave(path: string, write: Write, delayMs = 2000) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<Content | null>(null);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const content = pending.current;
    if (content === null) return undefined;
    pending.current = null;
    return write(path, typeof content === 'function' ? content() : content);
  }, [path, write]);

  const schedule = useCallback((content: Content) => {
    pending.current = content;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, delayMs);
  }, [flush, delayMs]);

  /** Write `content` immediately (manual save), superseding anything pending. */
  const saveNow = useCallback((content: Content) => {
    pending.current = content;
    return flush();
  }, [flush]);

  /** True while an edit is waiting to be written. Call from events and effects, not during render. */
  const isPending = useCallback(() => pending.current !== null, []);

  useEffect(() => registerPendingSave(path, flush, isPending), [path, flush, isPending]);
  useEffect(() => () => { void flush(); }, [flush]);

  return { schedule, saveNow, flush, isPending };
}
