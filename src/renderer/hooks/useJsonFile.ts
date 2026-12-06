import { useCallback, useMemo, useState } from 'react';
import type { OpenFile } from '../types';

/** Parses a JSON array file. Unreadable content, or content that is not an array, is an empty list. */
export function parseJsonList(content: string | undefined): unknown[] {
  try {
    const parsed: unknown = JSON.parse(content || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * State for a JSON-backed file.
 *
 * The file content (kept current by the file watcher) is the source of truth, so the
 * value is derived from it. `save` shows the new value straight away and writes it to
 * disk. That optimistic value is tied to the content it was made from: as soon as
 * `file.content` changes (our own write echoing back, or an external edit) the content
 * wins again. No effect is needed to keep state and prop in sync.
 *
 * `parse` must be a stable function (declare it at module scope).
 */
export function useFileState<T>(file: OpenFile, parse: (content: string | undefined) => T) {
  const parsed = useMemo(() => parse(file.content), [parse, file.content]);
  const [pending, setPending] = useState<{ base: string | undefined; value: T } | null>(null);
  const value = pending !== null && pending.base === file.content ? pending.value : parsed;

  const save = useCallback(
    async (next: T) => {
      setPending({ base: file.content, value: next });
      await window.appAPI.fs.writeFile(file.path, JSON.stringify(next, null, 2));
    },
    [file.path, file.content],
  );

  return [value, save] as const;
}

/** A JSON array file (contacts.json, todos.json, ...). */
export function useJsonList<T>(file: OpenFile) {
  return useFileState(file, parseJsonList as (content: string | undefined) => T[]);
}
