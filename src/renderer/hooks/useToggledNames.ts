import { useCallback, useState } from 'react';

const NONE: ReadonlySet<string> = new Set();

/**
 * A set of toggled-off names (e.g. hidden projects) that belongs to `key`.
 * When `key` changes the set starts over, so no effect is needed to reset it.
 * `key` is compared with `===`, so pass a primitive or a memoized object.
 */
export function useToggledNames(key: unknown) {
  const [state, setState] = useState<{ key: unknown; names: ReadonlySet<string> }>({ key: null, names: NONE });
  const names = state.key === key ? state.names : NONE;

  const toggle = useCallback(
    (name: string) => {
      setState((prev) => {
        const next = new Set(prev.key === key ? prev.names : NONE);
        if (!next.delete(name)) next.add(name);
        return { key, names: next };
      });
    },
    [key],
  );

  return [names, toggle] as const;
}
