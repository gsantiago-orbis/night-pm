import { useEffect, useState } from 'react';

/**
 * Loads data for a request and derives `loading` from what has arrived, so there is no
 * synchronous setState in the effect and no separate loading flag to keep in step.
 *
 * - `request` identifies what to load. Compared with `===`, so pass a primitive or a
 *   memoized object. `null` means there is nothing to load.
 * - `load` must be a stable function (declare it at module scope).
 * - `enabled: false` pauses loading. A result that has already arrived is kept, so
 *   enabling again for the same request does not reload.
 * - A newer request supersedes an older one; a late result for the old one is ignored.
 * - A failed load is logged and resolves to `undefined` rather than loading forever.
 *
 * `data` is `undefined` until the current request has resolved.
 */
export function useAsyncData<Req, T>(request: Req | null, load: (request: Req) => Promise<T>, enabled = true) {
  const [result, setResult] = useState<{ request: Req; data: T | undefined } | null>(null);
  const isCurrent = request !== null && result?.request === request;
  const shouldLoad = enabled && request !== null && !isCurrent;

  useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    load(request).then(
      (data) => { if (!cancelled) setResult({ request, data }); },
      (err: unknown) => {
        console.error('Failed to load data:', err);
        if (!cancelled) setResult({ request, data: undefined });
      },
    );
    return () => { cancelled = true; };
  }, [shouldLoad, request, load]);

  return { data: isCurrent ? result.data : undefined, loading: shouldLoad };
}
