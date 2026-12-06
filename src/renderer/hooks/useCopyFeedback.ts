import { useCallback, useEffect, useRef, useState } from 'react';
import { copyText } from '../lib/clipboard';

const FEEDBACK_MS = 1500;

/** Copies text and reports which key was just copied for a short time. State changes only in event handlers. */
export function useCopyFeedback(): [string | null, (key: string, text: string) => Promise<void>] {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async (key: string, text: string) => {
    const ok = await copyText(text);
    if (!ok || !mounted.current) return;
    clearTimeout(timer.current);
    setCopiedKey(key);
    timer.current = setTimeout(() => setCopiedKey(null), FEEDBACK_MS);
  }, []);

  return [copiedKey, copy];
}
