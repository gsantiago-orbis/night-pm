/** Run `fn` at most once; later calls return the first result. Lets several consumers share one expensive computation. */
export function once<T>(fn: () => T): () => T {
  let done = false;
  let value: T;
  return () => {
    if (!done) {
      value = fn();
      done = true;
    }
    return value;
  };
}

/**
 * The last few markdown strings an editor has loaded or produced itself.
 * A file change that matches one of them is an echo of our own save, not an external edit.
 */
export class RecentValues {
  private values: string[] = [];

  constructor(private readonly max = 4, initial?: string) {
    if (initial !== undefined) this.add(initial);
  }

  add(value: string): void {
    if (this.values.includes(value)) return;
    this.values.push(value);
    if (this.values.length > this.max) this.values.shift();
  }

  has(value: string): boolean {
    return this.values.includes(value);
  }
}

/** The part of a Tiptap editor that {@link serializeMarkdown} needs. */
interface MarkdownSource {
  getMarkdown(): string;
}

/**
 * The text saved to disk for the editor's document.
 *
 * `getMarkdown()` writes a trailing empty paragraph (what Enter at the end of a
 * list, heading or code block leaves behind) as `&nbsp;`, which then lands in
 * the file. Drop those and end the file with exactly one newline.
 */
export function serializeMarkdown(editor: MarkdownSource): string {
  const text = editor.getMarkdown().replace(/(?:\s*\n\n&nbsp;)+\s*$/, '').replace(/\s+$/, '');
  return text ? `${text}\n` : '';
}
