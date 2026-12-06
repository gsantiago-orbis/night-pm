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
