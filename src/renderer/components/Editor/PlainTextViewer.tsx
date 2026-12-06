import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import type { OpenFile } from '../../types';
import { FindBar } from './FindBar';
import { findInText, isFindShortcut, stepIndex, type FindRange } from './find-matches';

interface PlainTextViewerProps { file: OpenFile; }

function highlight(text: string, matches: FindRange[], current: number) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  matches.forEach((m, i) => {
    if (m.from > at) parts.push(text.slice(at, m.from));
    parts.push(
      <mark key={m.from} className={i === current ? 'find-match find-match-current' : 'find-match'}>
        {text.slice(m.from, m.to)}
      </mark>,
    );
    at = m.to;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts.map((p, i) => <Fragment key={i}>{p}</Fragment>);
}

/**
 * Read-only viewer with the same find bar and match logic as the markdown
 * editor. (Electron's webContents.findInPage was not used: it needs IPC plus
 * main-process key handling and cannot share the UI or match counting.)
 */
export function PlainTextViewer({ file }: PlainTextViewerProps) {
  const text = file.content ?? '';
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  const [step, setStep] = useState(0);

  const matches = useMemo(() => (open ? findInText(text, query, { caseSensitive }) : []), [open, text, query, caseSensitive]);
  // Derived: wrap the navigation counter into range instead of syncing it in an effect.
  const current = matches.length === 0 ? -1 : ((step % matches.length) + matches.length) % matches.length;

  useEffect(() => {
    if (current >= 0) rootRef.current?.querySelector('.find-match-current')?.scrollIntoView?.({ block: 'center' });
  }, [current, matches]);

  function move(direction: 1 | -1) {
    setStep(stepIndex(current, matches.length, direction));
  }

  function close() {
    setOpen(false);
    rootRef.current?.focus();
  }

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="relative h-full outline-none"
      onKeyDown={(e) => {
        if (isFindShortcut(e)) { e.preventDefault(); setOpen(true); setFocusToken((t) => t + 1); }
        else if (e.key === 'Escape' && open) { close(); }
      }}
    >
      {open && (
        <FindBar
          query={query}
          caseSensitive={caseSensitive}
          total={matches.length}
          current={current}
          focusToken={focusToken}
          onQueryChange={(q) => { setQuery(q); setStep(0); }}
          onCaseSensitiveChange={(v) => { setCaseSensitive(v); setStep(0); }}
          onNext={() => move(1)}
          onPrevious={() => move(-1)}
          onClose={close}
        />
      )}
      <ScrollArea className="h-full">
        <pre className="text-sm text-foreground font-mono whitespace-pre-wrap p-4">
          {open && matches.length > 0 ? highlight(text, matches, current) : text}
        </pre>
      </ScrollArea>
    </div>
  );
}
